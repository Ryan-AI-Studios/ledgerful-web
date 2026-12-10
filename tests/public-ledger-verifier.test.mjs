import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { writeSample } from "../scripts/generate-public-ledger-sample.mjs";

const verifierFiles = ["verifier.html", "verifier.css", "verifier.js"];
const entries = [{
  tx_id: "demo-001",
  category: "DOCS",
  committed_at: "2026-01-01T12:00:00Z",
  summary: "Update a synthetic fixture",
}];

async function makeBundle(t, files = verifierFiles) {
  const directory = await mkdtemp(join(tmpdir(), "ledgerful-web-verifier-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const file of files) {
    await copyFile(new URL(`../public/ledger/${file}`, import.meta.url), join(directory, file));
  }
  return directory;
}

async function snapshot(directory) {
  const files = (await readdir(directory)).sort();
  return Object.fromEntries(await Promise.all(files.map(async (file) => [
    file,
    await readFile(join(directory, file)),
  ])));
}

test("sample regeneration keeps the published verifier files byte-identical", async (t) => {
  const directory = await makeBundle(t);
  const before = await snapshot(directory);
  writeSample(entries, directory);
  const generated = await snapshot(directory);
  for (const file of verifierFiles) assert.deepEqual(generated[file], before[file], file);
  assert.equal(JSON.parse(generated["manifest.json"]).entryCount, 1);
  writeSample(entries, directory);
  assert.deepEqual(await snapshot(directory), generated);
});

test("sample generation stops before writing data when the offline stylesheet is missing", async (t) => {
  const directory = await makeBundle(t, ["verifier.html", "verifier.js"]);
  assert.throws(() => writeSample(entries, directory), /offline verifier requires .*verifier\.css/);
  assert.deepEqual((await readdir(directory)).sort(), ["verifier.html", "verifier.js"]);
});
