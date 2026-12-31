import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { runPageWeightCheck } from "../scripts/check-page-weight.mjs";
import {
  compressedSize,
  evaluatePageWeights,
  extractInitialScriptUrls,
  measurePageScriptWeight,
  scriptPathBelowStatic,
} from "../scripts/lib/page-weight.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const html = [
  "<!doctype html><html><head>",
  '<link rel="preload" as="script" href="/_next/static/chunks/preload-only.js">',
  '<script src="/_next/static/chunks/shared.js" async=""></script>',
  '<script src="/_next/static/chunks/page.js" async=""></script>',
  "<script>window.inline = true;</script>",
  '<script type="application/ld+json">{"name":"Ledgerful"}</script>',
  '</head><body><script src="/_next/static/chunks/shared.js" async=""></script></body></html>',
].join("");

const shared = "export const shared = 'shared chunk bytes';";
const pageScript = "console.log('page chunk bytes');";
const files = new Map([
  ["chunks/shared.js", Buffer.from(shared)],
  ["/_next/static/chunks/page.js", Buffer.from(pageScript)],
]);

test("initial script URLs are distinct, ordered, and ignore inline scripts and preload links", () => {
  assert.deepEqual(extractInitialScriptUrls(html), [
    "/_next/static/chunks/shared.js",
    "/_next/static/chunks/page.js",
  ]);
  assert.equal(scriptPathBelowStatic("/_next/static/chunks/shared.js?v=1"), "chunks/shared.js");
  assert.equal(scriptPathBelowStatic("https://example.test/app.js"), null);
  for (const src of [
    "https://cdn.example/_next/static/chunks/shared.js",
    "//cdn.example/_next/static/chunks/shared.js",
    "/_next/static/../secret.js",
    "/_next/static/%2e%2e%2fsecret.js",
    "/_next/static/..%5c..%5csecret.js",
    "/_next/static/chunks/a%00.js",
  ]) {
    assert.equal(scriptPathBelowStatic(src), null, src);
  }
});

test("gzip-9 compressed bytes are deterministic and match Node's gzip", () => {
  const expected = gzipSync(Buffer.from(shared, "utf8"), { level: 9 }).length;
  assert.equal(compressedSize(shared, "gzip-9"), expected);
  assert.equal(compressedSize(Buffer.from(shared, "utf8"), "gzip-9"), expected);
  assert.throws(() => compressedSize(shared, "brotli"), /Unsupported compression/);
});

test("a shared script loaded twice on one page is counted once", () => {
  const measured = measurePageScriptWeight({ html, scriptFiles: files });
  assert.deepEqual(
    measured.scripts.map((script) => script.url),
    ["/_next/static/chunks/shared.js", "/_next/static/chunks/page.js"],
  );
  assert.equal(measured.missing.length, 0);
  const expected =
    gzipSync(Buffer.from(shared), { level: 9 }).length +
    gzipSync(Buffer.from(pageScript), { level: 9 }).length;
  assert.equal(measured.totalBytes, expected);
});

test("one file loaded under two query strings is counted once, and another site's copy is never counted", () => {
  const twice = html.replace("</body>", '<script src="/_next/static/chunks/shared.js?v=2"></script></body>');
  assert.notEqual(twice, html);
  assert.equal(
    measurePageScriptWeight({ html: twice, scriptFiles: files }).totalBytes,
    measurePageScriptWeight({ html, scriptFiles: files }).totalBytes,
  );
  const external = "https://cdn.example/_next/static/chunks/shared.js";
  const outcome = evaluatePageWeights({
    pages: { "/": `<html><body><script src="${external}"></script></body></html>` },
    limits: { "/": 1_000_000 },
    scriptFiles: files,
  });
  assert.equal(outcome.ok, false);
  assert.deepEqual(outcome.results[0].missing, [external]);
});

test("a missing script file is reported by URL and is an error even with no limit", () => {
  const partial = new Map([["chunks/shared.js", Buffer.from(shared)]]);
  const measured = measurePageScriptWeight({ html, scriptFiles: partial });
  assert.deepEqual(measured.missing, ["/_next/static/chunks/page.js"]);

  const outcome = evaluatePageWeights({
    pages: { "/": html },
    limits: { "/": null },
    scriptFiles: partial,
    requireLimits: false,
  });
  assert.equal(outcome.ok, false);
  assert.equal(outcome.results[0].status, "no limit recorded yet");
  assert.deepEqual(outcome.results[0].missing, ["/_next/static/chunks/page.js"]);
  assert.ok(
    outcome.errors.some((error) =>
      error.includes("script file is missing: /_next/static/chunks/page.js"),
    ),
  );
});

test("a page without a limit, or an empty page list, fails the pull request check", () => {
  for (const limits of [{ "/": null }, { "/": undefined }, {}]) {
    const outcome = evaluatePageWeights({ pages: { "/": html }, limits, scriptFiles: files });
    assert.equal(outcome.ok, false, JSON.stringify(limits));
  }
});

