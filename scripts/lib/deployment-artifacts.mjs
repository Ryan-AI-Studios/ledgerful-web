import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import { inspectDocument, sha256, verifyDocumentCsp } from "./deployment-document.mjs";
import { nextPolicies, packagePolicies, requireArtifact } from "./deployment-artifact-routes.mjs";

const fallbackRoutes = ["/_not-found", "/_global-error"];
const requiredRoutes = ["/", "/architecture", "/ledger", "/docs/soc2-mapping", ...fallbackRoutes];
const decoder = new TextDecoder("utf-8", { fatal: true });
const packageHtmlSuffix = ".prerender-fallback.html";
export const nativePackageDir = ".next/output";
const staticHtml = new Set(["404.html", "500.html", "ledger/verifier.html"]);
const prerenderKeys = new Set([
  "allowHeader", "allowQuery", "bypassToken", "expiration", "experimentalBypassFor", "fallback", "group",
  "htmlSize", "initialHeaders", "initialStatus", "isDynamicRoute", "passQuery", "sourcePath", "type",
]);
const nativePrerenderKeys = new Set(["exposeErrBody", "initialMetadata"]);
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
    `${surface} route set differs from the concrete prerender inventory (found ${actual.size}, expected ${expected.size})`);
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

function validatePolicy(policy, document, additionalHashes, route) {
  try {
    verifyDocumentCsp({ policies: [policy], reportOnly: [], document, additionalHashes });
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

async function verifyDocuments({ files, expected, hashes, routing, verifier, expectedBuildId }) {
  sameRoutes(new Set(files.keys()), expected, "Emitted HTML");
  const notFound = await readDocument(files.get("/_not-found"));
  const globalError = await readDocument(files.get("/_global-error"));
  const extra = [...notFound.document.inlineHashes, ...globalError.document.inlineHashes];
  const verifierUrl = "https://artifact.invalid/ledger/verifier.html";
  requireArtifact(verifier.document.inlineHashes.length === 0 &&
    verifier.document.externalScripts.length === 1 &&
    new URL(verifier.document.externalScripts[0], verifierUrl).href === "https://artifact.invalid/ledger/verifier.js",
  "Static verifier HTML must use its sole external script");
  validatePolicy(routing.fallback, verifier.document, extra, "/ledger/verifier.html");
  const observations = [];
  for (const [route, file] of [...files].sort(([left], [right]) => left.localeCompare(right))) {
    const { digest, document } = await readDocument(file);
    requireArtifact(document.buildId === expectedBuildId && document.inlineHashes.length > 0, `${route} build identity or emitted inline scripts are missing`);
    exactHashes(document.inlineHashes, hashes[route], route);
    const policy = routing.policies.get(route) ?? routing.fallback;
    validatePolicy(policy, document, fallbackRoutes.includes(route) ? extra : globalError.document.inlineHashes, route);
    observations.push({ route, htmlSha256: digest, inlineHashes: document.inlineHashes, policySha256: sha256(policy, "hex") });
  }
  return { observations, staticVerifierSha256: verifier.digest };
}

async function verifyNextAliases(files) {
  const pages = (await manifest(".next/server/pages-manifest.json")).value;
  for (const [status, route] of [[404, "/_not-found"], [500, "/_global-error"]]) {
    requireArtifact(pages[`/${status}`] === `pages/${status}.html`, "Missing Next Pages error artifact alias");
    const alias = await artifact(`.next/server/pages/${status}.html`);
    requireArtifact(alias.digest === (await artifact(files.get(route))).digest, "Next error alias bytes differ from App Router fallback");
  }
}

async function verifyStaticRoutes(directory, expected) {
  const paths = new Set(["/404", "/500", ...[...expected].map((route) => route.toLowerCase())]);
  for (const entry of await readdir(directory, { recursive: true, withFileTypes: true })) {
    requireArtifact(!entry.isSymbolicLink(), "Unsupported Vercel static artifact alias");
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

function knownNativePrerenderMetadata(config, route, fallbackSize) {
  const metadata = config.initialMetadata;
  return config.exposeErrBody === true && metadata !== null && typeof metadata === "object" &&
    !Array.isArray(metadata) && Object.keys(metadata).length === 2 &&
    metadata.compute === "static" && metadata.compute === route?.compute &&
    Number.isSafeInteger(metadata.htmlSize) && metadata.htmlSize > 0 &&
    metadata.htmlSize === route?.htmlSize && metadata.htmlSize === fallbackSize;
}

async function verifyPackageFunctions(directory, files, prerender, requireNative = false) {
  const root = await realpath(directory);
  const receipts = [];
  for (const [route, file] of files) {
    const stem = file.slice(0, -packageHtmlSuffix.length);
    const prerenderConfig = await manifest(`${stem}.prerender-config.json`);
    const config = prerenderConfig.value;
    const basename = path.basename(file);
    const fallback = config.fallback;
    const classic = typeof fallback === "object" && fallback !== null;
    requireArtifact(!requireNative || !classic, `${route} expected native Vercel prerender metadata`);
    requireArtifact(Object.keys(config).every((key) => prerenderKeys.has(key) || (!classic && nativePrerenderKeys.has(key))) &&
      (classic ? fallback.type === "FileFsRef" && fallback.fsPath === basename &&
        Number.isSafeInteger(fallback.mode) && Object.keys(fallback).every((key) => ["type", "fsPath", "mode"].includes(key)) &&
        config.type === "Prerender" && config.isDynamicRoute === false && config.passQuery === undefined
        : fallback === basename && config.passQuery === true && config.isDynamicRoute === undefined && config.type === undefined),
    `${route} unsupported Vercel prerender fallback`);
    requireArtifact(knownPrerenderRequestMetadata(config), `${route} unsupported Vercel prerender request metadata`);
    const hasNativeMetadata = config.exposeErrBody !== undefined || config.initialMetadata !== undefined;
    const fallbackSize = config.htmlSize !== undefined || hasNativeMetadata ? (await lstat(file)).size : undefined;
    requireArtifact(config.expiration === false && Array.isArray(config.allowQuery) && !config.allowQuery.length &&
      (config.initialStatus === undefined ? 200 : config.initialStatus) === expectedStatus(route, prerender) &&
      (config.htmlSize === undefined || config.htmlSize === fallbackSize), `${route} unexpected Vercel prerender status, expiry or size`);
    const nextRoute = prerender.routes[route];
    requireArtifact(!hasNativeMetadata || knownNativePrerenderMetadata(config, nextRoute, fallbackSize),
      `${route} unsupported Vercel native prerender metadata`);
    const source = nextRoute?.srcRoute ?? route;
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

async function prerenderInventory() {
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
  return { prerender, expected, publicRoutes };
}

async function nextHtmlInventory(expected, allowMissing = false) {
  const files = await htmlRoutes(".next/server/app", ".html", allowMissing);
  if (files.size || !allowMissing) {
    sameRoutes(new Set(files.keys()), expected, "Emitted Next HTML");
  }
  return files;
}

async function packageHtmlInventory(packageDir, expected, prerender, verifier, requireNative = false) {
  const functions = path.join(packageDir, "functions");
  const staticFiles = path.join(packageDir, "static");
  await verifyStaticRoutes(staticFiles, expected);
  const files = await htmlRoutes(functions, packageHtmlSuffix);
  const packagedNotFound = path.join(staticFiles, "404.html");
  sameRoutes(new Set([...files.keys(), "/_not-found"]), expected, "Vercel fallback HTML");
  const functionsMetadata = await verifyPackageFunctions(functions, files, prerender, requireNative);
  if (files.has("/_not-found")) {
    requireArtifact((await artifact(packagedNotFound)).digest === (await artifact(files.get("/_not-found"))).digest,
      "Vercel not-found bytes differ from static 404 fallback");
  }
  files.set("/_not-found", packagedNotFound);
  requireArtifact(files.has("/_global-error") &&
    (await artifact(path.join(staticFiles, "500.html"))).digest === (await artifact(files.get("/_global-error"))).digest,
  "Vercel global-error bytes differ from static 500 fallback");
  const packagedVerifier = await readDocument(path.join(staticFiles, "ledger", "verifier.html"));
  requireArtifact(packagedVerifier.digest === verifier.digest, "Vercel static verifier differs from the source artifact");
  return { files, functionsMetadata, packagedVerifier };
}

export function nativeAdapterSelected() {
  const adapter = process.env.NEXT_ADAPTER_PATH;
  if (!adapter) return false;
  // This is the builder entry point that emits the supported Build Output API shape.
  requireArtifact(path.isAbsolute(adapter) && adapter.replaceAll("\\", "/").endsWith("/@vercel/next/dist/adapter/index.js"),
    "Unsupported Next deployment adapter");
  return true;
}

export async function readBuildHtmlInventory(expectedBuildId) {
  const { prerender, expected } = await prerenderInventory();
  if (!nativeAdapterSelected()) {
    const packageDir = await lstat(nativePackageDir).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    requireArtifact(!packageDir, "Unexpected native package during a classic Next build");
    return nextHtmlInventory(expected);
  }

  const buildId = await artifact(".next/BUILD_ID");
  requireArtifact(buildId.text.trim() === expectedBuildId, "Native package build identity does not match");
  requireArtifact((await htmlRoutes(".next/server/app", ".html", true)).size === 0, "Conflicting conventional Next HTML and native package output");
  requireArtifact((await lstat(nativePackageDir)).isDirectory(), "Expected a regular native package directory");
  const config = (await manifest(path.join(nativePackageDir, "config.json"))).value;
  requireArtifact(config.version === 3 && Array.isArray(config.routes) && config.routes.length > 0, "Missing native Vercel package routing");
  // Bootstrap checks the package payload before the final pass verifies its CSP rules.
  const verifier = await readDocument("public/ledger/verifier.html");
  const { files } = await packageHtmlInventory(nativePackageDir, expected, prerender.value, verifier, true);
  for (const [route, file] of files) {
    const { document } = await readDocument(file);
    requireArtifact(document.buildId === expectedBuildId && document.inlineHashes.length > 0, `${route} native HTML build identity or inline scripts are missing`);
  }
  return files;
}

export async function verifyDeploymentArtifacts(expectedBuildId, packageDir) {
  const buildId = await artifact(".next/BUILD_ID");
  requireArtifact(buildId.text.trim() === expectedBuildId, "Next BUILD_ID does not match the expected build identity");
  const { prerender, expected, publicRoutes } = await prerenderInventory();
  const next = await manifest(".next/routes-manifest.json");
  const routing = nextPolicies(next.value, publicRoutes);
  const generated = await manifest(".csp/csp-script-hashes.json");
  sameRoutes(new Set(Object.keys(generated.value)), expected, "Generated CSP manifest");
  const verifier = await readDocument("public/ledger/verifier.html");
  const argsFor = { expected, hashes: generated.value, routing, verifier, expectedBuildId };
  const nextFiles = await nextHtmlInventory(expected, Boolean(packageDir));
  const result = { buildIdSha256: buildId.digest, routeCount: expected.size, prerenderSha256: prerender.digest,
    generatedManifestSha256: generated.digest, nextRoutesSha256: next.digest };
  if (nextFiles.size) {
    await verifyNextAliases(nextFiles);
    result.next = await verifyDocuments({ ...argsFor, files: nextFiles });
  }
  if (packageDir) {
    const config = await manifest(path.join(packageDir, "config.json"));
    const packageRouting = packagePolicies(config.value, publicRoutes);
    requireArtifact(routing.fallback === packageRouting.fallback && publicRoutes.every((route) =>
      routing.policies.get(route) === packageRouting.policies.get(route)), "Next and Vercel CSP route rules differ");
    const { files, functionsMetadata, packagedVerifier } = await packageHtmlInventory(packageDir, expected, prerender.value, verifier);
    result.package = { configSha256: config.digest, deploymentBinding: "requires-independent-verification", functionsMetadata,
      ...await verifyDocuments({ ...argsFor, files, routing: packageRouting, verifier: packagedVerifier }) };
  }
  return result;
}
