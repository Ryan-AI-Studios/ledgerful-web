import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rename, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const sha = "07c7bf15dcaaca517f20f971eba376ef8603e776";
const uuid = "00000000-0000-0000-0000-000000000000";
const txRoute = `/ledger/${uuid}`;
const routes = ["/", "/architecture", "/ledger", txRoute, "/docs/soc2-mapping", "/_not-found", "/_global-error"];
const publicRoutes = routes.filter((route) => route !== "/_not-found" && route !== "/_global-error");
const script = fileURLToPath(new URL("../scripts/check-deployment-artifacts.mjs", import.meta.url));
const hash = (value) => `sha256-${createHash("sha256").update(value).digest("base64")}`;
const csp = (hashes) => `default-src 'self'; script-src 'self' ${[...new Set(hashes)].sort().map((value) => `'${value}'`).join(" ")}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`;

function document(name, code) {
  const flight = `0:${JSON.stringify({ b: sha })}`;
  const flightScript = `self.__next_f.push([1,${JSON.stringify(`${flight}\n`)}]);`;
  const styles = name === "/_global-error" ? '<link rel="stylesheet" href="/error-500.css">' : "";
  return `<!doctype html><html><head>${styles}</head><body><script>${flightScript}</script><script>${code}</script><main>${name}</main></body></html>`;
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
  const hashes = Object.fromEntries(Object.entries(docs).map(([route, html]) => [route,
    [...new Set([...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => hash(match[1])))].sort()]));
  await put(".csp/csp-script-hashes.json", hashes);
  await put("public/ledger/verifier.html", '<!doctype html><link rel="stylesheet" href="verifier.css"><script src="/ledger/verifier.js"></script>');
  await put("public/ledger/verifier.css", "body { margin: 2rem; }");
  await put("public/error-500.css", "body { margin: 0; }");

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
  if (mutate) await mutate({ cwd, put, docs, hashes, records });
  return cwd;
}

async function packageFixture(cwd) {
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
      type: "Prerender", isDynamicRoute: false,
      fallback: { type: "FileFsRef", fsPath: path.basename(fallbackName), mode: 0o100644 },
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
      runtime: "nodejs24.x", launcherType: "Nodejs", handler: "___next_launcher.cjs", operationType: "ISR",
    });
  }
  await put("static/404.html", docs["/_not-found"]);
  await put("static/500.html", docs["/_global-error"]);
  await put("static/error-500.css", "body { margin: 0; }");
  await put("static/ledger/verifier.html", '<!doctype html><link rel="stylesheet" href="verifier.css"><script src="/ledger/verifier.js"></script>');
  await put("static/ledger/verifier.css", "body { margin: 2rem; }");
  return pkg;
}

async function check(cwd, args = []) {
  return spawnSync(process.execPath, [script, "--sha", sha, ...args], { cwd, encoding: "utf8", timeout: 10_000 });
}

async function setStrictStyles(cwd, pkg) {
  const nextPath = path.join(cwd, ".next/routes-manifest.json");
  const next = JSON.parse(await readFile(nextPath, "utf8"));
  for (const { headers } of next.headers) {
    headers[0].value = headers[0].value.replace(" 'unsafe-inline'", "");
  }
  await writeFile(nextPath, JSON.stringify(next));
  const packagePath = path.join(pkg, "config.json");
  const config = JSON.parse(await readFile(packagePath, "utf8"));
  for (const { headers } of config.routes) {
    if (!headers?.["content-security-policy"]) continue;
    headers["content-security-policy"] = headers["content-security-policy"].replace(" 'unsafe-inline'", "");
  }
  await writeFile(packagePath, JSON.stringify(config));
}

test("style policy is explicit for new packages and inferred from package evidence for archive inspection", async (t) => {
  const cwd = await fixture(t);
  const pkg = await packageFixture(cwd);
  const legacy = await check(cwd, ["--package", pkg, "--style-mode", "package"]);
  assert.equal(legacy.status, 0, legacy.stderr);
  assert.equal(JSON.parse(legacy.stdout).styleMode, "legacy");

  const mismatch = await check(cwd, ["--package", pkg, "--style-mode", "strict"]);
  assert.notEqual(mismatch.status, 0, mismatch.stdout);
  assert.match(mismatch.stderr, /Expected strict Vercel style-src policy, got legacy/);

  await setStrictStyles(cwd, pkg);
  for (const mode of ["strict", "package"]) {
    const strict = await check(cwd, ["--package", pkg, "--style-mode", mode]);
    assert.equal(strict.status, 0, strict.stderr);
    assert.equal(JSON.parse(strict.stdout).styleMode, "strict");
  }
});

