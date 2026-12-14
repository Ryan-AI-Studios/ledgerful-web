import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, truncate, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { requirePreviewReceiptIds, verifyPreviewPackage } from "../scripts/lib/reviewed-preview-package.mjs";

import { previewConfigFixture } from "./fixtures/reviewed-preview-config.mjs";

const expectedSha = "ab".repeat(20);
const goodRuntime = {
  runtime: "nodejs24.x",
  launcherType: "Nodejs",
  handler: "___next_launcher.cjs",
  operationType: "ISR",
  environment: {},
};
const dynamicLedger = "ledger/abcdefab-abcd-abcd-abcd-abcdefabcdef";
const output = ".vercel/output";
const prerenderDefaults = {
  expiration: false,
  group: 1,
  bypassToken: "a".repeat(32),
  allowQuery: [],
  allowHeader: [
    "host", "x-matched-path", "x-prerender-revalidate", "x-prerender-revalidate-if-generated",
    "x-next-revalidated-tags", "x-next-revalidate-tag-token",
  ],
  experimentalBypassFor: [
    { type: "header", key: "next-action" },
    { type: "header", key: "content-type", value: "multipart/form-data;.*" },
  ],
  initialHeaders: { "content-type": "text/html; charset=utf-8" },
};

function document(sha = expectedSha) {
  const flight = `0:${JSON.stringify({ b: sha })}\n`;
  return `<!doctype html><script>self.__next_f.push(${JSON.stringify([1, flight])})</script>`;
}

function errorDocument() {
  return document() + '<link rel="stylesheet" href="/error-500.css">';
}

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "reviewed-preview-parity-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  async function write(relative, value) {
    const file = path.join(root, relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, typeof value === "string" || Buffer.isBuffer(value) ? value : JSON.stringify(value));
  }

  const publicRoutes = ["/", "/architecture", "/ledger", `/${dynamicLedger}`, "/docs/soc2-mapping"];
  await write(`${output}/config.json`, previewConfigFixture(expectedSha, publicRoutes));
  const cspRoutes = [...publicRoutes, "/_not-found", "/_global-error"];
  await write(".csp/csp-script-hashes.json", Object.fromEntries(cspRoutes.map((route) => [route, []])));
  const pageStems = ["index", "architecture", "ledger", dynamicLedger, "docs/soc2-mapping", "_global-error"];
  for (const stem of pageStems) {
    const base = `${output}/functions/${stem}`;
    const filename = `${path.posix.basename(stem)}.prerender-fallback.html`;
    await write(`${base}.prerender-fallback.html`, stem === "_global-error" ? errorDocument() : document());
    await write(`${base}.prerender-config.json`, {
      ...prerenderDefaults, fallback: { type: "FileFsRef", fsPath: filename, mode: 33188 },
      type: "Prerender", isDynamicRoute: false,
      ...(stem === "_global-error" ? { initialStatus: 500 } : {}),
    });
    await write(`${base}.func/.vc-config.json`, goodRuntime);
  }

  await write(`${output}/functions/api/waitlist.func/.vc-config.json`, {
    ...goodRuntime, operationType: "API",
  });
  await write(`${output}/static/404.html`, document());
  await write(`${output}/static/500.html`, errorDocument());
  for (const status of [404, 500]) {
    await write(`${output}/static/${status}.rsc.json`, "{}");
    await write(`${output}/static/${status}.segments/_tree.segment.rsc.json`, "{}");
  }
  const publicFiles = {
    "ledger/verifier.html": '<!doctype html><link rel="stylesheet" href="verifier.css"><script src="verifier.js"></script>',
    "ledger/verifier.css": "body { margin: 0; }",
    "ledger/verifier.js": "export {};",
    "error-500.css": "body { color: black; }",
    "brand/caption.txt": "A reviewed caption.",
  };
  for (const [file, bytes] of Object.entries(publicFiles)) {
    await write(`reviewed-public/${file}`, bytes);
    await write(`${output}/static/${file}`, bytes);
  }
  await write(`${output}/static/_next/static/chunks/page.js`, "export const example = 'inert fixture';");
  await write(`${output}/static/_next/static/not-found.txt`, "Not Found");
  for (const file of ["_buildManifest.js", "_ssgManifest.js"]) {
    await write(`${output}/static/_next/static/${expectedSha}/${file}`, "export {};");
  }
  await write("_mapped/package.json", {});
  await write("_mapped/.env.example", await readFile(new URL("../.env.example", import.meta.url)));
  await write("_mapped/node_modules/example/index.js", "export {};");
  return { root, write };
}

test("trusted check accepts frozen classic and adapter layouts without running the package", async (t) => {
  const { root, write } = await fixture(t);
  await write(`${output}/functions/index.prerender-config.json`, {
    ...prerenderDefaults, fallback: "index.prerender-fallback.html", passQuery: true, sourcePath: "/",
  });
  await write(`${output}/functions/index.func/.vc-config.json`, {
    ...goodRuntime, operationType: "PAGE",
  });
  await verifyPreviewPackage(root, expectedSha, path.join(root, "reviewed-public"));
});

