// Verify that a prebuilt Vercel output is self-consistent before it can be
// uploaded: every inline script in a prerendered page must be permitted by the
// CSP header that Vercel will actually serve for that page's path, and no header
// in the build may carry hashes from a different build or a weakened policy.
//
// Why this exists: `.csp/csp-script-hashes.json` is written by
// scripts/build-with-csp.mjs, and next.config.ts turns it into per-route
// Content-Security-Policy headers. If the manifest and the emitted pages ever
// disagree - a stale manifest, a reused `.csp/`, a page that stopped being
// prerendered, a header attached to the wrong route, a fallback that overrides
// the per-route rules - a browser blocks the page's own hydration script and the
// site breaks silently. That must fail here, before upload.
//
// Headers come from scripts/lib/csp-routing.mjs, which reduces the route table
// to the rules that carry a CSP and refuses to run when the preconditions that
// make "the last matching rule wins" true do not hold.
//
// Fail-closed rules:
//   - the route table contains a construct this check cannot evaluate;
//   - zero prerendered pages;
//   - a manifest route with no page (except the two error routes, which are
//     served by the global fallback header);
//   - two files mapping to one route (ambiguous);
//   - a page whose scripts are not permitted by its served CSP, whether or not
//     the route has a manifest entry;
//   - any CSP rule with no script hashes, a weakened script-src, or a hash that
//     is not in this build's manifest;
//   - an environment file inside the build output.
//
// Usage: node scripts/check-csp-output.mjs [--root <dir>] [--style-mode strict|legacy|package]
// Exit codes: 0 self-consistent, 1 mismatch (never deploy), 2 missing input.

import { readdir, readFile, readlink, realpath, stat } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";
import { compileRoutes, normaliseHash, scriptSrc, servedCsp } from "./lib/csp-routing.mjs";
import { inspectDocument, packageStyleMode, verifyDocumentStyles } from "./lib/deployment-document.mjs";

let options;
try {
  ({ values: options } = parseArgs({
    options: { root: { type: "string" }, "style-mode": { type: "string", default: "legacy" } },
  }));
  if (!["strict", "legacy", "package"].includes(options["style-mode"])) {
    throw new Error("--style-mode must be strict, legacy, or package");
  }
} catch (error) {
  const detail = error.code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE" && error.message.includes("'--root ")
    ? "--root requires a directory"
    : error.message;
  console.error(`csp-output: ${detail}`);
  process.exit(2);
}
const root = path.resolve(options.root ?? process.cwd());

const outputDir = path.join(root, ".vercel", "output");
// Canonical root, so internal symlinks are not mistaken for escapes when the
// checkout itself lives behind a symlink.
const outputRoot = await realpath(outputDir).catch(() => path.resolve(outputDir));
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

const IGNORED_SEGMENTS = new Set(["_next", ".next", "node_modules"]);

// Walk the tree once, cycle-safe: only the current path is tracked, so two
// routes may symlink the same target without one being silently dropped.
async function walkFiles(directory, matches, ancestors = new Set()) {
  const resolved = await realpath(directory).catch(() => path.resolve(directory));
  if (ancestors.has(resolved)) return [];
  const nextAncestors = new Set(ancestors).add(resolved);

  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }

  const found = [];
  for (const entry of entries) {
    if (IGNORED_SEGMENTS.has(entry.name)) continue;
    if (directory === outputDir && entry.name === "diagnostics") continue;
    const target = path.join(directory, entry.name);

    let isDirectory = entry.isDirectory();
    let isFile = entry.isFile();
    if (entry.isSymbolicLink()) {
      const stats = await stat(target).catch(() => null);
      if (!stats) continue;
      isDirectory = stats.isDirectory();
      isFile = stats.isFile();
    }

    if (isDirectory) found.push(...(await walkFiles(target, matches, nextAncestors)));
    else if (isFile && matches(entry.name)) found.push(target);
  }
  return found;
}

