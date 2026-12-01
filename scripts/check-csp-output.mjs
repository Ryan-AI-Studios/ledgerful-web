// Verify that the prebuilt Vercel output is self-consistent before it can be
// uploaded: every inline script that ships in a prerendered page must be allowed
// by the CSP header that ships with the same build, and the header must not
// carry hashes from some other build.
//
// Why this exists: `.csp/csp-script-hashes.json` is written by
// scripts/build-with-csp.mjs, and next.config.ts turns it into the per-route
// Content-Security-Policy header. If the manifest and the emitted HTML ever
// disagree - a stale manifest, a build that reused an old `.csp/`, a route that
// stopped being prerendered - a browser blocks the page's own hydration script
// and the site silently breaks. That must fail here, not after upload.
//
// Inputs (all inside the prebuilt tree, nothing fetched):
//   .vercel/output/config.json   routes + CSP headers produced by vercel build
//   .vercel/output/static/**     prerendered HTML that will be served
//   .csp/csp-script-hashes.json  the manifest the headers were generated from
//
// Exit codes: 0 self-consistent, 1 mismatch (never deploy), 2 missing input.

import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { parse } from "parse5";

const root = process.cwd();
const outputDir = path.join(root, ".vercel", "output");
const staticDir = path.join(outputDir, "static");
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

async function htmlFiles(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = await Promise.all(
    entries.map(async (entry) => {
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "_next") return [];
        return htmlFiles(target);
      }
      return entry.isFile() && entry.name.endsWith(".html") ? [target] : [];
    }),
  );
  return files.flat();
}

// static/index.html -> "/", static/changelog.html -> "/changelog".
function routeFor(file) {
  const relative = path.relative(staticDir, file).replaceAll("\\", "/");
  const route = `/${relative.slice(0, -".html".length)}`;
  return route === "/index" ? "/" : route;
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

const headerHashes = new Set();
for (const route of config.routes ?? []) {
  const csp = route.headers?.["Content-Security-Policy"];
  if (typeof csp !== "string") continue;
  for (const match of csp.matchAll(/'(sha256-[A-Za-z0-9+/=]+)'/g)) headerHashes.add(match[1]);
}

if (headerHashes.size === 0) fail("no Content-Security-Policy hashes in the build output - the CSP would not ship");

const manifestHashes = new Set(Object.values(manifest).flat());
const files = await htmlFiles(staticDir);
if (files.length === 0) fail(`no prerendered HTML under ${staticDir} - nothing to verify`);

const problems = [];
const uncovered = new Set();

for (const file of files) {
  const route = routeFor(file);
  const emitted = inlineScriptHashes(await readFile(file, "utf8"));
  const expected = manifest[route];

  if (expected) {
    const left = JSON.stringify(emitted);
    const right = JSON.stringify([...expected].sort());
    if (left !== right) problems.push(`${route}: emitted inline scripts do not match the hashed manifest`);
  }

  for (const hash of emitted) {
    if (!headerHashes.has(hash)) {
      problems.push(`${route}: inline script ${hash} is not allowed by any CSP header (browser would block it)`);
      uncovered.add(hash);
    }
    if (!manifestHashes.has(hash) && expected) {
      problems.push(`${route}: inline script ${hash} is missing from the manifest, so the header omits it`);
    }
  }
}

for (const hash of headerHashes) {
  if (!manifestHashes.has(hash)) {
    problems.push(`header carries ${hash}, which is not in this build's manifest (stale hash from another build)`);
  }
}

const missingRoutes = Object.keys(manifest).filter(
  (route) => !files.some((file) => routeFor(file) === route),
);

if (problems.length > 0) {
  console.error(`csp-output: ${problems.length} problem(s) in ${files.length} prerendered page(s)`);
  for (const problem of problems.slice(0, 40)) console.error(`  ${problem}`);
  if (problems.length > 40) console.error(`  ... ${problems.length - 40} more`);
  process.exit(1);
}

console.log(
  `csp-output: ${files.length} page(s) verified; ${headerHashes.size} header hashes, ` +
    `${manifestHashes.size} manifest hashes, 0 mismatches`,
);
if (missingRoutes.length > 0) {
  console.log(`csp-output: ${missingRoutes.length} manifest route(s) have no prerendered page (informational):`);
  for (const route of missingRoutes.slice(0, 10)) console.log(`  ${route}`);
}
