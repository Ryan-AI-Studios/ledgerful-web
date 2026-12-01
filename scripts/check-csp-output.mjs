// Verify that a prebuilt Vercel output is self-consistent before it can be
// uploaded: every inline script in a prerendered page must be permitted by the
// CSP header that Vercel will actually serve for that path, and no header may
// carry hashes from a different build.
//
// Why this exists: `.csp/csp-script-hashes.json` is written by
// scripts/build-with-csp.mjs, and next.config.ts turns it into per-route
// Content-Security-Policy headers. If the manifest and the emitted pages ever
// disagree - a stale manifest, a reused `.csp/`, a page that stopped being
// prerendered, a header attached to the wrong route, a fallback that overrides
// the per-route rules - a browser blocks the page's own hydration script and the
// site breaks silently. That must fail here, before upload.
//
// Headers are resolved through scripts/lib/csp-routing.mjs, which replays the
// build output's route table in order, so a page is compared against the header
// actually served for its path rather than against a union of every header.
//
// Fail-closed rules:
//   - zero prerendered pages is a failure;
//   - a manifest route with no page is a failure (except the two error routes,
//     which are served by the global fallback header);
//   - two files mapping to one route is a failure (ambiguous);
//   - a page whose scripts are not permitted by its served CSP is a failure,
//     whether or not the route has a manifest entry;
//   - a script-src with no hashes, or weakened by 'unsafe-inline', 'unsafe-eval'
//     or '*', is a failure.
//
// Usage: node scripts/check-csp-output.mjs [--root <dir>]
// Exit codes: 0 self-consistent, 1 mismatch (never deploy), 2 missing input.

import { createHash } from "node:crypto";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { parse } from "parse5";
import { compileRoutes, scriptSrc, servedCsp } from "./lib/csp-routing.mjs";

const args = process.argv.slice(2);
const rootFlag = args.indexOf("--root");
if (rootFlag !== -1 && !args[rootFlag + 1]) {
  console.error("csp-output: --root requires a directory");
  process.exit(2);
}
const root = path.resolve(rootFlag === -1 ? process.cwd() : args[rootFlag + 1]);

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

const IGNORED_SEGMENTS = new Set(["_next", ".next", "diagnostics", "node_modules"]);

async function htmlFiles(directory, seen = new Set()) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }

  const files = [];
  for (const entry of entries) {
    if (IGNORED_SEGMENTS.has(entry.name)) continue;
    const target = path.join(directory, entry.name);

    let isDirectory = entry.isDirectory();
    let isFile = entry.isFile();
    if (entry.isSymbolicLink()) {
      // Build Output v3 symlinks shared function directories; follow once.
      const resolved = await realpath(target).catch(() => null);
      if (!resolved || seen.has(resolved)) continue;
      const stats = await stat(target).catch(() => null);
      if (!stats) continue;
      isDirectory = stats.isDirectory();
      isFile = stats.isFile();
      if (isDirectory) seen.add(resolved);
    }

    if (isDirectory) files.push(...(await htmlFiles(target, seen)));
    else if (isFile && entry.name.endsWith(".html")) files.push(target);
  }
  return files;
}

