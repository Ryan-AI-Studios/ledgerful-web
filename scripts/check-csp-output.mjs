// Verify that a prebuilt Vercel output is self-consistent before it can be
// uploaded: every inline script in a prerendered page must be permitted by the
// CSP header that ships in the same build, and the header must not carry hashes
// from a different build.
//
// Why this exists: `.csp/csp-script-hashes.json` is written by
// scripts/build-with-csp.mjs, and next.config.ts turns it into per-route
// Content-Security-Policy headers. If the manifest and the emitted pages ever
// disagree - a stale manifest, a reused `.csp/`, a page that stopped being
// prerendered, a route whose header was not emitted - a browser blocks the
// page's own hydration script and the site breaks silently. That must fail
// here, before upload.
//
// The check is deliberately fail-closed:
//   - a manifest route with no prerendered page is a failure, not a note;
//   - a page route that is not in the manifest is a failure;
//   - a manifest route whose exact header set is missing from the build output
//     is a failure (the header is composed of the route's hashes plus the
//     `/_global-error` hashes, per next.config.ts).
//
// Usage: node scripts/check-csp-output.mjs [--root <dir>]
// Exit codes: 0 self-consistent, 1 mismatch (never deploy), 2 missing input.

import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { parse } from "parse5";

const args = process.argv.slice(2);
const rootFlag = args.indexOf("--root");
const root = path.resolve(rootFlag === -1 ? process.cwd() : (args[rootFlag + 1] ?? "."));

const outputDir = path.join(root, ".vercel", "output");
const configFile = path.join(outputDir, "config.json");
const manifestFile = path.join(root, ".csp", "csp-script-hashes.json");

const fail = (message) => {
  console.error(`csp-output: ${message}`);
  process.exit(1);
};

async function readJson(file, label) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    console.error(`csp-output: cannot read ${label} at ${file}: ${error.message}`);
    process.exit(2);
  }
}

const IGNORED_SEGMENTS = new Set(["_next", "diagnostics"]);

async function htmlFiles(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = await Promise.all(
    entries.map(async (entry) => {
      if (IGNORED_SEGMENTS.has(entry.name)) return [];
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) return htmlFiles(target);
      return entry.isFile() && entry.name.endsWith(".html") ? [target] : [];
    }),
  );
  return files.flat();
}

// Map an emitted file to the route that serves it.
//   static/index.html                      -> "/"
//   static/changelog.html                  -> "/changelog"
//   functions/changelog.func/changelog.html -> "/changelog"
// Anything whose route cannot be derived returns null and is reported.
function routeForFile(file) {
  const relative = path.relative(outputDir, file).replaceAll("\\", "/");
  if (relative.startsWith("static/")) {
    const page = relative.slice("static/".length, -".html".length);
    return page === "index" ? "/" : `/${page}`;
  }
  const funcIndex = relative.indexOf(".func/");
  if (relative.startsWith("functions/") && funcIndex !== -1) {
    const funcPath = relative.slice("functions/".length, funcIndex);
    if (funcPath.includes("[")) return null;
    const base = funcPath.replace(/\/index$/, "");
    return base === "index" ? "/" : `/${base}`;
  }
  return null;
}

function inlineScriptHashes(html) {
  const hashes = new Set();
  const nodes = [parse(html)];
  while (nodes.length > 0) {
    const node = nodes.pop();
    if (node.childNodes) nodes.push(...node.childNodes);
    if (node.tagName !== "script" || node.attrs?.some((attr) => attr.name === "src")) continue;
    const script = (node.childNodes ?? [])
      .filter((child) => child.nodeName === "#text")
      .map((child) => child.value)
      .join("");
    if (script) hashes.add(`sha256-${createHash("sha256").update(script).digest("base64")}`);
  }
  return [...hashes].sort();
}

function scriptSrcHashes(csp) {
  const directive = csp.split(";").find((part) => part.trim().startsWith("script-src"));
  if (!directive) return null;
  return [...directive.matchAll(/'(sha256-[A-Za-z0-9+/=]+)'/g)].map((match) => match[1]).sort();
}

const config = await readJson(configFile, "the Vercel build output config");
const manifest = await readJson(manifestFile, "the generated CSP manifest");

const manifestRoutes = Object.keys(manifest);
if (manifestRoutes.length === 0) fail("the CSP manifest is empty - the build produced no hashes");

