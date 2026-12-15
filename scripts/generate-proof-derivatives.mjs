#!/usr/bin/env node
// Produce the product dashboard derivatives from the byte-identical raw
// screenshots copied into public/evidence/, using the same sharp pipeline and
// encoder settings as the original optimize-assets.mjs (AVIF quality 55
// effort 6, WebP quality 72 effort 6, PNG intermediate), and write the v2
// provenance JSON that records every raw file and derivative digest.

import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import {
  CAPTURE_RUN,
  PRODUCT_DERIVATIVES,
  RAW_FILE_DIGESTS,
  sha256,
} from "./lib/capture-evidence.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const RAW_FILES = [
  { path: "evidence/invoice-capture.json", artifactFile: "receipt.json" },
  { path: "evidence/scan-impact.txt", artifactFile: "scan-impact.txt" },
  { path: "evidence/verify-executed.json", artifactFile: "verify-executed.json" },
  { path: "evidence/verify-health.json", artifactFile: "verify-health.json" },
  { path: "evidence/doctor.txt", artifactFile: "doctor.txt" },
  { path: "evidence/version.txt", artifactFile: "version.txt" },
];

const SCREENSHOTS = {
  hotspots: { file: "dashboard-hotspots.png", rawKey: "hotspots" },
  changes: { file: "dashboard-changes.png", rawKey: "changes" },
  dependency: { file: "dashboard-dependency.png", rawKey: "dependency" },
};