// Map an emitted file to the path that serves it.
//   page    - the route Vercel serves it at, when it is a prerendered page
//   literal - the path the file is served at when it is not a prerendered page
//             (public/ assets keep their .html extension)
// Returns null when the layout is not recognised.
function routeForFile(file) {
  const relative = path.relative(outputDir, file).replaceAll("\\", "/");

  const asRoute = (page) => {
    const trimmed = page.replace(/\/index$/, "");
    if (trimmed === "" || trimmed === "index") return "/";
    return `/${trimmed}`;
  };

  if (relative.startsWith("static/")) {
    const key = relative.slice("static/".length);
    const page = key.slice(0, -".html".length);
    return { page: asRoute(page), literal: `/${key}`, overrideKey: key };
  }

  if (relative.startsWith("functions/")) {
    const rest = relative.slice("functions/".length);

    if (rest.endsWith(".prerender-fallback.html")) {
      const page = rest.slice(0, -".prerender-fallback.html".length);
      const route = page.includes("[") ? null : asRoute(page);
      return route === null ? null : { page: route, literal: route, overrideKey: null };
    }

    const funcIndex = rest.indexOf(".func/");
    if (funcIndex !== -1) {
      const funcPath = rest.slice(0, funcIndex);
      const inner = rest.slice(funcIndex + ".func/".length);
      // Only the function's own entry document belongs to the route; traced
      // assets (public/**, .next/**) inside the function folder do not.
      if (funcPath.includes("[") || inner.includes("/") || !inner.endsWith(".html")) return null;
      const base = inner.slice(0, -".html".length);
      const funcName = funcPath.split("/").pop();
      if (base !== "index" && base !== funcName) return null;
      const route = asRoute(funcPath);
      return { page: route, literal: route };
    }
  }

  return null;
}

const config = await readJson(configFile, "the Vercel build output config");
const manifest = await readJson(manifestFile, "the generated CSP manifest");

const manifestRoutes = Object.keys(manifest);
if (manifestRoutes.length === 0) fail("the CSP manifest is empty - the build produced no hashes");

// Build Output v3 may serve a static file at a clean path declared in
// `overrides` (404.html -> /404), so that path's rules apply too.
const overrides = new Map();
for (const [file, value] of Object.entries(config.overrides ?? {})) {
  if (value && typeof value.path === "string") overrides.set(file, `/${value.path.replace(/^\/+/, "")}`);
}

let table;
try {
  table = compileRoutes(config);
} catch (error) {
  fail(`routing table cannot be evaluated: ${error.message}`);
}

const cspCache = new Map();
function allowedHashes(pathname) {
  if (cspCache.has(pathname)) return cspCache.get(pathname);
  const csp = servedCsp(table, pathname);
  const parsed = typeof csp === "string" ? scriptSrc(csp) : null;
  cspCache.set(pathname, parsed);
  return parsed;
}

const problems = [];
let styleMode = options["style-mode"];
try {
  const actual = packageStyleMode(config);
  if (styleMode === "package") styleMode = actual;
  else if (actual !== styleMode) problems.push(`expected ${styleMode} style-src policy, got ${actual}`);
} catch (error) {
  problems.push(error.message);
}

// Audit the raw tree first: a symlink must be validated before any walker
// follows it and reads its target.
problems.push(...(await auditOutputSecrets(outputDir)));

// A path no rule names must still receive a policy, or every page outside a
// per-route rule would be served without one.
const fallbackParsed = allowedHashes("/__csp-fallback-probe__");
if (!fallbackParsed) fail("no CSP applies to an unknown path - pages outside a per-route rule would be served without one");
if (!allowedHashes("/__csp-fallback-probe__/nested")) fail("no CSP applies to an unknown nested path - a single-segment catch-all is not a fallback");
if (fallbackParsed.hashes.length === 0) fail("the fallback CSP carries no script hashes");
if (fallbackParsed.weakened) fail("the fallback CSP weakens script-src");
if (fallbackParsed.multiPolicy) fail("the fallback CSP declares comma-separated policies, which this check does not evaluate");

const pages = new Map();
const collisions = [];
const unmapped = [];