test("strict artifact mode rejects inline styles in Next HTML and a packaged 500 fallback", async (t) => {
  const cwd = await fixture(t);
  const pkg = await packageFixture(cwd);
  await setStrictStyles(cwd, pkg);
  const app = path.join(cwd, ".next/server/app/index.html");
  const initial = await readFile(app, "utf8");
  await writeFile(app, initial.replace("<main>", '<main style="color:red">'));
  const next = await check(cwd, ["--style-mode", "strict"]);
  assert.notEqual(next.status, 0, next.stdout);
  assert.match(next.stderr, /\/ artifact policy: Strict style policy/);
  await writeFile(app, initial);

  const fallback = path.join(pkg, "functions/_global-error.prerender-fallback.html");
  const html = (await readFile(fallback, "utf8")).replace("</body>", "<style>body { color: red }</style></body>");
  await writeFile(fallback, html);
  await writeFile(path.join(pkg, "static/500.html"), html);
  const packaged = await check(cwd, ["--package", pkg, "--style-mode", "package"]);
  assert.notEqual(packaged.status, 0, packaged.stdout);
  assert.match(packaged.stderr, /\/_global-error artifact policy: Strict style policy/);
});

test("strict artifact mode requires the standalone 500 stylesheet reference and packaged bytes", async (t) => {
  const cwd = await fixture(t);
  const pkg = await packageFixture(cwd);
  await setStrictStyles(cwd, pkg);
  const nextFallback = path.join(cwd, ".next/server/app/_global-error.html");
  const nextAlias = path.join(cwd, ".next/server/pages/500.html");
  const body = await readFile(nextFallback, "utf8");
  const unstyled = body.replace('<link rel="stylesheet" href="/error-500.css">', "");
  await writeFile(nextFallback, unstyled);
  await writeFile(nextAlias, unstyled);
  const missing = await check(cwd, ["--style-mode", "strict"]);
  assert.notEqual(missing.status, 0, missing.stdout);
  assert.match(missing.stderr, /Strict global-error document must link its standalone stylesheet/);
  await writeFile(nextFallback, body);
  await writeFile(nextAlias, body);

  await writeFile(path.join(pkg, "static/error-500.css"), "body { margin: 1rem; }");
  const different = await check(cwd, ["--package", pkg, "--style-mode", "package"]);
  assert.notEqual(different.status, 0, different.stdout);
  assert.match(different.stderr, /Vercel static 500 stylesheet differs from the source artifact/);
});

test("offline checker accepts complete Next output with exact route and hash inventory", async (t) => {
  const cwd = await fixture(t);
  const result = await check(cwd);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const report = JSON.parse(result.stdout);
  assert.equal(report.routeCount, routes.length);
  assert.deepEqual(report.next.staticVerifierInlineStyles, { attributesByElement: {}, elements: 0 });
});

test("verifier stylesheet must match the source and use a sibling path", async (t) => {
  const cwd = await fixture(t);
  const pkg = await packageFixture(cwd);
  await writeFile(path.join(pkg, "static/ledger/verifier.css"), "body { margin: 1rem; }");
  const mismatch = await check(cwd, ["--package", pkg]);
  assert.notEqual(mismatch.status, 0, mismatch.stdout);
  assert.match(mismatch.stderr, /static verifier stylesheet differs/);

  const htmlPath = path.join(cwd, "public/ledger/verifier.html");
  const html = await readFile(htmlPath, "utf8");
  await writeFile(htmlPath, html.replace('href="verifier.css"', 'href="/ledger/verifier.css"'));
  const absolutePath = await check(cwd);
  assert.notEqual(absolutePath.status, 0, absolutePath.stdout);
  assert.match(absolutePath.stderr, /must use its sibling external stylesheet/);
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

test("rejects uninventoried function artifacts and symlinked package roots", async (t) => {
  const cwd = await fixture(t);
  const pkg = await packageFixture(cwd);

  await writeFile(path.join(pkg, "functions", "ledger.rsc"), "rsc payload");
  let result = await check(cwd, ["--package", pkg]);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  await unlink(path.join(pkg, "functions", "ledger.rsc"));


  await mkdir(path.join(pkg, "functions", "rogue.func"));
  await writeFile(path.join(pkg, "functions", "rogue.func", ".vc-config.json"), JSON.stringify({
    runtime: "nodejs24.x", launcherType: "Nodejs", handler: "___next_launcher.cjs",
    operationType: "PAGE", headers: { "content-security-policy": "default-src *" },
  }));
  result = await check(cwd, ["--package", pkg]);
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, /package-uninventoried-function-entry: .*Unsupported Vercel function runtime metadata/);
  await rm(path.join(pkg, "functions", "rogue.func"), { recursive: true });

  const staticReal = path.join(cwd, "static-real");
  await rename(path.join(pkg, "static"), staticReal);
  await symlink(staticReal, path.join(pkg, "static"), "junction");
  result = await check(cwd, ["--package", pkg]);
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, /package-symlink-refused: .*(static directory must be a real directory|static directory leaves the package)/);
  await unlink(path.join(pkg, "static"));

  await rename(pkg, path.join(cwd, "package-real"));
  await symlink(path.join(cwd, "package-real"), pkg, "junction");
  result = await check(cwd, ["--package", pkg]);
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, /package root must be a real directory/);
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
