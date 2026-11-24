import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { packagePolicies } from "../scripts/lib/deployment-artifact-routes.mjs";

const sha = "07c7bf15dcaaca517f20f971eba376ef8603e776";
const uuid = "00000000-0000-0000-0000-000000000000";
const txRoute = `/ledger/${uuid}`;
const routes = ["/", "/architecture", "/ledger", txRoute, "/docs/soc2-mapping", "/_not-found", "/_global-error"];
const publicRoutes = routes.filter((route) => route !== "/_not-found" && route !== "/_global-error");
const script = fileURLToPath(new URL("../scripts/check-deployment-artifacts.mjs", import.meta.url));
const wrapper = fileURLToPath(new URL("../scripts/build-with-csp.mjs", import.meta.url));
const hash = (value) => `sha256-${createHash("sha256").update(value).digest("base64")}`;
const csp = (hashes) => `default-src 'self'; script-src 'self' ${[...new Set(hashes)].sort().map((value) => `'${value}'`).join(" ")}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`;

function document(name, code) {
  const flight = `0:${JSON.stringify({ b: sha })}`;
  const flightScript = `self.__next_f.push([1,${JSON.stringify(`${flight}\n`)}]);`;
  return `<!doctype html><html><body><script>${flightScript}</script><script>${code}</script><main>${name}</main></body></html>`;
}

const regex = (route) => route === "/" ? "^/(?:/)?$" : `^${route.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:/)?$`;
const policyRecord = (source, pattern, value) => ({ source, regex: pattern, headers: [{ key: "Content-Security-Policy", value }] });

