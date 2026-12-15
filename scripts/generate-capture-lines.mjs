#!/usr/bin/env node
// Generate public/evidence/capture-lines.json from the raw hosted-capture text
// files. Next.js cannot import .txt modules, so the checked-in JSON carries the
// selected verbatim excerpt lines. tests/capture-evidence-parity.test.mjs and
// scripts/check-proof-assets.mjs fail when this JSON and the raw files disagree.

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  RAW_FILE_DIGESTS,
  deriveCaptureLines,
  readCaptureLinesSources,
  sha256,
  textLines,
} from "./lib/capture-evidence.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, "..");

export async function buildCaptureLines(root = ROOT) {
  const sources = await readCaptureLinesSources(root);
  const lines = deriveCaptureLines(sources);
  const payload = {
    schemaVersion: 2,
    kind: "hosted-invoice-capture-v2-lines",
    generatedBy: "scripts/generate-capture-lines.mjs",
    sourceFiles: {
      "version.txt": {
        sha256: sha256(await readFile(path.join(root, "public/evidence/version.txt"))),
        lineCount: textLines(sources.versionText).length,
      },
      "doctor.txt": {
        sha256: sha256(await readFile(path.join(root, "public/evidence/doctor.txt"))),
        lineCount: textLines(sources.doctorText).length,
      },
      "scan-impact.txt": {
        sha256: sha256(await readFile(path.join(root, "public/evidence/scan-impact.txt"))),
        lineCount: textLines(sources.scanImpactText).length,
      },
    },
    version: lines.version,
    doctor: lines.doctor,
    scanImpact: lines.scanImpact,
  };
  for (const [name, meta] of Object.entries(payload.sourceFiles)) {
    const expected = RAW_FILE_DIGESTS[name];
    if (!expected || meta.sha256 !== expected) {
      throw new Error(`${name}: raw source digest ${meta.sha256} does not match pinned ${expected}`);
    }
  }
  return payload;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : ROOT;
  const payload = await buildCaptureLines(root);
  const out = path.join(root, "public/evidence/capture-lines.json");
  await writeFile(out, JSON.stringify(payload, null, 2) + "\n", "utf8");
  console.log(`[generate-capture-lines] wrote ${path.relative(root, out)}`);
}
