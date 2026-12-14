import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, truncate, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { verifyReviewedPreviewLayout } from "../scripts/lib/reviewed-preview-layout.mjs";
import { verifyOutputFunctions } from "../scripts/lib/reviewed-preview-package.mjs";

const reviewedRoutes = { indexableRoutes: [], excludedRoutes: ["/architecture", "/api/waitlist", "/ledger/[txId]",
  "/robots.txt", "/sitemap.xml", "/changelog/feed.xml", "/icon.svg", "/apple-icon"] };

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "reviewed-preview-layout-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const output = path.join(root, ".vercel/output");
  const functions = path.join(output, "functions");
  for (const directory of [".csp", "_mapped", ".vercel/output/functions", ".vercel/output/static"]) {
    await mkdir(path.join(root, directory), { recursive: true });
  }
  async function put(relative, contents = "{}") {
    const file = path.join(root, relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, typeof contents === "string" ? contents : JSON.stringify(contents));
    return file;
  }
  const putFunction = (relative, contents) => put(`.vercel/output/functions/${relative}`, contents);
  const runtime = (stem, operationType) => putFunction(`${stem}.func/.vc-config.json`, {
    runtime: "nodejs24.x", launcherType: "Nodejs", handler: "___next_launcher.cjs", operationType, environment: {},
  });
  await put(".csp/csp-script-hashes.json");
  await put(".vercel/output/config.json");
  await runtime("api/waitlist", "API");
  return { root, output, functions, put, putFunction, runtime };
}

test("accepts the frozen roots and the known optional provider metadata roster", async (t) => {
  const { root, output, put } = await fixture(t);
  assert.equal(await verifyReviewedPreviewLayout(root), output);
  await put(".vercel/output/builds.json");
  for (const name of ["build-diagnostics.json", "cli_traces.json", "deploy-manifest.json",
    "framework.json", "project-manifest.json", "trace", "trace-build"]) {
    await put(".vercel/output/diagnostics/" + name, "inert");
  }
  assert.equal(await verifyReviewedPreviewLayout(root), output);
});

test("refuses unrelated files at every frozen package root and in diagnostics", async (t) => {
  const { root, put } = await fixture(t);
  for (const name of ["notes.txt", ".vercel/notes.txt", ".vercel/output/notes.txt",
    ".vercel/output/diagnostics/notes.txt"]) {
    const filename = await put(name, "inert");
    await assert.rejects(verifyReviewedPreviewLayout(root), /Unexpected frozen Preview layout entry/);
    await rm(filename);
  }
  const file = await put(".vercel/output/builds.json");
  await truncate(file, 32 * 1024 * 1024 + 1);
  await assert.rejects(verifyReviewedPreviewLayout(root), /provider metadata exceeds the byte limit/);
  await rm(file);
  await mkdir(file);
  await assert.rejects(verifyReviewedPreviewLayout(root), /Unexpected frozen Preview layout entry/);
});

test("accepts known optional unpaired handler and dynamic page companions", async (t) => {
  const { functions, runtime } = await fixture(t);
  await runtime("api/waitlist.rsc", "API");
  await runtime("ledger/[txId]", "ISR");
  await runtime("ledger/[txId].rsc", "ISR");
  assert.deepEqual(await verifyOutputFunctions(functions, reviewedRoutes), new Map());
  await rm(path.join(functions, "ledger/[txId].func"), { recursive: true });
  await assert.rejects(verifyOutputFunctions(functions, reviewedRoutes), /Unsupported unpaired Vercel function/);
});

test("refuses unknown or unqualified unpaired functions", async (t) => {
  const { functions, runtime } = await fixture(t);
  for (const [stem, operation] of [["api/example", "API"], ["robots.txt.rsc", "API"], ["ledger/[txId]", "ISR"]]) {
    await runtime(stem, operation);
    await assert.rejects(verifyOutputFunctions(functions, reviewedRoutes), /Unsupported unpaired Vercel function/);
    await rm(path.join(functions, stem + ".func"), { recursive: true });
    const namespace = path.posix.dirname(stem);
    if (namespace === "ledger") await rm(path.join(functions, namespace), { recursive: true });
  }
  await runtime("api/waitlist", "ISR");
  await assert.rejects(verifyOutputFunctions(functions, reviewedRoutes), /Unsupported unpaired Vercel function/);
});

test("refuses ordinary stray files and misplaced metadata within function namespaces", async (t) => {
  const { functions, putFunction } = await fixture(t);
  for (const [relative, expected] of [
    ["notes.txt", /Unexpected frozen function namespace entry/],
    ["api/.vc-config.json", /Unexpected frozen function namespace entry/],
    ["api/waitlist.func/.next/generated.func/notes.txt", /Unexpected nested function/],
    ["api/waitlist.func/.next/.vc-config.json", /Unexpected runtime metadata/],
    ["api/waitlist.func/.next/page.prerender-fallback.html", /Unexpected nested function or prerender metadata/],
    ["architecture.segments/page.prerender-fallback.html", /Unsupported prerender route/],
  ]) {
    await putFunction(relative, "inert");
    await assert.rejects(verifyOutputFunctions(functions, reviewedRoutes), expected);
    const parts = relative.split("/");
    const generatedRoot = parts.slice(0, relative.startsWith("api/waitlist.func/") ? 3 : parts[0] === "api" ? 2 : 1);
    await rm(path.join(functions, ...generatedRoot), { recursive: true });
  }
});

test("refuses unsupported or noncanonical HTML route names", async (t) => {
  const { functions, putFunction } = await fixture(t);
  for (const [stem, expected] of [
    ["Architecture", /Unsupported prerender route/],
    ["notes", /Unsupported prerender route/],
    ["notes\u0085", /Unsupported function path/],
    ["ledger/aaaaaaaaaaaa-aaaa-aaaa-aaaaaaaaaaaa", /Unsupported prerender route/],
  ]) {
    const file = await putFunction(stem + ".prerender-fallback.html", "inert");
    await assert.rejects(verifyOutputFunctions(functions, reviewedRoutes), expected);
    await rm(stem.startsWith("ledger/") ? path.join(functions, "ledger") : file, { recursive: true });
  }
});
