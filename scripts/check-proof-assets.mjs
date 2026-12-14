// check-proof-assets.mjs
//
// Static, no-server truth check for the 0021-WebProofAssets proof assets:
// the native picture contracts on the homepage and hero-proof component,
// image dimensions, OG images, and the signed SOC2 sample. Browser checks
// supplement these source and file checks with rendered behavior.
//
// Informational notes do not affect the exit code.

import sharp from "sharp";
import { readInvoiceCardContent } from "./lib/invoice-proof-cards.mjs";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");

const hardErrors = [];
const notes = [];

function fail(msg) {
  hardErrors.push(msg);
  console.error(`  [FAIL] ${msg}`);
}
function pass(msg) {
  console.log(`  [OK]   ${msg}`);
}
function note(msg) {
  notes.push(msg);
  console.log(`  [NOTE] ${msg}`);
}

async function dims(filePath) {
  const meta = await sharp(filePath).metadata();
  return { width: meta.width, height: meta.height };
}

// ---------------------------------------------------------------------------
// 1. Image dimensions: public/product/* and public/og/*
// ---------------------------------------------------------------------------
console.log("\n== 1. Image dimensions ==");

const expectedReceiptSha256 = "1b9a3a57a6273eac2b1e902c855de19ac13b711d5b9551861060b3f18bd0296a";
const receiptPath = "evidence/invoice-capture.json";
const receiptBytes = await readFile(path.join(root, "public", receiptPath));
const receipt = JSON.parse(receiptBytes);

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

if (sha256(receiptBytes) !== expectedReceiptSha256) {
  fail("Invoice receipt does not match the qualified hosted capture");
} else {
  pass("Invoice receipt matches the pinned digest");
}

const captureProvenance = JSON.parse(await readFile(path.join(root, "public/evidence/invoice-capture-provenance.json"), "utf8"));
const { proof, dashboard, relationship } = captureProvenance;
if (proof.receiptSha256 !== expectedReceiptSha256 ||
    proof.revision !== receipt.proofRevision ||
    proof.runId !== receipt.hostedRun.id || proof.attempt !== receipt.hostedRun.attempt ||
    dashboard.sha256 !== receipt.screenshot.sha256 ||
    dashboard.assertion !== "authenticated_dashboard_capture" ||
    dashboard.visibleTextCheck !== "pass" ||
    receipt.checks[dashboard.assertion] !== "pass" ||
    dashboard.program !== "invoice-capture/dashboard.mjs" ||
    dashboard.url !== "http://127.0.0.1:52001/changes" ||
    relationship.relation !== "calls" ||
    relationship.assertion !== "authenticated_exact_edge_and_evidence" ||
    receipt.checks[relationship.assertion] !== "pass") {
  fail("Invoice capture provenance does not bind the reviewed screenshot and graph checks");
} else {
  pass("Invoice capture provenance binds both recorded checks to the pinned receipt");
}

const pictures = [
  {
    source: "src/app/page.tsx",
    asset: "dashboard-risk-summary-detail",
    alt: "Ledgerful Change Evidence showing the modified invoice file and one unchanged resolved dependency",
    width: 974,
    height: 560,
    hashes: {
      avif: "0d68c132e822396b7a9905a6a8f582a1ddf493ad2a987a754d854e839b658122",
      webp: "a554d49c47727c9d39e60355504ed45d5eea8693f4d04ab925370e22aeb8ec74",
    },
  },
  {
    source: "src/components/hero-proof.tsx",
    asset: "dashboard-risk-summary",
    alt: "Ledgerful Changes page with the selected invoice revision, its first-parent comparison, and separate dry-run and executed attempts",
    width: 1440,
    height: 2640,
    hashes: {
      avif: "c4f24de0141a4521dd8da3b8a27c51f547025a2f59f555034b5f9ce1d45897e5",
      webp: "668ed21172cd306b6d65e931fd5285375f9baea1d2c2dc9d5bc9db54609c4f33",
    },
  },
];

const { left, top, right, bottom } = dashboard.sourceBox;
const [detail, full] = pictures;
if (![left, top, right, bottom].every(Number.isInteger) ||
    left < 0 || top < 0 || right > full.width || bottom > full.height ||
    right - left !== detail.width || bottom - top !== detail.height ||
    dashboard.width !== full.width || dashboard.height !== full.height) {
  fail("Invoice detail crop does not match the source image coordinates");
}