for (const file of await walkFiles(outputDir, (name) => name.endsWith(".html"))) {
  const mapped = routeForFile(file);
  const document = inspectDocument(await readFile(file, "utf8"));
  const hashes = [...new Set(document.inlineHashes)].sort();
  if (styleMode === "strict") {
    try {
      if (document.hasMetaCsp) throw new Error("Unexpected competing CSP meta policy");
      verifyDocumentStyles(document, styleMode);
    } catch (error) {
      problems.push(`${path.relative(outputDir, file)}: ${error.message}`);
    }
  }
  if (mapped === null) {
    if (hashes.length > 0) unmapped.push({ file: path.relative(outputDir, file), hashes });
    continue;
  }
  if (pages.has(mapped.page)) {
    collisions.push(`${mapped.page}: ${path.relative(outputDir, pages.get(mapped.page).file)} and ${path.relative(outputDir, file)}`);
    continue;
  }
  pages.set(mapped.page, { file, hashes, literal: mapped.literal, overrideKey: mapped.overrideKey });
}

if (pages.size === 0) fail("no prerendered pages found in the build output - nothing to verify");

// Resolve every prefix of the link target, stepping from the canonical location
// of each hop, and refuse as soon as a prefix's real location leaves the output.
// This catches chained links that each stay inside lexically but hop outside in
// reality. A prefix that does not exist yet cannot contain a link, so the walk
// continues lexically from there; the dangling case is reported separately.
async function escapesThroughResolution(directory, linkTarget) {
  let current = await realpath(directory).catch(() => path.resolve(directory));
  for (const segment of linkTarget.split(/[\\/]/)) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      current = path.dirname(current);
    } else {
      const candidate = path.resolve(current, segment);
      current = (await realpath(candidate).catch(() => null)) ?? candidate;
    }
    const relative = path.relative(outputRoot, current);
    if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return true;
  }
  return false;
}
// True when walking the link's segments ever climbs above the archive root.
// The archive stores the raw target, so a link may not climb out and back in.
function escapesLexically(fromDirectory, linkTarget) {
  let depth = fromDirectory === "" ? 0 : fromDirectory.split("/").filter(Boolean).length;
  for (const segment of linkTarget.split(/[\\/]/)) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      depth -= 1;
      if (depth < 0) return true;
      continue;
    }
    depth += 1;
  }
  return false;
}

// A pulled environment file must never be packaged into the artifact, and a
// symlink must not point outside the tree that will be archived. This walk does
// not skip build-internal directories, because `site.tgz` archives them too.
async function auditOutputSecrets(directory, ancestors = new Set()) {
  const found = [];
  const resolvedDir = await realpath(directory).catch(() => path.resolve(directory));
  if (ancestors.has(resolvedDir)) return found;
  const nextAncestors = new Set(ancestors).add(resolvedDir);

  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return found;
    throw error;
  }

  for (const entry of entries) {
    const target = path.join(directory, entry.name);
    const label = path.relative(outputDir, target).replaceAll("\\", "/");

    if (entry.name === ".env" || entry.name.startsWith(".env.")) {
      found.push(`build output contains an environment file: ${label}`);
      continue;
    }

    if (entry.isSymbolicLink()) {
      const linkTarget = await readlink(target).catch(() => null);
      if (linkTarget === null) {
        found.push(`symlink cannot be read: ${label}`);
        continue;
      }
      if (path.isAbsolute(linkTarget)) {
        found.push(`symlink uses an absolute target: ${label} -> ${linkTarget}`);
        continue;
      }
      const fromDirectory = path.relative(outputDir, path.dirname(target)).replaceAll("\\", "/");
      if (escapesLexically(fromDirectory, linkTarget) || await escapesThroughResolution(path.dirname(target), linkTarget)) {
        found.push(`symlink target leaves the build output: ${label} -> ${linkTarget}`);
        continue;
      }
      const resolved = await realpath(target).catch(() => null);
      if (!resolved) {
        found.push(`symlink cannot be resolved (dangling or unreadable): ${label}`);
        continue;
      }
      const relative = path.relative(outputRoot, resolved);
      if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        found.push(`symlink escapes the build output: ${label} -> ${resolved}`);
        continue;
      }
      // The target is inside the output, so it is walked at its real location.
      continue;
    }

    if (entry.isDirectory()) found.push(...(await auditOutputSecrets(target, nextAncestors)));
  }

  return found;
}