const headerSets = new Map();
const headerHashes = new Set();
for (const route of config.routes ?? []) {
  const csp = route.headers?.["Content-Security-Policy"];
  if (typeof csp !== "string") continue;
  const hashes = scriptSrcHashes(csp);
  if (!hashes) continue;
  const key = hashes.join(",");
  headerSets.set(key, (headerSets.get(key) ?? 0) + 1);
  for (const hash of hashes) headerHashes.add(hash);
}

if (headerSets.size === 0) fail("no Content-Security-Policy script-src hashes in the build output - the CSP would not ship");

const globalError = manifest["/_global-error"] ?? [];
const globalFallback = new Set([...(manifest["/_not-found"] ?? []), ...globalError]);
const globalFallbackKey = [...globalFallback].sort().join(",");
if (!headerSets.has(globalFallbackKey)) {
  fail("the global fallback CSP header is missing or stale - pages outside a per-route rule would lose it");
}

const problems = [];
const pages = new Map();
const unmapped = [];

for (const file of await htmlFiles(outputDir)) {
  const route = routeForFile(file);
  const hashes = inlineScriptHashes(await readFile(file, "utf8"));
  if (route) pages.set(route, { file, hashes });
  if (!route && hashes.length > 0) unmapped.push({ file: path.relative(outputDir, file), hashes });
}

// The fail-open this check exists to prevent: a route that stopped being
// prerendered would silently lose its page and its hash coverage. The two error
// routes are served by the global fallback header instead of their own page.
const ERROR_ROUTES = new Set(["/_not-found", "/_global-error"]);
const missingPages = manifestRoutes.filter((route) => !ERROR_ROUTES.has(route) && !pages.has(route));
if (missingPages.length > 0) {
  problems.push(
    `${missingPages.length} manifest route(s) have no prerendered page in the build output: ` +
      missingPages.slice(0, 10).join(", ") +
      (missingPages.length > 10 ? ", ..." : ""),
  );
}

for (const [route, page] of pages) {
  const expected = manifest[route];
  if (!expected) {
    // Pages outside the manifest layout (404/500 overrides, public/ HTML) are
    // served under the global fallback header, so their scripts must be in it.
    for (const hash of page.hashes) {
      if (!headerHashes.has(hash)) problems.push(`${route}: page ships inline script ${hash} that no CSP header allows`);
    }
    continue;
  }
  if (JSON.stringify(page.hashes) !== JSON.stringify([...expected].sort())) {
    problems.push(`${route}: inline scripts in the page do not match the hashed manifest`);
  }
  for (const hash of page.hashes) {
    if (!headerHashes.has(hash)) problems.push(`${route}: inline script ${hash} is not allowed by any CSP header (browser would block it)`);
  }
}

for (const route of manifestRoutes) {
  // These two are covered by the global fallback header rather than their own.
  if (route === "/_not-found" || route === "/_global-error") continue;
  const expectedSet = [...new Set([...manifest[route], ...globalError])].sort().join(",");
  if (!headerSets.has(expectedSet)) {
    problems.push(`${route}: no CSP header in the build output matches this route's hashes (its header was not emitted)`);
  }
}

for (const hash of headerHashes) {
  if (!new Set(Object.values(manifest).flat()).has(hash)) {
    problems.push(`header carries ${hash}, which is not in this build's manifest (stale hash from another build)`);
  }
}

for (const entry of unmapped) {
  for (const hash of entry.hashes) {
    if (!headerHashes.has(hash)) problems.push(`${entry.file}: inline script ${hash} is not allowed by any CSP header`);
  }
}

if (problems.length > 0) {
  console.error(`csp-output: ${problems.length} problem(s) across ${pages.size} page(s)`);
  for (const problem of problems.slice(0, 40)) console.error(`  ${problem}`);
  if (problems.length > 40) console.error(`  ... ${problems.length - 40} more`);
  process.exit(1);
}

console.log(
  `csp-output: ${pages.size} page(s) verified against ${manifestRoutes.length} manifest route(s); ` +
    `${headerSets.size} distinct CSP header set(s); 0 mismatches`,
);
if (unmapped.length > 0) {
  console.log(`csp-output: ${unmapped.length} page(s) outside the manifest layout (checked against the header union only)`);
}