// Map an emitted file to the request path that serves it, or null when the
// layout is not recognised.
//   static/index.html                            -> "/"
//   static/docs/index.html                       -> "/docs"
//   static/changelog.html                        -> "/changelog"
//   functions/changelog.func/changelog.html      -> "/changelog"
//   functions/blog.func/index.html               -> "/blog"
//   functions/changelog.prerender-fallback.html  -> "/changelog"
function routeForFile(file) {
  const relative = path.relative(outputDir, file).replaceAll("\\", "/");

  const asRoute = (page) => {
    const trimmed = page.replace(/\/index$/, "");
    if (trimmed === "" || trimmed === "index") return "/";
    return `/${trimmed}`;
  };

  if (relative.startsWith("static/")) {
    return asRoute(relative.slice("static/".length, -".html".length));
  }

  if (relative.startsWith("functions/")) {
    const rest = relative.slice("functions/".length);
    if (rest.endsWith(".prerender-fallback.html")) {
      const page = rest.slice(0, -".prerender-fallback.html".length);
      return page.includes("[") ? null : asRoute(page);
    }
    const funcIndex = rest.indexOf(".func/");
    if (funcIndex !== -1) {
      const funcPath = rest.slice(0, funcIndex);
      if (funcPath.includes("[")) return null;
      return asRoute(funcPath);
    }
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

const config = await readJson(configFile, "the Vercel build output config");
const manifest = await readJson(manifestFile, "the generated CSP manifest");

const manifestRoutes = Object.keys(manifest);
if (manifestRoutes.length === 0) fail("the CSP manifest is empty - the build produced no hashes");

const table = compileRoutes(config);
const cspCache = new Map();
function allowedHashes(pathname) {
  if (cspCache.has(pathname)) return cspCache.get(pathname);
  const csp = servedCsp(table, pathname);
  const parsed = typeof csp === "string" ? scriptSrc(csp) : null;
  cspCache.set(pathname, parsed);
  return parsed;
}

const problems = [];

// A path that no rule names must still receive a policy, or every page outside
// a per-route rule would be served without one.
const fallback = servedCsp(table, "/__csp-fallback-probe__");
const fallbackParsed = typeof fallback === "string" ? scriptSrc(fallback) : null;
if (!fallbackParsed) fail("no CSP applies to an unknown path - pages outside a per-route rule would be served without one");
if (fallbackParsed.hashes.length === 0) fail("the fallback CSP carries no script hashes");
if (fallbackParsed.weakened) fail("the fallback CSP weakens script-src with 'unsafe-inline', 'unsafe-eval' or '*'");

const pages = new Map();
const collisions = [];
const unmapped = [];

for (const file of await htmlFiles(outputDir)) {
  const route = routeForFile(file);
  const hashes = inlineScriptHashes(await readFile(file, "utf8"));
  if (route === null) {
    if (hashes.length > 0) unmapped.push({ file: path.relative(outputDir, file), hashes });
    continue;
  }
  if (pages.has(route)) {
    collisions.push(`${route}: ${path.relative(outputDir, pages.get(route).file)} and ${path.relative(outputDir, file)}`);
    continue;
  }
  pages.set(route, { file, hashes });
}

if (pages.size === 0) fail("no prerendered pages found in the build output - nothing to verify");
for (const collision of collisions) problems.push(`two emitted files map to one route (${collision})`);

const ERROR_ROUTES = new Set(["/_not-found", "/_global-error"]);
const missingPages = manifestRoutes.filter((route) => !ERROR_ROUTES.has(route) && !pages.has(route));
if (missingPages.length > 0) {
  problems.push(
    `${missingPages.length} manifest route(s) have no prerendered page: ` +
      missingPages.slice(0, 10).join(", ") +
      (missingPages.length > 10 ? ", ..." : ""),
  );
}

for (const [route, page] of pages) {
  const served = allowedHashes(route);
  if (!served) {
    problems.push(`${route}: no Content-Security-Policy script-src applies to this path`);
    continue;
  }
  if (served.weakened) problems.push(`${route}: the served CSP weakens script-src with 'unsafe-inline', 'unsafe-eval' or '*'`);
  if (served.hashes.length === 0) problems.push(`${route}: the served CSP has no script hashes`);

  for (const hash of page.hashes) {
    if (!served.hashes.includes(hash)) {
      problems.push(`${route}: inline script ${hash} is not permitted by the CSP served for this path (browser would block it)`);
    }
  }

  const expected = manifest[route];
  if (expected) {
    const missing = expected.filter((hash) => !page.hashes.includes(hash));
    const extra = page.hashes.filter((hash) => !expected.includes(hash));
    if (missing.length > 0 || extra.length > 0) problems.push(`${route}: inline scripts in the page do not match the hashed manifest`);
  }
}

for (const entry of unmapped) {
  for (const hash of entry.hashes) {
    if (!fallbackParsed.hashes.includes(hash)) {
      problems.push(`${entry.file}: inline script ${hash} is not permitted by the fallback CSP (browser would block it)`);
    }
  }
}

const servedHashUnion = new Set();
for (const route of manifestRoutes) {
  const served = allowedHashes(route);
  if (!served) {
    problems.push(`${route}: no CSP is served for this manifest route`);
    continue;
  }
  for (const hash of served.hashes) servedHashUnion.add(hash);
  const missing = manifest[route].filter((hash) => !served.hashes.includes(hash));
  if (missing.length > 0) problems.push(`${route}: manifest hash ${missing[0]} is not permitted by the CSP served for this path`);
}

const manifestHashes = new Set(Object.values(manifest).flat());
for (const hash of servedHashUnion) {
  if (!manifestHashes.has(hash)) problems.push(`a served header carries ${hash}, which is not in this build's manifest (stale hash from another build)`);
}

if (problems.length > 0) {
  console.error(`csp-output: ${problems.length} problem(s) across ${pages.size} page(s)`);
  for (const problem of problems.slice(0, 40)) console.error(`  ${problem}`);
  if (problems.length > 40) console.error(`  ... ${problems.length - 40} more`);
  process.exit(1);
}

console.log(
  `csp-output: ${pages.size} page(s) verified against ${manifestRoutes.length} manifest route(s); ` +
    `${table.length} routing rule(s); 0 mismatches`,
);
if (unmapped.length > 0) {
  console.log(`csp-output: ${unmapped.length} page(s) mapped by fallback only (checked against the fallback CSP)`);
}