async function fixture(t, mutate) {
  const cwd = await mkdtemp(path.join(tmpdir(), "ledgerful-artifacts-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const put = async (relative, value) => {
    const file = path.join(cwd, relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, typeof value === "string" ? value : JSON.stringify(value, null, 2));
  };
  const docs = Object.fromEntries(routes.map((route) => [route, document(route, `self.${route === "/_not-found" ? "notFound" : route === "/_global-error" ? "globalError" : route === txRoute ? "transaction" : route.slice(1).replaceAll("/", "_") || "index"}()`)]));
  const routeFile = (route) => route === "/" ? "index.html" : `${route.slice(1)}.html`;
  for (const [route, html] of Object.entries(docs)) await put(`.next/server/app/${routeFile(route)}`, html);
  await put(".next/BUILD_ID", sha);
  await put(".next/server/pages/404.html", docs["/_not-found"]);
  await put(".next/server/pages/500.html", docs["/_global-error"]);
  await put(".next/server/pages-manifest.json", { "/404": "pages/404.html", "/500": "pages/500.html" });

  const extraFallbackHashes = [...docs["/_not-found"].matchAll(/<script>([\s\S]*?)<\/script>/g), ...docs["/_global-error"].matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => hash(match[1]));
  const hashes = Object.fromEntries(Object.entries(docs).sort(([left], [right]) => left.localeCompare(right))
    .map(([route, html]) => [route,
      [...new Set([...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => hash(match[1])))].sort()]));
  await put(".csp/csp-script-hashes.json", hashes);
  await put("public/ledger/verifier.html", '<!doctype html><script src="/ledger/verifier.js"></script>');

  const fallbackPolicy = csp(extraFallbackHashes);
  const records = [policyRecord("/(.*)", "^(?:/(.*))(?:/)?$", fallbackPolicy)];
  for (const route of publicRoutes) {
    const value = csp([...hashes[route], ...hashes["/_global-error"]]);
    records.push(policyRecord(route, regex(route), value));
  }
  await put(".next/routes-manifest.json", {
    version: 3, appType: "app", basePath: "", pages404: true,
    dynamicRoutes: [{ page: "/ledger/[txId]", regex: "^/ledger/([^/]+?)(?:/)?$" }], redirects: [
      { source: "/:path+/", destination: "/:path+", statusCode: 308, regex: "^(?:/((?:[^/]+?)(?:/(?:[^/]+?))*))/$" },
      { source: "/pricing", destination: "/editions", statusCode: 301, regex: "^(?!/_next)/pricing(?:/)?$" },
    ], headers: records, onMatchHeaders: [],
    rewriteHeaders: { pathHeader: "x-nextjs-rewritten-path", queryHeader: "x-nextjs-rewritten-query" },
    rewrites: { beforeFiles: [], afterFiles: [], fallback: [] },
  });
  const prerenderRoutes = Object.fromEntries(routes.map((route) => [route, {
    dataRoute: `${route}.rsc`, ...(route === "/_not-found" ? { initialStatus: 404 } : {}),
  }]));
  await put(".next/prerender-manifest.json", {
    version: 4, routes: prerenderRoutes, dynamicRoutes: { "/ledger/[txId]": { fallback: false } },
  });
  // The wrapper consumes the files left after a successful Next exit.
  await put("node_modules/next/dist/bin/next", "process.exitCode = 0;\n");
  if (mutate) await mutate({ cwd, put, docs, hashes, records });
  return cwd;
}

async function packageFixture(cwd, native = false) {
  const pkg = path.join(cwd, "vercel-output");
  const put = async (relative, value) => {
    const file = path.join(pkg, relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, typeof value === "string" ? value : JSON.stringify(value, null, 2));
  };
  const docs = Object.fromEntries(routes.map((route) => [route, document(route, `self.${route === "/_not-found" ? "notFound" : route === "/_global-error" ? "globalError" : route === txRoute ? "transaction" : route.slice(1).replaceAll("/", "_") || "index"}()`)]));
  const readJson = async (relative) => JSON.parse(await readFile(path.join(cwd, relative), "utf8"));
  const hashManifest = await readJson(".csp/csp-script-hashes.json");
  const fallbackHashes = [...new Set([...hashManifest["/_not-found"], ...hashManifest["/_global-error"]])];
  const records = [
    { src: "/404/?", status: 404, continue: true, missing: [{ type: "header", key: "x-prerender-revalidate" }] },
    { src: "/500", status: 500, continue: true },
    { src: "^(?:/(.*))(?:/)?$", headers: { "content-security-policy": csp(fallbackHashes) }, continue: true },
  ];
  for (const route of publicRoutes) {
    records.push({ src: regex(route), headers: { "content-security-policy": csp([...hashManifest[route], ...hashManifest["/_global-error"]]) }, continue: true });
  }
  records.push(
    { src: "^(?:/((?:[^/]+?)(?:/(?:[^/]+?))*))/$", status: 308, headers: { Location: "/$1" }, continue: true },
    { src: "^(?!/_next)/pricing(?:/)?$", status: 301, headers: { Location: "/editions" } },
  );
  records.push({ handle: "filesystem" }, { handle: "resource" }, { src: "/.*", status: 404 });
  for (const handle of ["miss", "rewrite", "hit"]) records.push({ handle });
  records.push(
    { handle: "error" },
    { src: "/.*", status: 404, dest: "/404", headers: { "x-next-error-status": "404" } },
    { src: "/.*", status: 500, dest: "/500", headers: { "x-next-error-status": "500" } },
  );
  await put("config.json", {
    version: 3, routes: records,
    overrides: {
      "404.html": { path: "404", contentType: "text/html; charset=utf-8" },
      "500.html": { path: "500", contentType: "text/html; charset=utf-8" },
    },
  });
  for (const route of [...publicRoutes, "/_global-error"]) {
    const relative = route === "/" ? "index" : route.slice(1);
    const fallbackName = `${relative}.prerender-fallback.html`;
    await put(`functions/${fallbackName}`, docs[route]);
    await put(`functions/${relative}.prerender-config.json`, {
      ...(native ? { fallback: path.basename(fallbackName), passQuery: true } : {
        type: "Prerender", isDynamicRoute: false,
        fallback: { type: "FileFsRef", fsPath: path.basename(fallbackName), mode: 0o100644 },
      }),
      group: 1, bypassToken: "0".repeat(32),
      allowHeader: ["host", "x-matched-path", "x-prerender-revalidate", "x-prerender-revalidate-if-generated",
        "x-next-revalidated-tags", "x-next-revalidate-tag-token"],
      experimentalBypassFor: [
        { type: "header", key: "next-action" },
        { type: "header", key: "content-type", value: "multipart/form-data;.*" },
      ],
      expiration: false, allowQuery: [], initialStatus: route === "/_global-error" ? 500 : 200, initialHeaders: {}, sourcePath: route,
    });
    await put(`functions/${relative}.func/.vc-config.json`, {
      runtime: "nodejs24.x", launcherType: "Nodejs", handler: "___next_launcher.cjs", operationType: native ? "PAGE" : "ISR",
    });
  }
  await put("static/404.html", docs["/_not-found"]);
  await put("static/500.html", docs["/_global-error"]);
  await put("static/ledger/verifier.html", '<!doctype html><script src="/ledger/verifier.js"></script>');
  return pkg;
}

async function check(cwd, args = []) {
  return spawnSync(process.execPath, [script, "--sha", sha, ...args], { cwd, encoding: "utf8", timeout: 10_000 });
}

function build(cwd, adapter) {
  const env = { ...process.env, VERCEL_GIT_COMMIT_SHA: sha };
  delete env.NEXT_ADAPTER_PATH;
  if (adapter) env.NEXT_ADAPTER_PATH = adapter;
  return spawnSync(process.execPath, [wrapper], { cwd, encoding: "utf8", timeout: 10_000, env });
}

async function nativeBuildFixture(t) {
  const cwd = await fixture(t);
  const pkg = await packageFixture(cwd, true);
  const adapter = path.join(cwd, "node_modules/@vercel/next/dist/adapter/index.js");
  const next = path.join(cwd, "node_modules/next/dist/bin/next");
  await writeFile(next, 'require("node:fs").cpSync("vercel-output", ".next/output", { recursive: true });\n');
  return { cwd, pkg, adapter, next };
}

test("build rejects missing, empty and partial emitted Next HTML after a successful Next exit", async (t) => {
  for (const [name, mutate, diagnostic] of [
    ["missing HTML root", async (cwd) => rm(path.join(cwd, ".next/server/app"), { recursive: true }), /ENOENT.*app/],
    ["empty HTML root", async (cwd) => {
      const app = path.join(cwd, ".next/server/app");
      await rm(app, { recursive: true });
      await mkdir(app);
    }, /Emitted Next HTML route set differs.*found 0, expected 7/],
    ["partial HTML", async (cwd) => unlink(path.join(cwd, ".next/server/app/architecture.html")),
      /Emitted Next HTML route set differs.*found 6, expected 7/],
  ]) {
    await t.test(name, async (sample) => {
      const cwd = await fixture(sample);
      const hashFile = path.join(cwd, ".csp/csp-script-hashes.json");
      const hashes = await readFile(hashFile, "utf8");
      await mutate(cwd);
      const result = build(cwd);
      assert.equal(result.status, 1, result.error || result.stdout);
      assert.match(result.stderr, diagnostic);
      assert.equal(await readFile(hashFile, "utf8"), hashes);
    });
  }
});

test("build verifies final route policies when generated hashes are unchanged", async (t) => {
  const cwd = await fixture(t);
  const result = build(cwd);
  assert.equal(result.status, 0, result.error || result.stderr);
  assert.doesNotMatch(result.stdout, /rebuilding headers/);
  assert.match(result.stdout, /across 7 emitted Next routes/);

  const configFile = path.join(cwd, ".next/routes-manifest.json");
  const config = JSON.parse(await readFile(configFile, "utf8"));
  config.headers = config.headers.filter((rule) => rule.source !== "/ledger");
  await writeFile(configFile, JSON.stringify(config));
  const missing = build(cwd);
  assert.equal(missing.status, 1, missing.error || missing.stdout);
  assert.doesNotMatch(missing.stdout, /rebuilding headers/);
  assert.match(missing.stderr, /Concrete CSP rule set differs from prerender inventory/);
});

test("build verifies native packages on cold and unchanged-hash passes", async (t) => {
  const { cwd, pkg, adapter } = await nativeBuildFixture(t);
  await rm(path.join(cwd, ".next/server/app"), { recursive: true });
  const hashFile = path.join(cwd, ".csp/csp-script-hashes.json");
  const hashes = await readFile(hashFile, "utf8");
  await unlink(hashFile);

  const cold = build(cwd, adapter);
  assert.equal(cold.status, 0, cold.error || cold.stderr);
  assert.match(cold.stdout, /rebuilding headers/);
  assert.match(cold.stdout, /across 7 emitted native package routes/);
  assert.equal(await readFile(hashFile, "utf8"), `${hashes}\n`);

  const warm = build(cwd, adapter);
  assert.equal(warm.status, 0, warm.error || warm.stderr);
  assert.doesNotMatch(warm.stdout, /rebuilding headers/);

  const html = path.join(pkg, "functions/architecture.prerender-fallback.html");
  const original = await readFile(html);
  await unlink(html);
  const missing = build(cwd, adapter);
  assert.equal(missing.status, 1, missing.error || missing.stdout);
  assert.match(missing.stderr, /Vercel fallback HTML route set differs.*found 6, expected 7/);
  await writeFile(html, original);

  const configPath = path.join(pkg, "config.json");
  const config = JSON.parse(await readFile(configPath, "utf8"));
  config.routes = config.routes.filter((rule) => rule.src !== regex("/ledger"));
  await writeFile(configPath, JSON.stringify(config));
  const missingPolicy = build(cwd, adapter);
  assert.equal(missingPolicy.status, 1, missingPolicy.error || missingPolicy.stdout);
  assert.match(missingPolicy.stderr, /Concrete CSP rule set differs from prerender inventory/);
});

test("binds Vercel native static prerender metadata to the Next route and fallback bytes", async (t) => {
  const { cwd, pkg, adapter } = await nativeBuildFixture(t);
  await rm(path.join(cwd, ".next/server/app"), { recursive: true });
  const manifestFile = path.join(cwd, ".next/prerender-manifest.json");
  const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
  const configFile = (route) => path.join(pkg, `functions${route}.prerender-config.json`);
  const writeJson = (file, value) => writeFile(file, JSON.stringify(value));
  for (const route of ["/_global-error", "/architecture"]) {
    const html = await readFile(path.join(pkg, `functions${route}.prerender-fallback.html`));
    const metadata = { compute: "static", htmlSize: html.length };
    Object.assign(manifest.routes[route], metadata);
    const file = configFile(route);
    const config = JSON.parse(await readFile(file, "utf8"));
    await writeJson(file, { ...config, exposeErrBody: true, initialMetadata: metadata });
  }
  await writeJson(manifestFile, manifest);

  const accepted = build(cwd, adapter);
  assert.equal(accepted.status, 0, accepted.error || accepted.stderr);
  assert.match(accepted.stdout, /across 7 emitted native package routes/);
  const packaged = await check(cwd, ["--package", pkg]);
  assert.equal(packaged.status, 0, packaged.error || packaged.stderr);

  const route = "/_global-error";
  const file = configFile(route);
  const original = JSON.parse(await readFile(file, "utf8"));
  const { initialMetadata } = original;
  const invalidMetadata = /unsupported Vercel native prerender metadata/;
  const invalidFallback = /unsupported Vercel prerender fallback/;
  for (const [name, patch, diagnostic] of [
    ["missing error body flag", { exposeErrBody: undefined }, invalidMetadata],
    ["incorrect error body flag", { exposeErrBody: false }, invalidMetadata],
    ["missing metadata object", { initialMetadata: undefined }, invalidMetadata],
    ["unexpected metadata field", { initialMetadata: { ...initialMetadata, extra: true } }, invalidMetadata],
    ["unobserved compute class", { initialMetadata: { ...initialMetadata, compute: "resuming" } }, invalidMetadata],
    ["noninteger byte size", { initialMetadata: { ...initialMetadata, htmlSize: initialMetadata.htmlSize + 0.5 } }, invalidMetadata],
    ["unexpected prerender key", { extra: true }, invalidFallback],
    ["wrong fallback target", { fallback: "architecture.prerender-fallback.html" }, invalidFallback],
  ]) {
    await t.test(name, async () => {
      await writeJson(file, { ...original, ...patch });
      const result = await check(cwd, ["--package", pkg]);
      assert.equal(result.status, 1, result.error || result.stdout);
      assert.match(result.stderr, diagnostic);
    });
  }

  await t.test("manifest compute mismatch", async () => {
    await writeJson(file, original);
    const changed = structuredClone(manifest);
    changed.routes[route].compute = "blocking";
    await writeJson(manifestFile, changed);
    const result = await check(cwd, ["--package", pkg]);
    assert.equal(result.status, 1, result.error || result.stdout);
    assert.match(result.stderr, invalidMetadata);
  });

  await t.test("manifest size mismatch with the package and fallback in agreement", async () => {
    await writeJson(file, original);
    const changed = structuredClone(manifest);
    changed.routes[route].htmlSize = initialMetadata.htmlSize + 1;
    await writeJson(manifestFile, changed);
    const result = await check(cwd, ["--package", pkg]);
    assert.equal(result.status, 1, result.error || result.stdout);
    assert.match(result.stderr, invalidMetadata);
  });

  await t.test("manifest size does not match the real fallback", async () => {
    const htmlSize = initialMetadata.htmlSize + 1;
    const changed = structuredClone(manifest);
    changed.routes[route].htmlSize = htmlSize;
    await writeJson(manifestFile, changed);
    await writeJson(file, { ...original, initialMetadata: { ...initialMetadata, htmlSize } });
    const result = await check(cwd, ["--package", pkg]);
    assert.equal(result.status, 1, result.error || result.stdout);
    assert.match(result.stderr, invalidMetadata);
  });

  await t.test("classic packages do not admit native-only metadata", async () => {
    await packageFixture(cwd);
    await writeJson(manifestFile, manifest);
    const classic = JSON.parse(await readFile(file, "utf8"));
    await writeJson(file, { ...classic, exposeErrBody: true, initialMetadata });
    const result = await check(cwd, ["--package", pkg]);
    assert.equal(result.status, 1, result.error || result.stdout);
    assert.match(result.stderr, invalidFallback);
  });
});

test("build rejects stale native artifacts and competing output shapes", async (t) => {
  const { cwd, adapter, next } = await nativeBuildFixture(t);
  const competing = build(cwd, adapter);
  assert.equal(competing.status, 1, competing.error || competing.stdout);
  assert.match(competing.stderr, /Conflicting conventional Next HTML and native package output/);
  await writeFile(next, "process.exitCode = 0;\n");

  const unexpected = build(cwd);
  assert.equal(unexpected.status, 1, unexpected.error || unexpected.stdout);
  assert.match(unexpected.stderr, /Unexpected native package during a classic Next build/);
  await rm(path.join(cwd, ".next/server/app"), { recursive: true });
  const stale = build(cwd, adapter);
  assert.equal(stale.status, 1, stale.error || stale.stdout);
  assert.match(stale.stderr, /ENOENT.*\.next[\\/]output/);
});

test("offline checker accepts complete Next output with exact route and hash inventory", async (t) => {
  const cwd = await fixture(t);
  const result = await check(cwd);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const report = JSON.parse(result.stdout);
  assert.equal(report.routeCount, routes.length);
});

test("checks Vercel package artifacts and requires matching route policies", async (t) => {
  const cwd = await fixture(t);
  const pkg = await packageFixture(cwd);
  const result = await check(cwd, ["--package", pkg]);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(JSON.parse(result.stdout).package.deploymentBinding, "requires-independent-verification");
  const configFile = path.join(pkg, "config.json");
  const config = JSON.parse(await readFile(configFile, "utf8"));
  const ledgerPolicy = config.routes.find((route) => route.src === regex("/ledger"));
  ledgerPolicy.headers["content-security-policy"] = csp([hash("wrong policy")]);
  await writeFile(configFile, JSON.stringify(config, null, 2));
  const mismatch = await check(cwd, ["--package", pkg]);
  assert.notEqual(mismatch.status, 0, mismatch.stdout);
  assert.match(mismatch.stderr, /Next and Vercel CSP route rules differ/);
});

test("rejects stale hashes and HTML changed after generation", async (t) => {
  const cwd = await fixture(t, async ({ put, hashes }) => {
    hashes["/ledger"] = [hash("stale script")];
    await put(".csp/csp-script-hashes.json", hashes);
    await put(".next/server/app/ledger.html", document("ledger", "self.changed()"));
  });
  const result = await check(cwd);
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, /generated CSP hash manifest does not match HTML/);
});

