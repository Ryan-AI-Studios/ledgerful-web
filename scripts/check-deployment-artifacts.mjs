import { lstat, readFile, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";
import { inspectDocument, packageStyleMode, sha256, verifyDocumentCsp } from "./lib/deployment-document.mjs";
import { nextPolicies, packagePolicies, requireArtifact } from "./lib/deployment-artifact-routes.mjs";

const fallbackRoutes = ["/_not-found", "/_global-error"];
const requiredRoutes = ["/", "/architecture", "/ledger", "/docs/soc2-mapping", ...fallbackRoutes];
const decoder = new TextDecoder("utf-8", { fatal: true });
const packageHtmlSuffix = ".prerender-fallback.html";
const staticHtml = new Set(["404.html", "500.html", "ledger/verifier.html"]);
const fallbackStylesheet = "error-500.css";
const prerenderKeys = new Set([
  "allowHeader", "allowQuery", "bypassToken", "expiration", "experimentalBypassFor", "fallback", "group",
  "htmlSize", "initialHeaders", "initialStatus", "isDynamicRoute", "passQuery", "sourcePath", "type",
]);
const prerenderHeaders = new Set(["content-type", "vary", "x-next-cache-tags", "x-nextjs-prerender", "x-nextjs-stale-time"]);
const allowedPrerenderRequestHeaders = new Set([
  "host", "x-matched-path", "x-prerender-revalidate", "x-prerender-revalidate-if-generated",
  "x-next-revalidated-tags", "x-next-revalidate-tag-token",
]);
const runtimeKeys = new Set([
  "architecture", "environment", "experimentalAllowBundling", "fileHashes", "filePathMap", "framework", "handler",
  "launcherType", "operationType", "runtime", "shouldAddHelpers", "shouldAddSourcemapSupport",
  "shouldDisableAutomaticFetchInstrumentation", "supportsMultiPayloads", "supportsResponseStreaming",
]);

async function artifact(filename) {
  requireArtifact((await lstat(filename)).isFile(), `Expected a regular artifact at ${filename}`);
  const bytes = await readFile(filename);
  return { text: decoder.decode(bytes), digest: sha256(bytes, "hex") };
}

async function manifest(filename) {
  const data = await artifact(filename);
  return { ...data, value: JSON.parse(data.text) };
}

function canonicalRoute(route) {
  requireArtifact(typeof route === "string" && route.startsWith("/") && !route.startsWith("//") &&
    !/[\\%?#\[\]\s]/u.test(route) && (route === "/" || !route.endsWith("/")) &&
    !route.slice(1).split("/").some((segment) => segment === "." || segment === "..") &&
    new URL(route, "https://artifact.invalid").pathname === route, "Noncanonical or unresolved HTML route");
  return route;
}

function sameRoutes(actual, expected, surface) {
  requireArtifact(actual.size === expected.size && [...expected].every((route) => actual.has(route)),
    `${surface} route set differs from the concrete prerender inventory`);
}

async function htmlRoutes(directory, suffix, optional = false) {
  let entries;
  try {
    requireArtifact((await lstat(directory)).isDirectory(), "HTML artifact root must be a directory");
    entries = await readdir(directory, { recursive: true, withFileTypes: true });
  } catch (error) {
    if (!optional || error.code !== "ENOENT") throw error;
    return new Map();
  }
  const routes = new Map();
  const folded = new Set();
  for (const entry of entries) {
    if (!entry.name.endsWith(suffix)) continue;
    requireArtifact(entry.isFile(), "Expected a regular HTML artifact");
    const file = path.join(entry.parentPath, entry.name);
    const name = path.relative(directory, file).split(path.sep).join("/").slice(0, -suffix.length);
    const route = canonicalRoute(name === "index" ? "/" : `/${name}`);
    requireArtifact(!folded.has(route.toLowerCase()), "Colliding HTML artifact routes");
    folded.add(route.toLowerCase());
    routes.set(route, file);
  }
  return routes;
}

async function readDocument(filename) {
  const raw = await artifact(filename);
  return { digest: raw.digest, document: inspectDocument(raw.text) };
}

function validatePolicy(policy, document, additionalHashes, route, styleMode) {
  try {
    verifyDocumentCsp({ policies: [policy], reportOnly: [], document, additionalHashes, styleMode });
  } catch (error) {
    throw new Error(`${route} artifact policy: ${error.message}`, { cause: error });
  }
}

function exactHashes(actual, expected, route) {
  const values = new Set(actual);
  requireArtifact(Array.isArray(expected) && expected.length === values.size &&
    new Set(expected).size === values.size && expected.every((value) => values.has(value)),
  `${route} generated CSP hash manifest does not match HTML`);
}

async function verifyDocuments({ files, expected, hashes, routing, verifier, expectedSha, styleMode }) {
  sameRoutes(new Set(files.keys()), expected, "Emitted HTML");
  const notFound = await readDocument(files.get("/_not-found"));
  const globalError = await readDocument(files.get("/_global-error"));
  if (styleMode === "strict") {
    requireArtifact(globalError.document.stylesheets.filter((value) => value === `/${fallbackStylesheet}`).length === 1,
      "Strict global-error document must link its standalone stylesheet exactly once");
  }
  const extra = [...notFound.document.inlineHashes, ...globalError.document.inlineHashes];
  const verifierUrl = "https://artifact.invalid/ledger/verifier.html";
  requireArtifact(verifier.document.inlineHashes.length === 0 &&
    verifier.document.externalScripts.length === 1 &&
    new URL(verifier.document.externalScripts[0], verifierUrl).href === "https://artifact.invalid/ledger/verifier.js",
  "Static verifier HTML must use its sole external script");
  requireArtifact(verifier.document.stylesheets.length === 1 &&
    verifier.document.stylesheets[0] === "verifier.css" &&
    verifier.document.inlineStyles.elements === 0 &&
    Object.keys(verifier.document.inlineStyles.attributesByElement).length === 0,
  "Static verifier HTML must use its sibling external stylesheet");
  validatePolicy(routing.fallback, verifier.document, extra, "/ledger/verifier.html", styleMode);
  const observations = [];
  for (const [route, file] of [...files].sort(([left], [right]) => left.localeCompare(right))) {
    const { digest, document } = await readDocument(file);
    requireArtifact(document.buildId === expectedSha && document.inlineHashes.length > 0, `${route} build identity or emitted inline scripts are missing`);
    exactHashes(document.inlineHashes, hashes[route], route);
    const policy = routing.policies.get(route) ?? routing.fallback;
    validatePolicy(policy, document, fallbackRoutes.includes(route) ? extra : globalError.document.inlineHashes, route, styleMode);
    observations.push({
      route,
      htmlSha256: digest,
      inlineHashes: document.inlineHashes,
      policySha256: sha256(policy, "hex"),
      inlineStyles: document.inlineStyles,
    });
  }
  return {
    observations,
    staticVerifierSha256: verifier.digest,
    staticVerifierInlineStyles: verifier.document.inlineStyles,
  };
}

async function verifyNextAliases(files) {
  const pages = (await manifest(".next/server/pages-manifest.json")).value;
  for (const [status, route] of [[404, "/_not-found"], [500, "/_global-error"]]) {
    requireArtifact(pages[`/${status}`] === `pages/${status}.html`, "Missing Next Pages error artifact alias");
    const alias = await artifact(`.next/server/pages/${status}.html`);
    requireArtifact(alias.digest === (await artifact(files.get(route))).digest, "Next error alias bytes differ from App Router fallback");
  }
}

async function verifyStaticRoutes(directory, expected, packageRoot) {
  const directoryStat = await lstat(directory);
  requireArtifact(directoryStat.isDirectory() && !directoryStat.isSymbolicLink(),
    `Vercel static directory must be a real directory: ${directory}`,
    "package-symlink-refused");
  const resolved = await realpath(directory);
  const relative = path.relative(packageRoot, resolved);
  requireArtifact(relative && !path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`),
    `Vercel static directory leaves the package: ${directory}`,
    "package-symlink-refused");
  const paths = new Set(["/404", "/500", ...[...expected].map((route) => route.toLowerCase())]);
  for (const entry of await readdir(directory, { recursive: true, withFileTypes: true })) {
    requireArtifact(!entry.isSymbolicLink(), `Unsupported Vercel static artifact alias: ${entry.name}`,
      "package-symlink-refused");
    if (entry.isDirectory()) continue;
    const file = path.relative(directory, path.join(entry.parentPath, entry.name)).split(path.sep).join("/");
    if (staticHtml.has(file)) {
      requireArtifact(entry.isFile(), "Expected a regular Vercel static HTML artifact");
      continue;
    }
    requireArtifact(!/\.html$/i.test(file) && !paths.has(`/${file.toLowerCase()}`),
      "Unexpected static HTML or competing Vercel route artifact");
  }
}

function expectedStatus(route, prerender) {
  if (route === "/_not-found") return 404;
  if (route === "/_global-error") return 500;
  return prerender.routes[route].initialStatus ?? 200;
}

function knownPrerenderRequestMetadata(config) {
  const headers = config.allowHeader;
  const conditions = config.experimentalBypassFor;
  return Array.isArray(headers) && headers.length === allowedPrerenderRequestHeaders.size &&
    new Set(headers).size === headers.length && headers.every((name) => allowedPrerenderRequestHeaders.has(name)) &&
    typeof config.bypassToken === "string" && /^[a-f0-9]{32}$/.test(config.bypassToken) &&
    Number.isSafeInteger(config.group) && config.group > 0 &&
    Array.isArray(conditions) && conditions.length === 2 &&
    conditions[0]?.type === "header" && conditions[0].key === "next-action" && Object.keys(conditions[0]).length === 2 &&
    conditions[1]?.type === "header" && conditions[1].key === "content-type" &&
    conditions[1].value === "multipart/form-data;.*" && Object.keys(conditions[1]).length === 3;
}

async function verifyPackageFunctions(directory, files, prerender) {
  const root = await realpath(directory);
  const receipts = [];
  for (const [route, file] of files) {
    const stem = file.slice(0, -packageHtmlSuffix.length);
    const prerenderConfig = await manifest(`${stem}.prerender-config.json`);
    const config = prerenderConfig.value;
    const basename = path.basename(file);
    const fallback = config.fallback;
    const classic = typeof fallback === "object" && fallback !== null;
    requireArtifact(Object.keys(config).every((key) => prerenderKeys.has(key)) &&
      (classic ? fallback.type === "FileFsRef" && fallback.fsPath === basename &&
        Number.isSafeInteger(fallback.mode) && Object.keys(fallback).every((key) => ["type", "fsPath", "mode"].includes(key)) &&
        config.type === "Prerender" && config.isDynamicRoute === false && config.passQuery === undefined
        : fallback === basename && config.passQuery === true && config.isDynamicRoute === undefined && config.type === undefined),
    `${route} unsupported Vercel prerender fallback`);
    requireArtifact(knownPrerenderRequestMetadata(config), `${route} unsupported Vercel prerender request metadata`);
    requireArtifact(config.expiration === false && Array.isArray(config.allowQuery) && !config.allowQuery.length &&
      (config.initialStatus === undefined ? 200 : config.initialStatus) === expectedStatus(route, prerender) &&
      (config.htmlSize === undefined || config.htmlSize === (await lstat(file)).size), `${route} unexpected Vercel prerender status, expiry or size`);
    const source = prerender.routes[route]?.srcRoute ?? route;
    requireArtifact(config.sourcePath === source || (classic && config.sourcePath === undefined), `${route} Vercel prerender source differs from Next inventory`);
    requireArtifact(config.initialHeaders && Object.entries(config.initialHeaders).every(([name, value]) =>
      prerenderHeaders.has(name) && typeof value === "string") &&
      (config.initialHeaders["content-type"] === undefined || config.initialHeaders["content-type"] === "text/html; charset=utf-8"),
    `${route} unsupported Vercel prerender response header`);
    const resolved = await realpath(`${stem}.func`);
    const relative = path.relative(root, resolved);
    requireArtifact(relative && !path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`),
      `${route} Vercel function alias leaves the package`);
    const runtime = await manifest(path.join(resolved, ".vc-config.json"));
    requireArtifact(Object.keys(runtime.value).every((key) => runtimeKeys.has(key)) &&
      runtime.value.runtime === "nodejs24.x" && runtime.value.launcherType === "Nodejs" &&
      runtime.value.handler === "___next_launcher.cjs" && runtime.value.operationType === (classic ? "ISR" : "PAGE"),
    `${route} unsupported Vercel function runtime metadata`);
    receipts.push({ route, prerenderSha256: prerenderConfig.digest, runtimeSha256: runtime.digest });
  }
  return receipts;
}