test("trusted check requires the reviewed build ID and required concrete pages", async (t) => {
  const { root, write } = await fixture(t);
  const page = `${output}/functions/architecture.prerender-fallback.html`;
  await write(page, document("cd".repeat(20)));
  await assert.rejects(verifyPreviewPackage(root, expectedSha, path.join(root, "reviewed-public")), /architecture.*buildId/);
  await write(page, document());
  await write(`${output}/static/404.html`, "<p>No Next build identity");
  await assert.rejects(verifyPreviewPackage(root, expectedSha, path.join(root, "reviewed-public")), /404\.html.*buildId/);
  await write(`${output}/static/404.html`, document());
  await rm(path.join(root, page));
  await rm(path.join(root, `${output}/functions/architecture.prerender-config.json`));
  await assert.rejects(verifyPreviewPackage(root, expectedSha, path.join(root, "reviewed-public")), /missing required concrete prerender pages/);
});

test("trusted check audits functions without HTML and every declared runtime", async (t) => {
  const { root, write } = await fixture(t);
  const api = `${output}/functions/api/waitlist.func/.vc-config.json`;
  for (const field of ["runtime", "launcherType", "handler", "operationType", "unknownRuntimeField"]) {
    await write(api, { ...goodRuntime, [field]: "unsupported fixture value" });
    await assert.rejects(verifyPreviewPackage(root, expectedSha, path.join(root, "reviewed-public")), /unsupported vercel function runtime.*waitlist/i);
  }
  await write(api, { ...goodRuntime, environment: { UNREVIEWED_FLAG: "fixture" } });
  await assert.rejects(verifyPreviewPackage(root, expectedSha, path.join(root, "reviewed-public")), /unexpected packaged function environment.*waitlist/i);
  await rm(path.join(root, api));
  await assert.rejects(verifyPreviewPackage(root, expectedSha, path.join(root, "reviewed-public")), /waitlist\.func.*\.vc-config\.json/);
});

test("trusted check requires a Vercel Output API version 3 object", async (t) => {
  const { root, write } = await fixture(t);
  for (const invalid of [[], null, {}, { version: "3" }, { version: 2 }]) {
    await write(`${output}/config.json`, invalid);
    await assert.rejects(verifyPreviewPackage(root, expectedSha, path.join(root, "reviewed-public")), /output config version 3/);
  }
});

test("trusted check rejects oversized JSON, HTML and indexing inputs before parsing", async (t) => {
  const { root, write } = await fixture(t);
  const tooLarge = 32 * 1024 * 1024 + 1;
  for (const file of [
    `${output}/config.json`,
    `${output}/functions/api/waitlist.func/.vc-config.json`,
    `${output}/functions/index.prerender-config.json`,
    `${output}/functions/index.prerender-fallback.html`,
    `${output}/static/ledger/verifier.html`,
    `${output}/functions/sitemap.xml.prerender-fallback.body`,
    ".csp/csp-script-hashes.json",
  ]) {
    const absolute = path.join(root, file);
    const original = await readFile(absolute).catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return null;
    });
    if (!original) await write(file, "");
    await truncate(absolute, tooLarge);
    await assert.rejects(verifyPreviewPackage(root, expectedSha, path.join(root, "reviewed-public")), /bounded regular file/);
    if (original) await write(file, original);
    else await rm(absolute);
  }
  for (const index of [1, 2, 3, 4]) {
    const file = `${output}/static/large-${index}.html`;
    await write(file, "");
    await truncate(path.join(root, file), tooLarge - 1);
  }
  await assert.rejects(verifyPreviewPackage(root, expectedSha, path.join(root, "reviewed-public")), /combined parser input byte limit/);
});

test("trusted check rejects inconsistent prerender request and response metadata", async (t) => {
  const { root, write } = await fixture(t);
  const config = `${output}/functions/index.prerender-config.json`;
  const baseline = JSON.parse(await readFile(path.join(root, config), "utf8"));
  for (const [change, diagnostic] of [
    [{ bogus: true }, /unsupported Vercel prerender fields/],
    [{ allowQuery: ["unknown"] }, /unsupported Vercel prerender request metadata/],
    [{ initialHeaders: { "set-cookie": "fixture" } }, /prerender status, size or response headers/],
    [{ initialStatus: 404 }, /prerender status, size or response headers/],
    [{ htmlSize: 1 }, /prerender status, size or response headers/],
    [{ sourcePath: "/unrelated" }, /prerender source differs/],
  ]) {
    await write(config, { ...baseline, ...change });
    await assert.rejects(verifyPreviewPackage(root, expectedSha, path.join(root, "reviewed-public")), diagnostic);
  }
});

