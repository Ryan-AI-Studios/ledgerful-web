#!/usr/bin/env node
// Import one capture run for the /demo page.
//
//   node scripts/import-demo-capture.mjs <folder> <run url>
//
// <folder> holds captures.json, captures/, dashboard.json and dashboard/.
// The chosen captures are copied to public/evidence/demo/ byte for byte, the
// dashboard pictures also become AVIF and WebP (same encoder settings as
// scripts/generate-proof-derivatives.mjs), and receipt.json records each file.

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { demoPictureNames, demoStepNames } from "../src/lib/content/demo.ts";
import { DEMO_DIR, engineTagFrom, runDateFrom } from "../src/lib/demo-capture.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function importCapture(folder, runUrl) {
  const out = path.join(root, DEMO_DIR);
  await mkdir(out, { recursive: true });
  const receiptPath = path.join(out, "receipt.json");
  const previous = existsSync(receiptPath) ? JSON.parse(await readFile(receiptPath, "utf8")) : null;

  const run = JSON.parse(await readFile(path.join(folder, "captures.json"), "utf8"));
  const written = new Set();
  async function copy(source, expected, name) {
    const bytes = await readFile(path.join(folder, source));
    const digest = sha256(bytes);
    if (digest !== expected) throw new Error(`${source}: digest differs from the run's record`);
    await writeFile(path.join(out, name), bytes);
    written.add(name);
    return digest;
  }

  const captures = [];
  for (const step of ["version", ...demoStepNames()]) {
    const found = run.filter((entry) => entry.step.replace(/^\d+-/, "") === step);
    if (found.length !== 1) throw new Error(`captures.json has ${found.length} steps named ${step}`);
    const [entry] = found;
    const capture = {
      step,
      command: entry.command,
      exitCode: entry.exitCode,
      file: `${step}.txt`,
      sha256: await copy(entry.file, entry.sha256, `${step}.txt`),
    };
    if (entry.stderrFile) {
      capture.stderrFile = `${step}.stderr.txt`;
      capture.stderrSha256 = await copy(entry.stderrFile, entry.stderrSha256, capture.stderrFile);
    }
    captures.push(capture);
  }

  const { records } = JSON.parse(await readFile(path.join(folder, "dashboard.json"), "utf8"));
  const dashboard = [];
  for (const name of demoPictureNames()) {
    const record = records.find((entry) => entry.name === name && !entry.missing);
    if (!record) throw new Error(`dashboard.json has no picture of ${name}`);
    const file = `dashboard-${name}.png`;
    const digest = await copy(record.file, record.sha256, file);
    const png = await sharp(await readFile(path.join(out, file))).png().toBuffer();
    const { width, height } = await sharp(png).metadata();
    const picture = { name, file, sha256: digest, width, height };
    for (const [format, options] of [
      ["avif", { quality: 55, effort: 6 }],
      ["webp", { quality: 72, effort: 6 }],
    ]) {
      const bytes = await sharp(png)[format](options).toBuffer();
      const derived = `dashboard-${name}.${format}`;
      await writeFile(path.join(out, derived), bytes);
      written.add(derived);
      picture[format] = derived;
      picture[`${format}Sha256`] = sha256(bytes);
    }
    dashboard.push(picture);
  }

  const text = (name) => readFile(path.join(out, name), "utf8");
  const receipt = {
    schemaVersion: 1,
    engineTag: engineTagFrom(await text("version.txt")),
    runUrl,
    date: runDateFrom(await text("verify-chain.txt")),
    captures,
    dashboard,
  };
  await writeFile(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);

  // Files of an earlier import that this run no longer has.
  for (const entry of [...(previous?.captures ?? []), ...(previous?.dashboard ?? [])]) {
    for (const name of [entry.file, entry.stderrFile, entry.avif, entry.webp]) {
      if (name && !written.has(name) && path.basename(name) === name && existsSync(path.join(out, name))) {
        await unlink(path.join(out, name));
      }
    }
  }
  console.log(`Imported ${captures.length} captures and ${dashboard.length} pictures of ${receipt.engineTag}.`);
}

const [folder, runUrl] = process.argv.slice(2);
if (!folder || !/^https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/runs\/\d+$/.test(runUrl ?? "")) {
  console.error("usage: node scripts/import-demo-capture.mjs <folder> <GitHub Actions run URL>");
  process.exit(1);
}
await importCapture(path.resolve(folder), runUrl);