test("rejects missing and duplicate concrete route policies", async (t) => {
  const missing = await fixture(t, async ({ cwd }) => unlink(path.join(cwd, ".next/server/app/architecture.html")));
  const missingResult = await check(missing);
  assert.notEqual(missingResult.status, 0, missingResult.stdout);
  assert.match(missingResult.stderr, /Emitted Next HTML route set differs/);

  const duplicate = await fixture(t, async ({ put, records }) => {
    records.push(records.find((record) => record.source === "/ledger"));
    await put(".next/routes-manifest.json", {
      version: 3, appType: "app", basePath: "", pages404: true,
      dynamicRoutes: [{ page: "/ledger/[txId]", regex: "^/ledger/([^/]+?)(?:/)?$" }], onMatchHeaders: [],
      rewriteHeaders: { pathHeader: "x-nextjs-rewritten-path", queryHeader: "x-nextjs-rewritten-query" },
      redirects: [
        { source: "/:path+/", destination: "/:path+", statusCode: 308, regex: "^(?:/((?:[^/]+?)(?:/(?:[^/]+?))*))/$" },
        { source: "/pricing", destination: "/editions", statusCode: 301, regex: "^(?!/_next)/pricing(?:/)?$" },
      ], headers: records, rewrites: { beforeFiles: [], afterFiles: [], fallback: [] },
    });
  });
  const duplicateResult = await check(duplicate);
  assert.notEqual(duplicateResult.status, 0, duplicateResult.stdout);
  assert.match(duplicateResult.stderr, /Unexpected or repeated concrete CSP rule/);
});