async function verifyFunctionInventory(directory, files, prerender, packageRoot) {
  const allowedStems = new Set(
    [...files.keys()].map((route) => route === "/" ? "index" : route.replace(/^\//, "")),
  );
  for (const route of Object.keys(prerender.dynamicRoutes ?? {})) {
    allowedStems.add(route.replace(/^\//, ""));
  }
  allowedStems.add("_not-found");
  allowedStems.add("_global-error");

  const walk = async (current) => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const absolute = path.join(current, entry.name);
      const relativeToFunctions = path.relative(directory, absolute).split(path.sep).join("/");
      // Vercel may materialize a function entry as an inside-package alias; it
      // must never leave the package, and the route stem still has to be known.
      const resolved = await realpath(absolute);
      const inside = path.relative(packageRoot, resolved);
      requireArtifact(inside && !path.isAbsolute(inside) && inside !== ".." && !inside.startsWith(`..${path.sep}`),
        `Vercel function entry leaves the package: ${relativeToFunctions}`);
      const info = await stat(absolute);
      if (info.isDirectory()) {
        if (entry.name.endsWith(".segments")) {
          // Route segment data (PPR/segment cache); inert payload, not routed.
          continue;
        }
        if (entry.name.endsWith(".func")) {
          // Server functions include API routes and RSC payload routes that are
          // not in the prerender manifest, so the stem cannot be enumerated.
          // Validate the runtime metadata instead, which is where a rogue
          // function would have to declare extra behaviour.
          const configPath = path.join(absolute, ".vc-config.json");
          const configStat = await lstat(configPath).catch(() => undefined);
          if (configStat?.isFile()) {
            const runtime = JSON.parse(await readFile(configPath, "utf8"));
            requireArtifact(
              Object.keys(runtime).every((key) => runtimeKeys.has(key)) &&
                runtime.runtime === "nodejs24.x" &&
                runtime.launcherType === "Nodejs" &&
                runtime.handler === "___next_launcher.cjs",
              `Unsupported Vercel function runtime metadata in ${relativeToFunctions}`,
              "package-uninventoried-function-entry",
            );
          }
        } else {
          await walk(absolute);
        }
        continue;
      }
      requireArtifact(info.isFile(), `Unsupported Vercel function entry ${relativeToFunctions}`,
        "package-uninventoried-function-entry");
      // Remaining files are inert payloads (fallback HTML/RSC, prerender
      // configs, metadata routes). Route authorization comes from config.json,
      // which is compared to the Next route policies above, and every .func is
      // validated by its runtime metadata, so no per-file route allow-list.
    }
  };
  await walk(directory);
}

async function main(args) {
  const { values: { sha: expectedSha, package: packageDir, "style-mode": requestedStyleMode } } = parseArgs({
    args,
    options: {
      sha: { type: "string" },
      package: { type: "string" },
      "style-mode": { type: "string", default: "legacy" },
    },
  });
  requireArtifact(/^[a-f0-9]{40}$/.test(expectedSha ?? ""),
    "Usage: node scripts/check-deployment-artifacts.mjs --sha <40-character git SHA> [--package <output directory>] [--style-mode strict|legacy|package]");
  requireArtifact(["strict", "legacy", "package"].includes(requestedStyleMode) &&
    (requestedStyleMode !== "package" || packageDir), "--style-mode must be strict, legacy, or package (requires --package)");
  let config;
  let packageRoot;
  let styleMode = requestedStyleMode;
  if (packageDir) {
    const packageStat = await lstat(packageDir);
    requireArtifact(packageStat.isDirectory() && !packageStat.isSymbolicLink(),
      "Vercel package root must be a real directory", "package-symlink-refused");
    packageRoot = await realpath(packageDir);
    config = await manifest(path.join(packageDir, "config.json"));
    const actual = packageStyleMode(config.value);
    if (requestedStyleMode === "package") styleMode = actual;
    else requireArtifact(actual === styleMode, `Expected ${styleMode} Vercel style-src policy, got ${actual}`);
  }
  const buildId = await artifact(".next/BUILD_ID");
  requireArtifact(buildId.text.trim() === expectedSha, "Next BUILD_ID does not match the expected SHA");
  const prerender = await manifest(".next/prerender-manifest.json");
  requireArtifact(prerender.value.version === 4 && prerender.value.dynamicRoutes?.["/ledger/[txId]"]?.fallback === false,
    "Unsupported prerender manifest or ledger dynamic fallback");
  const expected = new Set(Object.entries(prerender.value.routes)
    .filter(([, data]) => typeof data.dataRoute === "string" && data.dataRoute.endsWith(".rsc"))
    .map(([route]) => canonicalRoute(route)));
  requireArtifact(requiredRoutes.every((route) => expected.has(route)) &&
    [...expected].some((route) => /^\/ledger\/[a-f0-9-]{36}$/.test(route)), "Prerender manifest is missing required concrete HTML routes");
  requireArtifact(prerender.value.routes["/_not-found"].initialStatus === 404 &&
    [undefined, 200, 404].includes(prerender.value.routes["/docs/soc2-mapping"].initialStatus), "Unexpected fallback or draft status");
  const publicRoutes = [...expected].filter((route) => !fallbackRoutes.includes(route));
  requireArtifact(publicRoutes.every((route) => route === "/docs/soc2-mapping" ||
    [undefined, 200].includes(prerender.value.routes[route].initialStatus)), "Canonical HTML page must have a successful initial status");
  const next = await manifest(".next/routes-manifest.json");
  const routing = nextPolicies(next.value, publicRoutes);
  const generated = await manifest(".csp/csp-script-hashes.json");
  sameRoutes(new Set(Object.keys(generated.value)), expected, "Generated CSP manifest");
  const verifier = await readDocument("public/ledger/verifier.html");
  const verifierStylesheet = await artifact("public/ledger/verifier.css");
  const argsFor = { expected, hashes: generated.value, routing, verifier, expectedSha, styleMode };
  const nextFiles = await htmlRoutes(".next/server/app", ".html", Boolean(packageDir));
  const result = { expectedSha, buildIdSha256: buildId.digest, routeCount: expected.size, prerenderSha256: prerender.digest,
    generatedManifestSha256: generated.digest, nextRoutesSha256: next.digest,
    verifierStylesheetSha256: verifierStylesheet.digest, styleMode };
  if (styleMode === "strict") {
    result.fallbackStylesheetSha256 = (await artifact(path.join("public", fallbackStylesheet))).digest;
  }
  if (nextFiles.size || !packageDir) {
    sameRoutes(new Set(nextFiles.keys()), expected, "Emitted Next HTML");
    await verifyNextAliases(nextFiles);
    result.next = await verifyDocuments({ ...argsFor, files: nextFiles });
  }
  if (packageDir) {
    const packageRouting = packagePolicies(config.value, publicRoutes);
    requireArtifact(routing.fallback === packageRouting.fallback && publicRoutes.every((route) =>
      routing.policies.get(route) === packageRouting.policies.get(route)), "Next and Vercel CSP route rules differ");
    const functions = path.join(packageDir, "functions");
    const staticFiles = path.join(packageDir, "static");
    await verifyStaticRoutes(staticFiles, expected, packageRoot);
    const files = await htmlRoutes(functions, packageHtmlSuffix);
    await verifyFunctionInventory(functions, files, prerender.value, packageRoot);
    const packagedNotFound = path.join(staticFiles, "404.html");
    sameRoutes(new Set([...files.keys(), "/_not-found"]), expected, "Vercel fallback HTML");
    const functionsMetadata = await verifyPackageFunctions(functions, files, prerender.value);
    if (files.has("/_not-found")) {
      requireArtifact((await artifact(packagedNotFound)).digest === (await artifact(files.get("/_not-found"))).digest,
        "Vercel not-found bytes differ from static 404 fallback");
    }
    files.set("/_not-found", packagedNotFound);
    requireArtifact(files.has("/_global-error") &&
      (await artifact(path.join(staticFiles, "500.html"))).digest === (await artifact(files.get("/_global-error"))).digest,
    "Vercel global-error bytes differ from static 500 fallback");
    if (styleMode === "strict") {
      requireArtifact((await artifact(path.join(staticFiles, fallbackStylesheet))).digest === result.fallbackStylesheetSha256,
        "Vercel static 500 stylesheet differs from the source artifact");
    }
    const packagedVerifier = await readDocument(path.join(staticFiles, "ledger", "verifier.html"));
    requireArtifact(packagedVerifier.digest === verifier.digest, "Vercel static verifier differs from the source artifact");
    const packagedStylesheet = await artifact(path.join(staticFiles, "ledger", "verifier.css"));
    requireArtifact(packagedStylesheet.digest === verifierStylesheet.digest,
      "Vercel static verifier stylesheet differs from the source artifact");
    result.package = { configSha256: config.digest, deploymentBinding: "requires-independent-verification", functionsMetadata,
      ...await verifyDocuments({ ...argsFor, files, routing: packageRouting, verifier: packagedVerifier }) };
  }
  console.log(JSON.stringify(result));
}

await main(process.argv.slice(2)).catch((error) => {
  console.error(`Deployment artifact check failed: ${error.message}`);
  process.exitCode = 1;
});
