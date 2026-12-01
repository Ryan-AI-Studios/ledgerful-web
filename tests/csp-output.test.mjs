import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "scripts", "check-csp-output.mjs");

const hash = (text) => `sha256-${createHash("sha256").update(text).digest("base64")}`;
const OK = 'console.log("ok")';
const ERRPAGE = 'console.log("global-error")';
const NOTFOUND = 'console.log("not-found")';
const STALE = 'console.log("from-another-build")';

const hOk = hash(OK);
const hErr = hash(ERRPAGE);
const hNotFound = hash(NOTFOUND);
const hStale = hash(STALE);

// The headers next.config.ts emits: one global fallback (not-found + global
// error) and one per manifest route (route hashes + global error).
const fallbackHeader = [hNotFound, hErr];

function page(route, text = OK) {
  const relative = route === "/" ? "static/index.html" : `static/${route.slice(1)}.html`;
  return { relative, html: `<!doctype html><html><head><script>${text}</script></head><body>ok</body></html>` };
}

function buildFixture({ manifest, pages, headers, skipManifest = false }) {
  const root = mkdtempSync(path.join(tmpdir(), "csp-output-"));
  mkdirSync(path.join(root, ".vercel", "output", "static"), { recursive: true });
  mkdirSync(path.join(root, ".csp"), { recursive: true });

  for (const entry of pages) {
    const target = path.join(root, ".vercel", "output", entry.relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, entry.html);
  }

  if (!skipManifest) {
    writeFileSync(path.join(root, ".csp", "csp-script-hashes.json"), JSON.stringify(manifest));
  }

  const routes = headers.map((hashes) => ({
    src: "^/(.*)$",
    headers: { "Content-Security-Policy": `default-src 'self'; script-src 'self' ${hashes.map((h) => `'${h}'`).join(" ")}; style-src 'self'` },
  }));
  writeFileSync(path.join(root, ".vercel", "output", "config.json"), JSON.stringify({ version: 3, routes }));

  return root;
}

function run(root) {
  const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
  rmSync(root, { recursive: true, force: true });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const baseManifest = { "/": [hOk], "/_not-found": [hNotFound], "/_global-error": [hErr] };
const baseHeaders = [fallbackHeader, [hOk, hErr]];
const basePages = [page("/")];

test("a self-consistent build output passes", () => {
  const result = run(buildFixture({ manifest: baseManifest, pages: basePages, headers: baseHeaders }));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /1 page\(s\) verified/);
});

test("a page whose inline script is not allowed by its header fails", () => {
  const result = run(
    buildFixture({
      manifest: baseManifest,
      pages: basePages,
      headers: [fallbackHeader, [hErr]],
    }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no CSP header in the build output matches this route/);
});

test("a stale header hash from another build fails", () => {
  const result = run(
    buildFixture({
      manifest: baseManifest,
      pages: basePages,
      headers: [fallbackHeader, [hOk, hErr, hStale]],
    }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /stale hash from another build/);
});

test("a manifest route with no prerendered page fails instead of passing quietly", () => {
  const gone = hash('console.log("gone")');
  const result = run(
    buildFixture({
      manifest: { ...baseManifest, "/gone": [gone] },
      pages: basePages,
      headers: [...baseHeaders, [gone, hErr]],
    }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /manifest route\(s\) have no prerendered page/);
});

test("a page that drifted from its manifest entry fails", () => {
  const result = run(
    buildFixture({
      manifest: baseManifest,
      pages: [page("/", 'console.log("changed")')],
      headers: baseHeaders,
    }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /do not match the hashed manifest/);
});

test("a missing global fallback header fails", () => {
  const result = run(
    buildFixture({
      manifest: baseManifest,
      pages: basePages,
      headers: [[hOk, hErr]],
    }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /global fallback CSP header is missing/);
});

test("a missing manifest is exit 2, never a pass", () => {
  const result = run(buildFixture({ manifest: baseManifest, pages: basePages, headers: baseHeaders, skipManifest: true }));
  assert.equal(result.status, 2);
  assert.match(result.stderr, /cannot read the generated CSP manifest/);
});

test("pages emitted under functions/*.func are still verified", () => {
  const result = run(
    buildFixture({
      manifest: { ...baseManifest, "/changelog": [hOk] },
      pages: [page("/"), { relative: "functions/changelog.func/changelog.html", html: page("/", OK).html }],
      headers: [...baseHeaders, [hOk, hErr]],
    }),
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /2 page\(s\) verified/);
});