for (const { source: relativePath, asset, alt, width, height } of pictures) {
  const expectedCapture = `/product/${asset}`;
  const source = await readFile(path.join(root, relativePath), "utf8");
  const matches = [...source.matchAll(/<picture\b[^>]*>[\s\S]*?<\/picture>/g)]
    .map((match) => match[0])
    .filter((picture) => picture.includes(expectedCapture));
  if (matches.length !== 1) {
    fail(`${relativePath}: expected exactly one dashboard-capture picture`);
    continue;
  }
  const [picture] = matches;
  const sourceTags = [...picture.matchAll(/<source\b[^>]*\/>/g)].map((match) => match[0]);
  const imageTags = [...picture.matchAll(/<img\b[^>]*\/>/g)].map((match) => match[0]);
  const attr = (tag, name) => tag.match(new RegExp(String.raw`\b${name}="([^"]*)"`))?.[1];
  const ordered = sourceTags.length === 2 &&
    attr(sourceTags[0], "srcSet") === `${expectedCapture}.avif` &&
    attr(sourceTags[0], "type") === "image/avif" &&
    attr(sourceTags[1], "srcSet") === `${expectedCapture}.webp` &&
    attr(sourceTags[1], "type") === "image/webp";
  if (!ordered) fail(`${relativePath}: dashboard picture must offer AVIF then WebP`);
  else pass(`${relativePath}: dashboard picture offers AVIF then WebP`);

  if (imageTags.length !== 1 || /<Image\b/.test(picture)) {
    fail(`${relativePath}: expected exactly one native image fallback`);
    continue;
  }
  const [image] = imageTags;
  const hasDimension = (name, value) => new RegExp(String.raw`\b${name}=\{${value}\}`).test(image);
  if (attr(image, "src") !== `${expectedCapture}.webp` || attr(image, "alt") !== alt ||
      attr(image, "loading") !== "lazy" || attr(image, "decoding") !== "async" ||
      attr(image, "className") !== "evidence-frame-media" ||
      !hasDimension("width", width) || !hasDimension("height", height) ||
      /\bstyle\s*=|\{\s*\.\.\./.test(picture)) {
    fail(`${relativePath}: image fallback source, alt, dimensions, loading, class or inline style contract changed`);
  } else {
    pass(`${relativePath}: native fallback retains the capture, descriptive alt, dimensions and lazy loading`);
  }
}

const KNOWN_PRODUCT_FILES = new Set();
for (const { asset, width, height, hashes } of pictures) {
  for (const [ext, expectedHash] of Object.entries(hashes)) {
    const filename = `${asset}.${ext}`;
    KNOWN_PRODUCT_FILES.add(filename);
    const file = path.join(root, "public/product", filename);
    if (!existsSync(file)) {
      fail(`Missing expected asset: ${path.relative(root, file)}`);
      continue;
    }
    if (sha256(await readFile(file)) !== expectedHash) {
      fail(`${filename}: bytes differ from the qualified dashboard derivative`);
      continue;
    }
    const actual = await dims(file);
    if (actual.width !== width || actual.height !== height) {
      fail(`${filename}: expected ${width}x${height}, got ${actual.width}x${actual.height}`);
    } else {
      pass(`${filename}: qualified derivative at ${width}x${height}`);
    }
  }
}

const productDir = path.join(root, "public/product");
if (existsSync(productDir)) {
  const productFiles = await readdir(productDir);
  for (const f of productFiles) {
    if (!KNOWN_PRODUCT_FILES.has(f)) {
      note(`public/product/${f} is not one of the four known dashboard-capture assets — not dimension-checked by this script`);
    }
  }
} else {
  fail(`Missing directory: ${path.relative(root, productDir)}`);
}

// Every file in public/og/ must be exactly 1200x630, regardless of name.
const ogDir = path.join(root, "public/og");
if (existsSync(ogDir)) {
  const ogFiles = (await readdir(ogDir)).filter((f) => f.toLowerCase().endsWith(".png"));
  if (ogFiles.length === 0) {
    fail(`No .png files found in ${path.relative(root, ogDir)}`);
  }
  for (const f of ogFiles) {
    const p = path.join(ogDir, f);
    const { width, height } = await dims(p);
    if (width === 1200 && height === 630) {
      pass(`og/${f} is 1200x630`);
    } else {
      fail(`og/${f} is ${width}x${height}, expected exactly 1200x630`);
    }
  }
} else {
  fail(`Missing directory: ${path.relative(root, ogDir)}`);
}

// ---------------------------------------------------------------------------
// 5. SOC2 sample cryptographic verification (the most important regression
//    guard in this script — a future edit under sample-soc2/ that breaks the
//    signature must fail loudly, not silently).
// ---------------------------------------------------------------------------
console.log("\n== 5. SOC2 sample cryptographic verification ==");

const soc2Dir = path.join(root, "public/evidence/sample-soc2");
const soc2Zip = path.join(soc2Dir, "ledgerful-soc2-evidence-sample.zip");
const soc2Verifier = path.join(soc2Dir, "verify-soc2-sample.mjs");

if (!existsSync(soc2Zip) || !existsSync(soc2Verifier)) {
  fail(`Missing SOC2 sample zip and/or verifier script under ${path.relative(root, soc2Dir)}`);
} else {
  const historicalSha256 = "b682e0570f322dcd91ea3ee0db6487cceeeb8d7152d986852291bb9b70da3edc";
  if (sha256(await readFile(soc2Zip)) !== historicalSha256) {
    fail("The historical SOC2 sample ZIP was modified");
  }
  const result = spawnSync(process.execPath, [soc2Verifier, soc2Zip], { encoding: "utf8" });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  const printedValid = /^VALID:/m.test(output);
  const printedInvalid = /^INVALID:/m.test(output);

  if (result.status === 0 && printedValid && !printedInvalid) {
    pass("ledgerful-soc2-evidence-sample.zip verified VALID (file hashes + Ed25519 manifest.sig) via verify-soc2-sample.mjs");
  } else {
    fail(
      `ledgerful-soc2-evidence-sample.zip FAILED cryptographic verification (verifier exit code ${result.status}). This is a regression — a change under sample-soc2/ broke the signature or hashes. Verifier output:\n${output}`,
    );
  }
}

// ---------------------------------------------------------------------------
// 6. SOC2 sample honesty disclaimer in index.md
// ---------------------------------------------------------------------------
console.log("\n== 6. SOC2 sample honesty disclaimer ==");

const indexMdPath = path.join(soc2Dir, "index.md");
if (!existsSync(indexMdPath)) {
  fail(`Missing ${path.relative(root, indexMdPath)}`);
} else {
  const indexMd = await readFile(indexMdPath, "utf8");
  if (/not a certified SOC\s*2/i.test(indexMd)) {
    pass("sample-soc2/index.md contains the 'not a certified SOC 2' honesty disclaimer");
  } else {
    fail(
      "sample-soc2/index.md no longer contains 'not a certified SOC 2' (or equivalent) — the honesty disclaimer language appears to have been loosened or removed",
    );
  }
}

// ---------------------------------------------------------------------------
// 6b. Truth-gate coverage for sample-soc2/index.md (this repo's existing
// check-docs-truth.mjs only inspects rendered route HTML, e.g. /docs/
// compliance — it never scans static public/**/*.md, so a false claim here
// would otherwise ship undetected). Cross-model review (opencode/glm-5.2)
// found this gate was missing after a false `ledgerful compliance export`
// CLI claim (that subcommand does not exist; SOC2 export is dashboard/API-
// only) slipped into an earlier draft of index.md. Guard against regression.
// ---------------------------------------------------------------------------
console.log("\n== 6b. sample-soc2/index.md truth-gate coverage ==");

if (existsSync(indexMdPath)) {
  const indexMd = await readFile(indexMdPath, "utf8");
  if (/ledgerful compliance export/i.test(indexMd)) {
    fail(
      "sample-soc2/index.md contains 'ledgerful compliance export' — this CLI subcommand does not exist (verified against the shipped ledgerful binary; SOC2 export is a dashboard/API-only feature via GET /api/compliance/export). Same false claim check-docs-truth.mjs Assert 12 enforces for /docs/compliance.",
    );
  } else {
    pass("sample-soc2/index.md does not claim a nonexistent 'ledgerful compliance export' CLI command");
  }

  if (/out-of-band/i.test(indexMd) && /manifest\.pub/i.test(indexMd)) {
    pass("sample-soc2/index.md includes an out-of-band manifest.pub trust-model warning");
  } else {
    fail(
      "sample-soc2/index.md is missing the out-of-band manifest.pub trust-model warning (the in-zip verifying key cannot self-authenticate — see /docs/compliance for the equivalent warning on a real export). Without it, the page overstates what the offline hash/signature check alone proves.",
    );
  }
}

// ---------------------------------------------------------------------------
// 7. CLI projections and social cards use the same qualified receipt.
// ---------------------------------------------------------------------------
console.log("\n== 7. Invoice capture parity ==");

const { terminal } = receipt;
const findings = terminal.doctor.findings;
const health = terminal.verifyHealth;
const projections = {
  version: [terminal.version],
  doctor: [
    `Blocking findings = ${findings.block}`,
    `Warnings = ${findings.warn}`,
    `Informational findings = ${findings.info}`,
  ],
  "verify-health": [
    `Health check OK = ${health.ok}`,
    `Ledger clean = ${health.clean}`,
    `Unaudited count = ${health.unauditedCount}`,
  ],
};
const projectionHeading = `Selected values from hosted invoice capture ${receipt.release.tag} · run ${receipt.hostedRun.id}`;
for (const [name, lines] of Object.entries(projections)) {
  const command = receipt.commands[name];
  const expected = [projectionHeading, [command.command, ...command.args].join(" "), "", ...lines, ""].join("\n");
  const file = path.join(root, "public/evidence", `${name}.txt`);
  if (await readFile(file, "utf8") !== expected) {
    fail(`${name}.txt: projection drifted from the hosted invoice receipt`);
  } else {
    pass(`${name}.txt: selected values match the hosted invoice receipt`);
  }
}

const provenance = JSON.parse(await readFile(path.join(root, "public/evidence/invoice-og.json"), "utf8"));
const detailImage = pictures[0];
if (provenance.receipt.path !== receiptPath ||
    provenance.receipt.sha256 !== expectedReceiptSha256 ||
    provenance.dashboard.path !== `product/${detailImage.asset}.avif` ||
    provenance.dashboard.sha256 !== detailImage.hashes.avif ||
    provenance.dashboard.sourceSha256 !== receipt.screenshot.sha256 ||
    provenance.releaseTag !== receipt.release.tag) {
  fail("Social cards cite a different invoice capture or dashboard crop");
}
const { cards, ...expectedCopy } = await readInvoiceCardContent(root, receipt);
if (Object.entries(expectedCopy).some(([key, value]) => provenance[key] !== value)) {
  fail("Social card command, outcome or caption does not match the capture receipt");
}
const expectedCards = cards.map(({ filename }) => filename).sort();
if (JSON.stringify(provenance.cards.map(({ filename }) => filename).sort()) !== JSON.stringify(expectedCards) ||
    JSON.stringify((await readdir(ogDir)).filter((name) => name.endsWith(".png")).sort()) !== JSON.stringify(expectedCards)) {
  fail("Social card PNGs and provenance must match the five route cards");
}
for (const expected of cards) {
  const { filename } = expected;
  const card = provenance.cards.find((entry) => entry.filename === filename);
  const bytes = await readFile(path.join(ogDir, filename));
  if (Object.entries(expected).some(([key, value]) => card?.[key] !== value)) {
    fail(`${filename}: social card copy or citations differ from the page sources`);
  } else if (sha256(bytes) !== card.sha256) {
    fail(`${filename}: social card bytes differ from generation provenance`);
  } else {
    pass(`${filename}: verified image digest and sourced social card copy`);
  }
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
console.log("\n===================================================");
if (hardErrors.length > 0) {
  console.error(`FAILED: ${hardErrors.length} hard error(s), ${notes.length} note(s).`);
  process.exit(1);
} else {
  console.log(`PASSED: 0 hard errors, ${notes.length} note(s).`);
  process.exit(0);
}