test("measuring another build prints sizes without limits", () => {
  const outcome = evaluatePageWeights({
    pages: { "/": html, "/install": html },
    limits: { "/": null, "/install": null },
    scriptFiles: files,
    requireLimits: false,
  });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.errors.length, 0);
  for (const result of outcome.results) {
    assert.equal(result.status, "no limit recorded yet");
    assert.match(result.message, /no limit recorded yet/);
    assert.match(result.message, /initial scripts \d+ bytes/);
    assert.match(result.message, /gzip-9/);
    assert.ok(result.totalBytes > 0);
  }
});

test("recorded limits pass within and fail above the measured total", () => {
  const measured = measurePageScriptWeight({ html, scriptFiles: files });
  const within = evaluatePageWeights({
    pages: { "/": html },
    limits: { "/": measured.totalBytes },
    scriptFiles: files,
  });
  assert.equal(within.ok, true);
  assert.equal(within.results[0].status, "within limit");
  assert.match(within.results[0].message, /within the recorded limit/);

  const over = evaluatePageWeights({
    pages: { "/": html },
    limits: { "/": measured.totalBytes - 1 },
    scriptFiles: files,
  });
  assert.equal(over.ok, false);
  assert.equal(over.results[0].status, "over limit");
  assert.match(over.results[0].message, /inspect newly included client modules|Inspect newly included client modules/);
  assert.match(over.results[0].message, /exceeds the recorded limit/);
  assert.equal(over.errors.length, 1);
});

test("a listed page missing from the build output always fails", () => {
  const outcome = evaluatePageWeights({
    pages: { "/": html },
    limits: { "/": null, "/docs": null },
    scriptFiles: files,
  });
  assert.equal(outcome.ok, false);
  const missing = outcome.results.find((result) => result.route === "/docs");
  assert.equal(missing.status, "missing page");
  assert.equal(missing.totalBytes, null);
  assert.ok(outcome.errors.some((error) => error.includes("/docs: page is missing")));
});

test("the build output reader finds built pages and static chunks without a real build", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "page-weight-"));
  try {
    await mkdir(path.join(root, "scripts", "data"), { recursive: true });
    await mkdir(path.join(root, ".next", "server", "app", "docs"), { recursive: true });
    await mkdir(path.join(root, ".next", "static", "chunks"), { recursive: true });
    await writeFile(
      path.join(root, "scripts", "data", "page-weight.json"),
      JSON.stringify({
        compression: "gzip-9",
        pages: [
          { route: "/", limitBytes: 100_000 },
          { route: "/docs", limitBytes: 100_000 },
        ],
      }),
    );
    await writeFile(
      path.join(root, ".next", "server", "app", "index.html"),
      '<html><body><script src="/_next/static/chunks/shared.js"></script><script src="/_next/static/chunks/home.js"></script></body></html>',
    );
    await writeFile(
      path.join(root, ".next", "server", "app", "docs.html"),
      '<html><body><script src="/_next/static/chunks/shared.js"></script></body></html>',
    );
    await writeFile(path.join(root, ".next", "static", "chunks", "shared.js"), shared);
    await writeFile(path.join(root, ".next", "static", "chunks", "home.js"), pageScript);

    const outcome = await runPageWeightCheck(root);
    assert.equal(outcome.ok, true);
    assert.equal(outcome.results.length, 2);
    const home = outcome.results.find((result) => result.route === "/");
    const docs = outcome.results.find((result) => result.route === "/docs");
    assert.equal(home.status, "within limit");
    assert.equal(docs.status, "within limit");
    const sharedBytes = gzipSync(Buffer.from(shared), { level: 9 }).length;
    const homeBytes = gzipSync(Buffer.from(pageScript), { level: 9 }).length;
    assert.equal(docs.totalBytes, sharedBytes);
    assert.equal(home.totalBytes, sharedBytes + homeBytes);

    // Another checkout is measured with this repository's page list and no limits.
    await rm(path.join(root, "scripts"), { recursive: true });
    const measured = await runPageWeightCheck(root, { measureOnly: true });
    assert.equal(measured.ok, true);
    assert.deepEqual(
      measured.results.map(({ route, status, totalBytes }) => [route, status, totalBytes]),
      [
        ["/", "no limit recorded yet", sharedBytes + homeBytes],
        ["/docs", "no limit recorded yet", sharedBytes],
      ],
    );
    assert.deepEqual(measured.absentPages, ["/install", "/architecture", "/docs/change-review", "/demo"]);
    await rm(path.join(root, ".next", "static", "chunks", "home.js"));
    assert.equal((await runPageWeightCheck(root, { measureOnly: true })).ok, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("the recorded limits file lists each checked page, each with a limit", async () => {
  const data = JSON.parse(
    await readFile(path.join(root, "scripts", "data", "page-weight.json"), "utf8"),
  );
  assert.equal(data.compression, "gzip-9");
  const routes = data.pages.map((entry) => entry.route);
  assert.deepEqual(routes, [
    "/",
    "/docs",
    "/install",
    "/architecture",
    "/docs/change-review",
    "/demo",
  ]);
  for (const entry of data.pages) {
    assert.ok(
      typeof entry.limitBytes === "number" && Number.isFinite(entry.limitBytes) && entry.limitBytes > 0,
      `${entry.route}: limitBytes must be a positive number`,
    );
  }
});