test("requires a lowercase full SHA and rejects a nonexistent package directory", async (t) => {
  const cwd = await fixture(t);
  const badSha = spawnSync(process.execPath, [script, "--sha", sha.toUpperCase()], { cwd, encoding: "utf8" });
  assert.notEqual(badSha.status, 0);
  const badPackage = await check(cwd, ["--package", path.join(cwd, "missing-package")]);
  assert.notEqual(badPackage.status, 0);
  assert.match(badPackage.stderr, /config\.json|artifact|regular/);
});

test("allows only an absent or empty ordinary daemon map in a Vercel package", async (t) => {
  const cwd = await fixture(t);
  const pkg = await packageFixture(cwd, true);
  const config = JSON.parse(await readFile(path.join(pkg, "config.json"), "utf8"));
  const expected = packagePolicies(config, publicRoutes);
  assert.deepEqual(packagePolicies({ ...config, daemons: {} }, publicRoutes), expected);

  const malformed = [
    { worker: {} }, null, [], false, "", 0, undefined, Object.create(null),
    Object.defineProperty({}, "worker", { value: {} }),
  ];
  for (const daemons of malformed) {
    assert.throws(() => packagePolicies({ ...config, daemons }, publicRoutes), /Unsupported Vercel package route manifest/);
  }
  assert.throws(() => packagePolicies({ ...config, daemons: {}, unknown: {} }, publicRoutes),
    /Unsupported Vercel package route manifest/);
});