for (const collision of collisions) problems.push(`two emitted files map to one route (${collision})`);
const ERROR_ROUTES = new Set(["/_not-found", "/_global-error"]);
// Error responses are served by the fallback header on arbitrary paths, so the
// error routes must be permitted by it, not only by a dedicated rule.
const nestedFallback = allowedHashes("/__csp-fallback-probe__/nested");
for (const route of ERROR_ROUTES) {
  if (!manifest[route]) {
    problems.push(`${route}: missing from the CSP manifest`);
    continue;
  }
  const missing = manifest[route].filter(
    (hash) => !fallbackParsed.hashes.includes(hash) || !nestedFallback.hashes.includes(hash),
  );
  if (missing.length > 0) problems.push(`${route}: error-route hash is not permitted by the fallback CSP on nested paths`);
}
const missingPages = manifestRoutes.filter((route) => !ERROR_ROUTES.has(route) && !pages.has(route));
if (missingPages.length > 0) {
  problems.push(
    `${missingPages.length} manifest route(s) have no prerendered page: ` +
      missingPages.slice(0, 10).join(", ") +
      (missingPages.length > 10 ? ", ..." : ""),
  );
}

for (const [route, page] of pages) {
  const expected = manifest[route];
  // A page without a manifest entry is a public asset (or an error page) served
  // at its literal path, so judge it by the rule that serves that path.
  const hasOverride = Boolean(page.overrideKey && overrides.has(page.overrideKey));
  const lookup = hasOverride ? overrides.get(page.overrideKey) : expected ? route : page.literal;
  const served = allowedHashes(lookup);
  if (!served) {
    problems.push(`${route}: no Content-Security-Policy script-src applies to this path`);
    continue;
  }
  if (served.weakened) problems.push(`${route}: the served CSP weakens script-src`);
  if (served.multiPolicy) problems.push(`${route}: the served CSP declares comma-separated policies, which this check does not evaluate`);
  if (served.hashes.length === 0) problems.push(`${route}: the served CSP has no script hashes`);

  for (const hash of page.hashes) {
    if (!served.hashes.includes(hash)) {
      problems.push(`${route}: inline script ${hash} is not permitted by the CSP served for this path (browser would block it)`);
    }
  }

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

// Every manifest route must actually be permitted by the CSP served for it.
for (const route of manifestRoutes) {
  const served = allowedHashes(route);
  if (!served) {
    problems.push(`${route}: no CSP is served for this manifest route`);
    continue;
  }
  const missing = manifest[route].filter((hash) => !served.hashes.includes(hash));
  if (missing.length > 0) problems.push(`${route}: manifest hash ${missing[0]} is not permitted by the CSP served for this path`);
}

// Every CSP rule in the build - including rules for routes that no longer have
// a page, error routes, and the fallback - must be clean.
const manifestHashes = new Set(Object.values(manifest).flat().map(normaliseHash));
for (const { route, csp } of table) {
  const parsed = scriptSrc(csp);
  const label = route.src;
  if (!parsed) {
    problems.push(`rule ${label}: CSP has no script-src directive`);
    continue;
  }
  if (parsed.weakened) problems.push(`rule ${label}: script-src is weakened by 'unsafe-inline', 'unsafe-eval', 'unsafe-hashes', a scheme or a wildcard`);
  if (parsed.multiPolicy) problems.push(`rule ${label}: declares comma-separated policies, which this check does not evaluate`);
  if (parsed.hashes.length === 0) problems.push(`rule ${label}: script-src has no hashes`);
  for (const hash of parsed.allHashes) {
    if (!manifestHashes.has(normaliseHash(hash))) problems.push(`rule ${label}: carries ${hash}, which is not in this build's manifest (stale hash from another build)`);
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
    `${table.length} CSP rule(s); ${styleMode} style policy; 0 mismatches`,
);
if (unmapped.length > 0) {
  console.log(`csp-output: ${unmapped.length} page(s) mapped by fallback only (checked against the fallback CSP)`);
}
