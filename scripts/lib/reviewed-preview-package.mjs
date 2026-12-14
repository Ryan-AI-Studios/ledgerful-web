import { lstat, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inspectDocument } from "./deployment-document.mjs";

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
const indexingBodies = new Set([
  "functions/robots.txt.prerender-fallback.body", "functions/sitemap.xml.prerender-fallback.body",
  "static/robots.txt", "static/sitemap.xml",
]);
const concreteLedgerRoute = /^\/ledger\/[a-f0-9-]{36}$/;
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
const maxParserInputBytes = 128 * 1024 * 1024;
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
}

async function verifyPrerenderConfig(configPath, route, filename, operationType) {
  const config = await readJsonArtifact(configPath);
  requireEvidence(isObject(config) && Object.keys(config).every((key) => prerenderKeys.has(key)),
    `${route}: unsupported Vercel prerender fields`);
  const basename = path.basename(filename);
  const classic = isObject(config.fallback);
  const fallbackMatches = classic
    ? config.type === "Prerender" && config.isDynamicRoute === false && config.passQuery === undefined &&
      config.fallback.type === "FileFsRef" && config.fallback.fsPath === basename &&
      Number.isSafeInteger(config.fallback.mode) &&
      Object.keys(config.fallback).every((key) => ["type", "fsPath", "mode"].includes(key))
    : config.fallback === basename && config.passQuery === true &&
      config.isDynamicRoute === undefined && config.type === undefined;
  requireEvidence(fallbackMatches && operationType === (classic ? "ISR" : "PAGE"),
    `${route}: Vercel runtime operation or prerender fallback differs from the expected layout`);

  const { allowHeader, experimentalBypassFor: conditions } = config;
  requireEvidence(Array.isArray(allowHeader) && allowHeader.length === allowedPrerenderRequestHeaders.size &&
    new Set(allowHeader).size === allowHeader.length &&
    allowHeader.every((header) => allowedPrerenderRequestHeaders.has(header)) &&
    typeof config.bypassToken === "string" && /^[a-f0-9]{32}$/.test(config.bypassToken) &&
    Number.isSafeInteger(config.group) && config.group > 0 &&
    Array.isArray(conditions) && conditions.length === 2 &&
    conditions[0]?.type === "header" && conditions[0].key === "next-action" &&
    Object.keys(conditions[0]).length === 2 &&
    conditions[1]?.type === "header" && conditions[1].key === "content-type" &&
    conditions[1].value === "multipart/form-data;.*" && Object.keys(conditions[1]).length === 3 &&
    config.expiration === false && Array.isArray(config.allowQuery) && config.allowQuery.length === 0,
  `${route}: unsupported Vercel prerender request metadata`);

  const status = config.initialStatus ?? 200;
  const expectedStatuses = route === "/_not-found" ? [404] : route === "/_global-error" ? [500]
    : route === "/docs/soc2-mapping" ? [200, 404] : [200];
  requireEvidence(config.initialStatus !== null && expectedStatuses.includes(status) &&
    (config.htmlSize === undefined || config.htmlSize === await boundedFileSize(filename)) &&
    isObject(config.initialHeaders) && Object.entries(config.initialHeaders).every(([name, value]) =>
      prerenderHeaders.has(name) && typeof value === "string") &&
    (config.initialHeaders["content-type"] === undefined ||
      config.initialHeaders["content-type"] === "text/html; charset=utf-8"),
  `${route}: unsupported Vercel prerender status, size or response headers`);

  // Unlike the build-workspace validator this cannot compare to Next's
  // prerender manifest. Check only the known concrete route family and layout.
  const source = concreteLedgerRoute.test(route) ? "/ledger/[txId]" : route;
  requireEvidence(config.sourcePath === source || (classic && config.sourcePath === undefined),
    `${route}: Vercel prerender source differs from the frozen route layout`);
}

async function verifyOutputFunctions(directory) {
  const pages = new Map();
  const functions = new Map();
  await visit(directory, async (entry, relative, filename) => {
    if (entry.isDirectory() && entry.name.endsWith(".func")) {
      functions.set(relative, filename);
    }
    if (entry.name === ".vc-config.json") {
      const owner = path.posix.dirname(relative);
      requireEvidence(entry.isFile() && functions.has(owner), `Unexpected runtime metadata: ${relative}`);
    }
    if (entry.isFile() && relative.endsWith(fallbackSuffix) &&
        !relative.split("/").some((part) => part.endsWith(".func") || part.endsWith(".segments"))) {
      const stem = relative.slice(0, -fallbackSuffix.length);
      const route = stem === "index" ? "/" : `/${stem}`;
      requireEvidence(!/[\\%?#\[\]\s]/u.test(route), `Unsupported prerender route: ${relative}`);
      pages.set(route, { filename, stem });
    }
  });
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
    runtimes.set(relative, config.operationType);
  }
  for (const [route, { stem, filename }] of pages) {
    await verifyPrerenderConfig(path.join(directory, `${stem}.prerender-config.json`),
      route, filename, runtimes.get(`${stem}.func`));
  }
  return pages;
}

async function verifyBuildIdentity(output, pages, expectedSha) {
  requireEvidence(requiredPages.every((route) => pages.has(route)) &&
    [...pages.keys()].some((route) => concreteLedgerRoute.test(route)),
  "Frozen Preview is missing required concrete prerender pages");
  const documents = new Map();
  for (const [route, { filename }] of pages) {
    const raw = await readArtifact(filename);
    requireEvidence(inspectDocument(decoder.decode(raw)).buildId === expectedSha,
      `${route}: prerendered Next buildId differs from the reviewed source SHA`);
    if (route === "/_not-found" || route === "/_global-error") documents.set(route, raw);
  }
  for (const [status, route] of [[404, "/_not-found"], [500, "/_global-error"]]) {
    const raw = await readArtifact(path.join(output, "static", `${status}.html`));
    requireEvidence(inspectDocument(decoder.decode(raw)).buildId === expectedSha,
      `static/${status}.html: Next buildId differs from the reviewed source SHA`);
    requireEvidence(!documents.has(route) || raw.equals(documents.get(route)),
      `static/${status}.html differs from the prerendered fallback`);
  }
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

export async function verifyPreviewPackage(root, expectedSha) {
  requireEvidence(typeof root === "string" && /^[0-9a-f]{40}$/.test(expectedSha ?? ""),
    "Expected a frozen package directory and full reviewed source SHA");
  const vercel = path.join(root, ".vercel");
  const output = path.join(vercel, "output");
  for (const directory of [root, vercel, output, path.join(output, "static"),
    path.join(output, "static", "_next")]) {
    requireEvidence((await lstat(directory)).isDirectory(), `Expected a real directory at ${directory}`);
  }
  await verifyParserInputBudget(root, output);
  await verifyMapped(path.join(root, "_mapped"));
  const pages = await verifyOutputFunctions(path.join(output, "functions"));
  await verifyBuildIdentity(output, pages, expectedSha);
  await verifyClientBundles(path.join(output, "static", "_next", "static"));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await verifyPreviewPackage(process.argv[2], process.argv[3]).catch((error) => {
    console.error(`Frozen Preview parity check failed: ${error.message}`);
    process.exitCode = 1;
  });
}