test("rejects corrupted Vercel prerender metadata and competing static output", async (t) => {
  const cwd = await fixture(t);
  const pkg = await packageFixture(cwd);
  const configFile = path.join(pkg, "functions", "ledger.prerender-config.json");
  const original = await readFile(configFile, "utf8");
  const config = JSON.parse(original);
  config.initialStatus = 404;
  await writeFile(configFile, JSON.stringify(config, null, 2));
  const result = await check(cwd, ["--package", pkg]);
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, /unexpected Vercel prerender status/);

  const invalidGroup = { ...JSON.parse(original), group: "incorrect" };
  await writeFile(configFile, JSON.stringify(invalidGroup));
  const requestMetadata = await check(cwd, ["--package", pkg]);
  assert.notEqual(requestMetadata.status, 0, requestMetadata.stdout);
  assert.match(requestMetadata.stderr, /unsupported Vercel prerender request metadata/);

  await writeFile(configFile, original);
  await writeFile(path.join(pkg, "static", "architecture"), "duplicate static route output");
  const conflict = await check(cwd, ["--package", pkg]);
  assert.notEqual(conflict.status, 0, conflict.stdout);
  assert.match(conflict.stderr, /competing Vercel route artifact/);
});

test("rejects a non-success initial status on an ordinary canonical page", async (t) => {
  const cwd = await fixture(t);
  const file = path.join(cwd, ".next", "prerender-manifest.json");
  const manifest = JSON.parse(await readFile(file, "utf8"));
  manifest.routes["/architecture"].initialStatus = 404;
  await writeFile(file, JSON.stringify(manifest));

  const result = await check(cwd);
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, /Canonical HTML page must have a successful initial status/);
});