export async function generateProofDerivatives(root = ROOT) {
  const receiptBytes = await readFile(path.join(root, "public/evidence/invoice-capture.json"));
  const receipt = JSON.parse(receiptBytes.toString("utf8"));
  if (sha256(receiptBytes) !== RAW_FILE_DIGESTS["invoice-capture.json"]) {
    throw new Error("public/evidence/invoice-capture.json does not match the hosted receipt digest");
  }

  const files = [];
  for (const entry of RAW_FILES) {
    const bytes = await readFile(path.join(root, "public", entry.path));
    const digest = sha256(bytes);
    const expected = RAW_FILE_DIGESTS[path.basename(entry.path)];
    if (digest !== expected) {
      throw new Error(`${entry.path}: ${digest} != pinned ${expected}`);
    }
    const receiptEntry = receipt.rawFiles?.[entry.artifactFile];
    if (entry.artifactFile === "receipt.json") {
      if (receiptEntry !== undefined) {
        throw new Error(`${entry.path}: receipt.json must not be self-referenced in receipt.rawFiles`);
      }
    } else if (!receiptEntry || receiptEntry.sha256 !== digest || receiptEntry.size !== bytes.length) {
      throw new Error(`${entry.path}: does not match receipt.rawFiles.${entry.artifactFile}`);
    }
    files.push({
      path: entry.path,
      artifactFile: entry.artifactFile,
      sha256: digest,
      size: bytes.length,
    });
  }

  const screenshots = {};
  for (const [key, { file, rawKey }] of Object.entries(SCREENSHOTS)) {
    const bytes = await readFile(path.join(root, "public/evidence", file));
    const digest = sha256(bytes);
    if (digest !== RAW_FILE_DIGESTS[file]) {
      throw new Error(`public/evidence/${file}: ${digest} != pinned ${RAW_FILE_DIGESTS[file]}`);
    }
    const recorded = receipt.dashboard?.screenshots?.[rawKey];
    if (!recorded || recorded.file !== file || recorded.sha256 !== digest || recorded.size !== bytes.length) {
      throw new Error(`public/evidence/${file}: does not match receipt.dashboard.screenshots.${rawKey}`);
    }
    const meta = await sharp(bytes).metadata();
    screenshots[key] = {
      file,
      path: `evidence/${file}`,
      artifactFile: file,
      sha256: digest,
      size: bytes.length,
      width: meta.width,
      height: meta.height,
    };
    files.push({
      path: `evidence/${file}`,
      artifactFile: file,
      sha256: digest,
      size: bytes.length,
    });
  }

  const productDir = path.join(root, "public/product");
  await mkdir(productDir, { recursive: true });
  const derivatives = [];
  for (const item of PRODUCT_DERIVATIVES) {
    const sourcePath = path.join(root, "public/evidence", item.source);
    const sourceBytes = await readFile(sourcePath);
    const sourceSha256 = sha256(sourceBytes);
    // Match optimize-assets.mjs: take the unmodified screenshot through a PNG
    // buffer (no crop/resize for the full-viewport captures), then encode.
    const pngBuffer = await sharp(sourceBytes).png().toBuffer();
    const meta = await sharp(pngBuffer).metadata();
    if (meta.width !== item.width || meta.height !== item.height) {
      throw new Error(`${item.source}: expected ${item.width}x${item.height}, got ${meta.width}x${meta.height}`);
    }
    for (const format of ["avif", "webp"]) {
      const encoderArgs = item.encoders[format];
      const outputPath = path.join(productDir, `${item.asset}.${format}`);
      const pipeline = sharp(pngBuffer);
      const outputBytes = await (format === "avif"
        ? pipeline.avif(encoderArgs)
        : pipeline.webp(encoderArgs)
      ).toBuffer();
      await writeFile(outputPath, outputBytes);
      const outMeta = await sharp(outputBytes).metadata();
      if (outMeta.width !== item.width || outMeta.height !== item.height) {
        throw new Error(`${item.asset}.${format}: unexpected derivative dimensions`);
      }
      derivatives.push({
        asset: item.asset,
        format,
        path: `product/${item.asset}.${format}`,
        source: `evidence/${item.source}`,
        sourceArtifactFile: item.source,
        sourceSha256,
        width: outMeta.width,
        height: outMeta.height,
        sha256: sha256(outputBytes),
        size: outputBytes.length,
        encoder: { format, ...encoderArgs },
        tool: "sharp",
        pipeline: "raw screenshot -> .png() buffer -> encode (optimize-assets.mjs settings)",
      });
    }
  }
  derivatives.sort((a, b) => a.path.localeCompare(b.path));

  const hostedRun = {
    repository: CAPTURE_RUN.repository,
    runId: receipt.hostedRun.id,
    attempt: receipt.hostedRun.attempt,
    url: `https://github.com/${CAPTURE_RUN.repository}/actions/runs/${receipt.hostedRun.id}`,
    branch: CAPTURE_RUN.branch,
    commit: CAPTURE_RUN.commit,
    proofRevision: receipt.proofRevision,
    artifactFile: CAPTURE_RUN.artifactFile,
    artifactSha256: CAPTURE_RUN.artifactSha256,
  };
  if (hostedRun.runId !== CAPTURE_RUN.runId || hostedRun.proofRevision !== CAPTURE_RUN.commit) {
    throw new Error("Receipt hosted run or proof revision does not match the v2 capture constants");
  }

  const provenance = {
    schemaVersion: 2,
    kind: "hosted-invoice-capture-v2-provenance",
    release: { tag: receipt.release.tag },
    observedAt: receipt.observedAt,
    platform: receipt.platform,
    hostedRun,
    receipt: {
      path: "evidence/invoice-capture.json",
      artifactFile: "receipt.json",
      sha256: sha256(receiptBytes),
      size: receiptBytes.length,
    },
    dashboardBaseUrl: "http://127.0.0.1:52001",
    files,
    screenshots,
    derivatives,
  };
  const provenancePath = path.join(root, "public/evidence/invoice-capture-provenance.json");
  await writeFile(provenancePath, JSON.stringify(provenance, null, 2) + "\n", "utf8");
  return { provenance, provenancePath, derivatives };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { derivatives, provenancePath } = await generateProofDerivatives();
  for (const d of derivatives) {
    console.log(`[generate-proof-derivatives] ${d.path} ${d.width}x${d.height} ${d.sha256.slice(0, 12)}…`);
  }
  console.log(`[generate-proof-derivatives] wrote ${path.relative(ROOT, provenancePath)}`);
}