test("trusted check enforces mapped-file prefix and credential rules", async (t) => {
  const { root, write } = await fixture(t);
  for (const [file, diagnostic] of [
    ["_mapped/notes.txt", /staging allowlist/],
    ["_mapped/src/.env.preview", /credential-shaped/],
    ["_mapped/public/private.pem", /credential-shaped/],
  ]) {
    await write(file, "fixture");
    await assert.rejects(verifyPreviewPackage(root, expectedSha, path.join(root, "reviewed-public")), diagnostic);
    await rm(path.join(root, file));
  }
  await write("_mapped/.env.example", "fixture");
  await assert.rejects(verifyPreviewPackage(root, expectedSha, path.join(root, "reviewed-public")), /trusted placeholder/);
});

test("trusted check binds frozen static assets to independent reviewed source bytes", async (t) => {
  const { root, write } = await fixture(t);
  const verify = () => verifyPreviewPackage(root, expectedSha, path.join(root, "reviewed-public"));
  const staticRoot = `${output}/static`;
  for (const [file, content, message] of [
    ["brand/caption.txt", "Different caption.", /differs from reviewed source/],
    ["ledger/verifier.js", "export const fixture = 1;", /differs from reviewed source/],
    ["error-500.css", "body { color: blue; }", /differs from reviewed source/],
    ["brand/extra.txt", "Ordinary extra file.", /differs from reviewed source/],
    ["brand/extra.html", "<p>Ordinary sample</p>", /unexpected static HTML/i],
    ["architecture", "Ordinary route fixture.", /competes with an admitted route/],
    ["404.rsc.json", "[]", /unexpected generated error metadata/i],
    ["_next/static/media/caption.txt", "Ordinary extra media file.", /unexpected generated static asset/i],
    ["_next/static/not-found.txt", "Different", /generated text fallback differs/i],
    [`_next/static/${"cd".repeat(20)}/_buildManifest.js`, "export {};", /unexpected generated static asset/i],
  ]) {
    const original = await readFile(path.join(root, staticRoot, file)).catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    });
    await write(`${staticRoot}/${file}`, content);
    await assert.rejects(verify(), message);
    if (original === undefined) await rm(path.join(root, staticRoot, file));
    else await write(`${staticRoot}/${file}`, original);
  }
  await write("reviewed-public/brand/reviewed.txt", "A new reviewed asset.");
  await assert.rejects(verify(), /missing reviewed or generated static assets/);
  await write(`${staticRoot}/brand/reviewed.txt`, "A new reviewed asset.");
  await verify();
  await rm(path.join(root, staticRoot, "_next/static/not-found.txt"));
  await assert.rejects(verify(), /missing reviewed or generated static assets/);
});

test("trusted check scans shipped client bundles for Kit policy without exposing matched values", async (t) => {
  const { root, write } = await fixture(t);
  const chunk = `${output}/static/_next/static/chunks/page.js`;
  await write(chunk, "const KIT_API_KEY = 'fixture';");
  await assert.rejects(verifyPreviewPackage(root, expectedSha, path.join(root, "reviewed-public")), /Kit credential marker: chunks\/page\.js/);
  await write(chunk, "/* api.kit.com/v4/subscribers (kit (waitlist)) */");
  await verifyPreviewPackage(root, expectedSha, path.join(root, "reviewed-public"));
  await write(chunk, "/* api.kit.com/v4/subscribers */");
  await assert.rejects(verifyPreviewPackage(root, expectedSha, path.join(root, "reviewed-public")), /unexpected live Kit endpoint/);
});

test("receipt IDs are positive safe integers and the ref is canonical", () => {
  const env = {
    ARTIFACT_ID: "14", PREVIEW_PULL: "143", PREVIEW_REVIEW_STATUS_ID: "256",
    PRODUCER_JOB_ID: "9007199254740991", PREVIEW_SOURCE_REF: "refs/heads/topic/preview",
  };
  assert.deepEqual(requirePreviewReceiptIds(env), {
    ARTIFACT_ID: 14, PREVIEW_PULL: 143, PREVIEW_REVIEW_STATUS_ID: 256,
    PRODUCER_JOB_ID: Number.MAX_SAFE_INTEGER, ref: "refs/heads/topic/preview",
  });
  for (const key of ["ARTIFACT_ID", "PREVIEW_PULL", "PREVIEW_REVIEW_STATUS_ID", "PRODUCER_JOB_ID"]) {
    for (const value of [undefined, "0", "01", "1e2", "9007199254740992"]) {
      assert.throws(() => requirePreviewReceiptIds({ ...env, [key]: value }), new RegExp(key));
    }
  }
  for (const ref of [undefined, "topic/preview", "refs/heads/HEAD", "refs/heads/topic//preview", "refs/heads/topic.lock"]) {
    assert.throws(() => requirePreviewReceiptIds({ ...env, PREVIEW_SOURCE_REF: ref }), /source ref/);
  }
});
