import { lstat, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inspectDocument } from "./deployment-document.mjs";
import { verifyReviewedPreviewConfig } from "./reviewed-preview-config.mjs";
import { verifyReviewedPreviewLayout } from "./reviewed-preview-layout.mjs";
import { verifyReviewedPreviewDocuments } from "./reviewed-preview-document-csp.mjs";
import { parseReviewedPreviewRoutes } from "./reviewed-preview-route-registry.mjs";
import { verifyReviewedPreviewStatic } from "./reviewed-preview-static.mjs";

const requiredPages = ["/", "/architecture", "/ledger", "/docs/soc2-mapping", "/_global-error"];
const fallbackSuffix = ".prerender-fallback.html";
// The deployment artifact validator uses this same runtime field contract.
// Its full package mode also needs the build workspace's .next manifests.
const runtimeKeys = new Set([
  "architecture", "environment", "experimentalAllowBundling", "fileHashes", "filePathMap", "framework",
  "handler", "launcherType", "operationType", "runtime", "shouldAddHelpers", "shouldAddSourcemapSupport",
  "shouldDisableAutomaticFetchInstrumentation", "supportsMultiPayloads", "supportsResponseStreaming",
]);
const operationTypes = new Set(["API", "ISR", "PAGE", "Page"]);
const prerenderKeys = new Set([
  "allowHeader", "allowQuery", "bypassToken", "expiration", "experimentalBypassFor", "fallback", "group",
  "htmlSize", "initialHeaders", "initialStatus", "isDynamicRoute", "passQuery", "sourcePath", "type",
]);
const prerenderHeaders = new Set([
  "content-type", "vary", "x-next-cache-tags", "x-nextjs-prerender", "x-nextjs-stale-time",
]);
const allowedPrerenderRequestHeaders = new Set([
  "host", "x-matched-path", "x-prerender-revalidate", "x-prerender-revalidate-if-generated",
  "x-next-revalidated-tags", "x-next-revalidate-tag-token",
]);
const flightVary = "rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch";
const revalidateBody = "public, max-age=0, must-revalidate";
const bodyRoutes = new Map([
  ["robots.txt", ["text/plain", revalidateBody]],
  ["sitemap.xml", ["application/xml", revalidateBody]],
  ["changelog/feed.xml", ["application/atom+xml; charset=utf-8", "public, max-age=3600"]],
  ["apple-icon", ["image/png", "public, max-age=86400"]],
  ["icon.svg", ["image/svg+xml", revalidateBody]],
]);
const indexingBodies = new Set([
  "functions/robots.txt.prerender-fallback.body", "functions/sitemap.xml.prerender-fallback.body",
  "static/robots.txt", "static/sitemap.xml",
]);
const concreteLedgerRoute = /^\/ledger\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const prerenderConfigSuffix = ".prerender-config.json";
const runtimeMetadata = ".vc-config.json";
const mappedPrefixes = new Set(["node_modules", ".next", "public", "src"]);
const credentialNames = new Set([".npmrc", ".netrc", ".git-credentials", "id_rsa", "id_ed25519"]);
const credentialSuffix = /\.(?:pem|key|p12|pfx|keystore)$/i;
const bundleTypes = /\.(?:js|mjs|html)$/;
const bundleKey = /KIT_API_KEY\s*[:=]|X-Kit-Api-Key\s*[:=]\s*["'][A-Za-z0-9_-]{10,}["']/i;
const bundleEndpoint = /api\.kit\.com\/v4\/subscribers/gi;
const publicEndpointContext = ["kit (waitlist)", "kit (formerly convertkit)", "waitlist email provider"];
const trustedPlaceholder = new URL("../../.env.example", import.meta.url);
const decoder = new TextDecoder("utf-8", { fatal: true });
const maxInspectedBytes = 32 * 1024 * 1024;
// Each of the about 3,100 functions lists the traced files of all pages, so a
// new page adds about 1 MiB to this sum. With the demo page it was 127.7 MiB.
export const maxParserInputBytes = 256 * 1024 * 1024;
const maxMappedFileBytes = 1024 ** 3;
const maxMappedBytes = 4 * maxMappedFileBytes;

function requireEvidence(condition, message) {
  if (!condition) throw new Error(message);
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function boundedFileSize(filename, maxBytes = maxInspectedBytes) {
  const info = await lstat(filename);
  requireEvidence(info.isFile() && info.size <= maxBytes, `Expected a bounded regular file at ${filename}`);
  return info.size;
}

async function readArtifact(filename, maxBytes = maxInspectedBytes) {
  await boundedFileSize(filename, maxBytes);
  return readFile(filename);
}

async function readJsonArtifact(filename) {
  const raw = await readArtifact(filename);
  try {
    return JSON.parse(decoder.decode(raw));
  } catch {
    throw new Error(`Invalid JSON in frozen artifact metadata: ${filename}`);
  }
}

// Extraction already rejects links. Check real entries here too because these
// readers also run against standalone frozen fixtures.
async function visit(directory, onEntry, relative = "") {
  requireEvidence((await lstat(directory)).isDirectory(), `Expected a real directory at ${directory}`);
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const name = relative ? `${relative}/${entry.name}` : entry.name;
    const filename = path.join(directory, entry.name);
    requireEvidence(entry.isDirectory() || entry.isFile(), `Unsupported frozen entry: ${name}`);
    await onEntry(entry, name, filename);
    if (entry.isDirectory()) await visit(filename, onEntry, name);
  }
}

// The seal runs this before the file map, CSP and indexing readers. Their
// parsed data is capped separately from streamed mapped content and opaque
// assets, which remain subject to the archive's larger file and total limits.
async function verifyParserInputBudget(root, output) {
  const csp = path.join(root, ".csp");
  requireEvidence((await lstat(csp)).isDirectory(), "Expected a real CSP manifest directory");
  let total = await boundedFileSize(path.join(csp, "csp-script-hashes.json"));
  await visit(output, async (entry, relative, filename) => {
    const metadata = relative === "config.json" || entry.name === ".vc-config.json" ||
      entry.name.endsWith(".prerender-config.json");
    const html = /\.html$/i.test(entry.name) && entry.isFile();
    if (!metadata && !html && !indexingBodies.has(relative)) return;
    total += await boundedFileSize(filename);
    requireEvidence(total <= maxParserInputBytes, "Frozen Preview exceeds the combined parser input byte limit");
  });
  const config = await readJsonArtifact(path.join(output, "config.json"));
  requireEvidence(isObject(config) && config.version === 3, "Expected Vercel output config version 3");
  return { config, cspManifest: await readJsonArtifact(path.join(csp, "csp-script-hashes.json")), total };
}

async function verifyPrerenderConfig(configPath, route, filename, operationType, role, contentType, cacheControl) {
  const config = await readJsonArtifact(configPath);
  requireEvidence(isObject(config) && Object.keys(config).every((key) => prerenderKeys.has(key)),
    `${route}: unsupported Vercel prerender fields`);
  const basename = path.basename(filename);
  const classic = isObject(config.fallback);
  const fallbackMatches = classic
    ? config.type === "Prerender" && config.isDynamicRoute === false && config.passQuery === undefined &&
      config.fallback.type === "FileFsRef" && config.fallback.fsPath === basename &&
      config.fallback.mode === 0o100644 &&
      Object.keys(config.fallback).every((key) => ["type", "fsPath", "mode", ...(role === "body" ? ["contentType"] : [])].includes(key)) &&
      (role !== "body" || config.fallback.contentType === contentType)
    : config.fallback === basename && config.passQuery === true &&
      config.isDynamicRoute === undefined && config.type === undefined;
  requireEvidence(fallbackMatches && (role === "html" || classic) &&
    operationType === (role === "body" ? "API" : classic ? "ISR" : "PAGE"),
    `${route}: Vercel runtime operation or prerender fallback differs from the expected layout`);

  const { allowHeader, experimentalBypassFor: conditions } = config;
  requireEvidence(Array.isArray(allowHeader) && allowHeader.length === allowedPrerenderRequestHeaders.size &&
    new Set(allowHeader).size === allowHeader.length &&
    allowHeader.every((header) => allowedPrerenderRequestHeaders.has(header)) &&
    typeof config.bypassToken === "string" && /^[a-f0-9]{32}$/.test(config.bypassToken) &&
    Number.isSafeInteger(config.group) && config.group > 0 &&
    (role === "segment" ? conditions === undefined : Array.isArray(conditions) && conditions.length === 2 &&
    conditions[0]?.type === "header" && conditions[0].key === "next-action" &&
    Object.keys(conditions[0]).length === 2 &&
    conditions[1]?.type === "header" && conditions[1].key === "content-type" &&
    conditions[1].value === "multipart/form-data;.*" && Object.keys(conditions[1]).length === 3) &&
    config.expiration === false && Array.isArray(config.allowQuery) && config.allowQuery.length === 0,
  `${route}: unsupported Vercel prerender request metadata`);

  const status = config.initialStatus ?? 200;
  const expectedStatuses = role !== "html" ? [200] : route === "/_not-found" ? [404] : route === "/_global-error" ? [500]
    : route === "/docs/soc2-mapping" ? [200, 404] : [200];
  const headers = config.initialHeaders;
  requireEvidence(config.initialStatus !== null && expectedStatuses.includes(status) &&
    (config.htmlSize === undefined || config.htmlSize === await boundedFileSize(filename)) &&
    isObject(headers) && Object.entries(headers).every(([name, value]) =>
      (prerenderHeaders.has(name) || (role === "body" && name === "cache-control") ||
       (role === "segment" && name === "x-nextjs-postponed")) && typeof value === "string" &&
      !/[\u0000-\u001f\u007f-\u009f]/u.test(value)) &&
    (headers.vary === undefined || headers.vary === flightVary) &&
    (headers["x-nextjs-prerender"] === undefined || headers["x-nextjs-prerender"] === "1") &&
    (headers["x-nextjs-stale-time"] === undefined || /^\d{1,6}$/.test(headers["x-nextjs-stale-time"])) &&
    (role !== "segment" || headers["x-nextjs-postponed"] === "2") &&
    (role !== "body" || headers["cache-control"] === cacheControl) &&
    (role === "html" ? (headers["content-type"] === undefined || headers["content-type"] === "text/html; charset=utf-8") :
      headers["content-type"] === contentType),
  `${route}: unsupported Vercel prerender status, size or response headers`);

  // Unlike the build-workspace validator this cannot compare to Next's
  // prerender manifest. Check only the known concrete route family and layout.
  const source = concreteLedgerRoute.test(route) ? "/ledger/[txId]" : route;
  requireEvidence(role === "html" ? (config.sourcePath === source || (classic && config.sourcePath === undefined)) :
    config.sourcePath === undefined,
    `${route}: Vercel prerender source differs from the frozen route layout`);
}

function unpairedOperation(stem, configs, functions, excluded) {
  if (stem === "api/waitlist" ||
      (stem === "api/waitlist.rsc" && functions.has("api/waitlist.func"))) {
    return excluded.has("/api/waitlist") ? "API" : undefined;
  }
  if ((stem === "ledger/[txId]" && functions.has("ledger/[txId].rsc.func")) ||
      (stem === "ledger/[txId].rsc" && functions.has("ledger/[txId].func"))) {
    return excluded.has("/ledger/[txId]") ? "ISR" : undefined;
  }
  const body = stem.slice(0, -".rsc".length);
  return stem.endsWith(".rsc") && bodyRoutes.has(body) && configs.has(body + prerenderConfigSuffix) ? "API" : undefined;
}

export async function verifyOutputFunctions(directory, { indexableRoutes, excludedRoutes }) {
  const pages = new Map();
  const functions = new Map();
  const configs = new Set();
  const fallbacks = new Set();
  const foldedEntries = new Set();
  const namespaceDirectories = new Set();
  const occupiedNamespaces = new Set();
  const excluded = new Set(excludedRoutes);
  const declared = new Set([...indexableRoutes, ...excluded]);
  await visit(directory, async (entry, relative, filename) => {
    const parts = relative.split("/");
    const functionIndex = parts.findIndex((part) => part.toLowerCase().endsWith(".func"));
    const lowered = entry.name.toLowerCase();
    if (functionIndex >= 0 && functionIndex < parts.length - 1) {
      const owner = parts.slice(0, functionIndex + 1).join("/");
      requireEvidence(!lowered.endsWith(".func") && !lowered.includes(".prerender-"),
        `Unexpected nested function or prerender metadata: ${relative}`);
      if (lowered === runtimeMetadata) {
        requireEvidence(entry.isFile() && entry.name === runtimeMetadata &&
          path.posix.dirname(relative) === owner, `Unexpected runtime metadata: ${relative}`);
      }
      return;
    }

    const folded = relative.toLowerCase();
    requireEvidence(!foldedEntries.has(folded), `Case-colliding frozen function paths: ${relative}`);
    foldedEntries.add(folded);
    requireEvidence(parts.every((part) => !/[\u0000-\u0020\u007f-\u009f\\%?#]/u.test(part)),
      `Unsupported function path: ${relative}`);
    if (entry.isDirectory() && functionIndex < 0) {
      namespaceDirectories.add(relative);
      return;
    }

    for (let parent = path.posix.dirname(relative); parent !== "."; parent = path.posix.dirname(parent)) {
      occupiedNamespaces.add(parent);
    }
    if (entry.isDirectory() && entry.name.endsWith(".func")) {
      functions.set(relative, filename);
    } else if (entry.isFile() && relative.endsWith(prerenderConfigSuffix)) {
      configs.add(relative);
    } else if (entry.isFile() && relative.includes(".prerender-fallback.")) {
      fallbacks.add(relative);
      if (relative.endsWith(fallbackSuffix)) {
        const stem = relative.slice(0, -fallbackSuffix.length);
        const route = stem === "index" ? "/" : `/${stem}`;
        const reviewedHtml = declared.has(route) && !route.startsWith("/api/") && !bodyRoutes.has(stem) &&
          !route.includes("[");
        requireEvidence(reviewedHtml || (excluded.has("/ledger/[txId]") && concreteLedgerRoute.test(route)),
          `Unsupported prerender route: ${relative}`);
        pages.set(route, { filename, stem });
      }
    } else {
      throw new Error(`Unexpected frozen function namespace entry: ${relative}`);
    }
  });
  requireEvidence([...namespaceDirectories].every((directory) => occupiedNamespaces.has(directory)),
    "Empty or unsupported frozen function namespace");
  requireEvidence(functions.size > 0, "Frozen Preview has no Vercel functions");
  const runtimes = new Map();
  for (const [relative, filename] of functions) {
    const config = await readJsonArtifact(path.join(filename, ".vc-config.json"));
    requireEvidence(isObject(config) && Object.keys(config).every((key) => runtimeKeys.has(key)) &&
      config.runtime === "nodejs24.x" && config.launcherType === "Nodejs" &&
      config.handler === "___next_launcher.cjs" && operationTypes.has(config.operationType),
    `Unsupported Vercel function runtime metadata in ${relative}`);
    requireEvidence(config.environment === undefined ||
      (isObject(config.environment) && Object.keys(config.environment).length === 0),
    `Unexpected packaged function environment in ${relative}`);
    const stem = relative.slice(0, -".func".length);
    if (!configs.has(stem + prerenderConfigSuffix)) {
      requireEvidence(config.operationType === unpairedOperation(stem, configs, functions, excluded),
        `Unsupported unpaired Vercel function: ${relative}`);
    }
    runtimes.set(relative, config.operationType);
  }
  const pageStems = new Set(Array.from(pages.values(), (page) => page.stem));
  for (const config of configs) {
    const stem = config.slice(0, -prerenderConfigSuffix.length);
    const [parent, segment] = stem.split(".segments/");
    const role = segment ? "segment" : stem.endsWith(".rsc") ? "rsc" :
      bodyRoutes.has(stem) ? "body" : "html";
    if (role === "segment") {
      const pageSegment = parent === "index" ? "__PAGE__" : concreteLedgerRoute.test(`/${parent}`)
        ? "ledger/$d$txId/__PAGE__" : `${parent}/__PAGE__`;
      requireEvidence(pageStems.has(parent) && configs.has(`${parent}.rsc.prerender-config.json`) &&
        [`${pageSegment}.segment.rsc`, "_index.segment.rsc", "_tree.segment.rsc"].includes(segment) &&
        stem === `${parent}.segments/${segment}`, `Unsupported or unpaired prerender segment: ${stem}`);
    } else if (role === "rsc") {
      requireEvidence(pageStems.has(stem.slice(0, -".rsc".length)), `Unpaired prerender RSC: ${stem}`);
    }
    const ext = role === "html" ? "html" : role === "body" ? "body" : "rsc";
    const fallback = `${stem}.prerender-fallback.${ext}`;
    requireEvidence(fallbacks.delete(fallback), `missing required concrete prerender pages or mismatched prerender fallback: ${stem}`);
    const route = stem === "index" ? "/" : `/${stem}`;
    requireEvidence(role !== "body" || excluded.has(route), `Unregistered prerender body: ${stem}`);
    requireEvidence(role !== "html" || pages.get(route)?.stem === stem,
      `Prerendered HTML metadata is absent from the route roster: ${stem}`);
    const [contentType, cacheControl] = bodyRoutes.get(stem) ?? ["text/x-component"];
    await verifyPrerenderConfig(path.join(directory, config), route, path.join(directory, fallback),
      runtimes.get(`${stem}.func`), role, contentType, cacheControl);
  }
  requireEvidence(fallbacks.size === 0, "Unpaired or unsupported prerender fallback");
  for (const { stem } of pages.values()) {
    requireEvidence(configs.has(`${stem}.prerender-config.json`), `Missing prerender config: ${stem}`);
  }
  requireEvidence(indexableRoutes.every((route) => pages.has(route)), "Frozen Preview is missing required concrete prerender pages from the reviewed registry");
  return pages;
}

async function verifyBuildIdentity(output, pages, expectedSha) {
  requireEvidence(requiredPages.every((route) => pages.has(route)) &&
    [...pages.keys()].some((route) => concreteLedgerRoute.test(route)),
  "Frozen Preview is missing required concrete prerender pages");
  const documents = new Map();
  const errorAliases = new Map();
  for (const [route, { filename }] of pages) {
    const raw = await readArtifact(filename);
    const document = inspectDocument(decoder.decode(raw));
    requireEvidence(document.buildId === expectedSha,
      `${route}: prerendered Next buildId differs from the reviewed source SHA`);
    documents.set(route, document);
    if (route === "/_not-found" || route === "/_global-error") errorAliases.set(route, raw);
  }
  for (const [status, route] of [[404, "/_not-found"], [500, "/_global-error"]]) {
    const raw = await readArtifact(path.join(output, "static", `${status}.html`));
    const document = inspectDocument(decoder.decode(raw));
    requireEvidence(document.buildId === expectedSha,
      `static/${status}.html: Next buildId differs from the reviewed source SHA`);
    requireEvidence(!errorAliases.has(route) || raw.equals(errorAliases.get(route)),
      `static/${status}.html differs from the prerendered fallback`);
    documents.set(route, document);
  }
  return documents;
}

async function verifyMapped(directory) {
  let total = 0;
  await visit(directory, async (entry, relative, filename) => {
    if (entry.isFile()) total += await boundedFileSize(filename, maxMappedFileBytes);
    requireEvidence(total <= maxMappedBytes, "Frozen Preview mapped files exceed the staging byte limit");
    const name = entry.name.toLowerCase();
    if (relative === ".env.example" && entry.isFile()) {
      const expected = await readFile(trustedPlaceholder);
      requireEvidence((await readArtifact(filename, expected.length)).equals(expected),
        "_mapped/.env.example differs from the trusted placeholder");
      return;
    }
    requireEvidence(!name.startsWith(".env") && !credentialNames.has(name) && !credentialSuffix.test(name),
      `Refusing credential-shaped mapped path: ${relative}`);
    const parts = relative.split("/");
    requireEvidence((relative === "package.json" && entry.isFile()) ||
      (mappedPrefixes.has(parts[0]) && (parts.length > 1 || entry.isDirectory())),
    `Mapped path outside the staging allowlist: ${relative}`);
  });
}

async function verifyClientBundles(staticDir) {
  let checked = 0;
  await visit(staticDir, async (entry, relative, filename) => {
    if (!entry.isFile() || !/^(?:chunks|css)\//.test(relative) || !bundleTypes.test(entry.name)) return;
    const content = decoder.decode(await readArtifact(filename));
    requireEvidence(!bundleKey.test(content), `Client bundle contains a Kit credential marker: ${relative}`);
    for (const match of content.matchAll(bundleEndpoint)) {
      const context = content.slice(Math.max(0, match.index - 200), match.index + 200).toLowerCase();
      requireEvidence(publicEndpointContext.some((phrase) => context.includes(phrase)),
        `Client bundle contains an unexpected live Kit endpoint: ${relative}`);
    }
    checked++;
  });
  requireEvidence(checked > 0, "Frozen Preview is missing client bundle files");
}

export function requirePreviewReceiptIds(env) {
  const ids = {};
  for (const name of ["ARTIFACT_ID", "PREVIEW_PULL", "PREVIEW_REVIEW_STATUS_ID", "PRODUCER_JOB_ID"]) {
    const raw = env[name];
    requireEvidence(typeof raw === "string" && /^[1-9][0-9]*$/.test(raw) && Number.isSafeInteger(Number(raw)),
      `Invalid reviewed Preview receipt ID: ${name}`);
    ids[name] = Number(raw);
  }
  const ref = env.PREVIEW_SOURCE_REF;
  const branch = typeof ref === "string" && ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : "";
  requireEvidence(branch !== "HEAD" && /^[A-Za-z0-9_][A-Za-z0-9._/-]*$/.test(branch) &&
    !branch.endsWith("/") && !branch.endsWith(".") && !branch.includes("..") &&
    branch.split("/").every((part) => part && !part.startsWith(".") && !part.endsWith(".lock")),
  "Invalid reviewed Preview receipt source ref");
  return { ...ids, ref };
}

export async function verifyPreviewPackage(root, expectedSha, publicRoot, registryPath) {
  requireEvidence(typeof root === "string" && /^[0-9a-f]{40}$/.test(expectedSha ?? ""),
    "Expected a frozen package directory and full reviewed source SHA");
  requireEvidence(typeof registryPath === "string" && path.isAbsolute(registryPath),
    "Expected an independent reviewed route registry path");
  const approvedRoutes = parseReviewedPreviewRoutes(await readArtifact(registryPath, 128 * 1024));
  const output = await verifyReviewedPreviewLayout(root);
  const nextStatic = path.join(output, "static", "_next");
  requireEvidence((await lstat(nextStatic)).isDirectory(), `Expected a real directory at ${nextStatic}`);
  const { config, cspManifest, total } = await verifyParserInputBudget(root, output);
  await verifyMapped(path.join(root, "_mapped"));
  const pages = await verifyOutputFunctions(path.join(output, "functions"), approvedRoutes);
  const documents = await verifyBuildIdentity(output, pages, expectedSha);
  const routes = [...pages.keys()];
  const publicRoutes = routes.filter((route) => route !== "/_not-found" && route !== "/_global-error");
  const routing = verifyReviewedPreviewConfig(config, { expectedSha, publicRoutes, cspManifest });
  const verifier = await verifyReviewedPreviewStatic(path.join(output, "static"), publicRoot, routes, expectedSha);
  verifyReviewedPreviewDocuments(documents, verifier, routing, cspManifest);
  await verifyClientBundles(path.join(output, "static", "_next", "static"));
  return { parserInputBytes: total };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await verifyPreviewPackage(process.argv[2], process.argv[3], process.argv[4], process.argv[5]).then(({ parserInputBytes }) => {
    const mib = (bytes) => (bytes / 1024 ** 2).toFixed(1);
    console.log(`Frozen Preview parser input: ${mib(parserInputBytes)} of ${mib(maxParserInputBytes)} MiB`);
  }).catch((error) => {
    console.error(`Frozen Preview parity check failed: ${error.message}`);
    process.exitCode = 1;
  });
}
