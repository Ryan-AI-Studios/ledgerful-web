// check-proof-assets.mjs
//
// Static, no-server truth check for the proof assets:
// the native picture contracts on the homepage,
// v2 hosted-capture raw-file parity, derivative digests, displayed-line
// verbatim excerpts, OG card copy/crop provenance, and the signed SOC2 sample.
// Section 8 keeps generated illustrations separate from every capture.
// Browser checks supplement these source and file checks with rendered behavior.
//
// Informational notes do not affect the exit code.

import sharp from "sharp";
import { readInvoiceCardContent } from "./lib/invoice-proof-cards.mjs";
import {
  CAPTURE_RUN,
  PRODUCT_DERIVATIVES,
  PRODUCT_DERIVATIVE_DIGESTS,
  RAW_FILE_DIGESTS,
  collectDisplayedExhibitLines,
  deriveScanImpactReceiptLines,
  deriveScanImpactSummary,
  deriveVerificationHealthLines,
  deriveVerificationPanelLines,
  loadCapturedEvidence,
  readCaptureLines,
  readCaptureLinesSources,
  receiptCommand,
  sha256,
  textLines,
  verifyDerivedScanImpactSummary,
  verifyNoBoxDrawing,
  verifyScanImpactSelection,
  verifyVerbatimExcerpt,
} from "./lib/capture-evidence.mjs";
import { buildCaptureLines } from "./generate-capture-lines.mjs";
import { verifyIllustrations } from "./lib/illustration-assets.mjs";
import {
  loadLaunchFacts,
  verifyExhibitCurrency,
  verifySocialCardFreshness,
} from "./lib/exhibit-currency.mjs";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const withoutTestFixtures = process.argv.includes("--without-test-fixtures");
const rootArgument = process.argv.slice(2).find((arg) => arg !== "--without-test-fixtures");
const root = rootArgument ? path.resolve(rootArgument) : path.join(__dirname, "..");
if (withoutTestFixtures && existsSync(path.join(root, "tests"))) {
  console.error("--without-test-fixtures is only for a tree without tests/.");
  process.exit(1);
}

const hardErrors = [];
const notes = [];

function fail(msg) {
  hardErrors.push(msg);
  console.error(`  [FAIL] ${msg}`);
}
function pass(msg) {
  console.log(`  [OK]   ${msg}`);
}

async function dims(filePath) {
  const meta = await sharp(filePath).metadata();
  return { width: meta.width, height: meta.height };
}

function failIf(errors, label) {
  if (errors.length > 0) {
    for (const error of errors) fail(error);
    return false;
  }
  pass(label);
  return true;
}

// ---------------------------------------------------------------------------
// 1. Raw v2 capture files, provenance, derivative images, and picture contracts
// ---------------------------------------------------------------------------
console.log("\n== 1. Image dimensions and v2 capture provenance ==");

const receiptPath = "evidence/invoice-capture.json";
const receiptBytes = await readFile(path.join(root, "public", receiptPath));
const receipt = JSON.parse(receiptBytes);

if (sha256(receiptBytes) !== RAW_FILE_DIGESTS["invoice-capture.json"]) {
  fail("Invoice receipt does not match the qualified hosted capture v2 digest");
} else {
  pass("Invoice receipt matches the pinned v2 digest");
}

if (receipt.schemaVersion !== 2 ||
    receipt.kind !== "generated-invoice-capture-v2" ||
    receipt.release?.tag !== "v0.2.27" ||
    receipt.hostedRun?.id !== CAPTURE_RUN.runId ||
    receipt.hostedRun?.attempt !== CAPTURE_RUN.attempt ||
    receipt.proofRevision !== CAPTURE_RUN.commit) {
  fail("Invoice receipt is not the qualified v2 hosted capture");
} else {
  pass("Invoice receipt is the qualified v2 hosted capture");
}

const captureProvenance = JSON.parse(
  await readFile(path.join(root, "public/evidence/invoice-capture-provenance.json"), "utf8"),
);
const provenanceErrors = [];
if (captureProvenance.schemaVersion !== 2 ||
    captureProvenance.release?.tag !== receipt.release.tag ||
    captureProvenance.observedAt !== receipt.observedAt ||
    captureProvenance.hostedRun?.repository !== CAPTURE_RUN.repository ||
    captureProvenance.hostedRun?.runId !== CAPTURE_RUN.runId ||
    captureProvenance.hostedRun?.attempt !== CAPTURE_RUN.attempt ||
    captureProvenance.hostedRun?.branch !== CAPTURE_RUN.branch ||
    captureProvenance.hostedRun?.commit !== CAPTURE_RUN.commit ||
    captureProvenance.hostedRun?.proofRevision !== CAPTURE_RUN.commit ||
    captureProvenance.hostedRun?.artifactSha256 !== CAPTURE_RUN.artifactSha256 ||
    captureProvenance.hostedRun?.url !==
      `https://github.com/${CAPTURE_RUN.repository}/actions/runs/${CAPTURE_RUN.runId}` ||
    captureProvenance.receipt?.path !== receiptPath ||
    captureProvenance.receipt?.sha256 !== RAW_FILE_DIGESTS["invoice-capture.json"] ||
    captureProvenance.receipt?.size !== receiptBytes.length) {
  provenanceErrors.push("Invoice capture v2 provenance header does not bind the hosted run, commit, branch, artifact digest and receipt");
}

const expectedRawFiles = [
  ["evidence/invoice-capture.json", "receipt.json", null],
  ["evidence/scan-impact.txt", "scan-impact.txt", receipt.rawFiles?.["scan-impact.txt"]],
  ["evidence/verify-executed.json", "verify-executed.json", receipt.rawFiles?.["verify-executed.json"]],
  ["evidence/verify-health.json", "verify-health.json", receipt.rawFiles?.["verify-health.json"]],
  ["evidence/doctor.txt", "doctor.txt", receipt.rawFiles?.["doctor.txt"]],
  ["evidence/version.txt", "version.txt", receipt.rawFiles?.["version.txt"]],
  ["evidence/dashboard-hotspots.png", "dashboard-hotspots.png", receipt.dashboard?.screenshots?.hotspots],
  ["evidence/dashboard-changes.png", "dashboard-changes.png", receipt.dashboard?.screenshots?.changes],
  ["evidence/dashboard-dependency.png", "dashboard-dependency.png", receipt.dashboard?.screenshots?.dependency],
];
for (const [publicPath, artifactFile, receiptEntry] of expectedRawFiles) {
  const bytes = await readFile(path.join(root, "public", publicPath));
  const digest = sha256(bytes);
  const basename = path.basename(publicPath);
  if (digest !== RAW_FILE_DIGESTS[basename]) {
    provenanceErrors.push(`${publicPath}: copied raw file digest differs from pinned v2 artifact`);
  }
  if (artifactFile === "receipt.json") {
    if (receipt.rawFiles?.[artifactFile] !== undefined) {
      provenanceErrors.push(`${publicPath}: receipt must not list itself in receipt.rawFiles`);
    }
  } else if (!receiptEntry || receiptEntry.sha256 !== digest || receiptEntry.size !== bytes.length) {
    provenanceErrors.push(`${publicPath}: copied raw file does not match receipt entry ${artifactFile}`);
  }
  const recorded = captureProvenance.files?.find((entry) => entry.path === publicPath);
  if (!recorded || recorded.artifactFile !== artifactFile ||
      recorded.sha256 !== digest || recorded.size !== bytes.length) {
    provenanceErrors.push(`${publicPath}: provenance.files entry is missing or does not match the copied raw file`);
  }
}
if (captureProvenance.files?.length !== expectedRawFiles.length) {
  provenanceErrors.push("provenance.files must record every copied raw capture file");
}
failIf(provenanceErrors, "Invoice capture v2 provenance binds raw files, hosted run, commit, branch, and artifact digest");

const pictures = [
  {
    source: "src/app/page.tsx",
    asset: "dashboard-change-evidence",
    alt: "Ledgerful Change Evidence showing the selected revision, first-parent baseline and changed files for the sample invoice-service repo",
    width: 2880,
    height: 1800,
  },
  {
    source: "src/app/page.tsx",
    asset: "dashboard-dependency-changes",
    alt: "Ledgerful Change Evidence dependency changes showing the added call from src/invoice.ts to src/discount.ts and more calls from tests/invoice.test.ts to src/invoice.ts for the sample invoice-service repo",
    width: 1880,
    height: 1034,
  },
];

for (const { source: relativePath, asset, alt, width, height } of pictures) {
  const expectedCapture = `/product/${asset}`;
  const source = await readFile(path.join(root, relativePath), "utf8");
  const matches = [...source.matchAll(/<picture\b[^>]*>[\s\S]*?<\/picture>/g)]
    .map((match) => match[0])
    .filter((picture) => picture.includes(expectedCapture));
  if (matches.length !== 1) {
    fail(`${relativePath}: expected exactly one ${asset} picture`);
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
  if (!ordered) fail(`${relativePath}: ${asset} picture must offer AVIF then WebP`);
  else pass(`${relativePath}: ${asset} picture offers AVIF then WebP`);

  if (imageTags.length !== 1 || /<Image\b/.test(picture)) {
    fail(`${relativePath}: expected exactly one native image fallback for ${asset}`);
    continue;
  }
  const [image] = imageTags;
  const hasDimension = (name, value) => new RegExp(String.raw`\b${name}=\{${value}\}`).test(image);
  if (attr(image, "src") !== `${expectedCapture}.webp` || attr(image, "alt") !== alt ||
      attr(image, "loading") !== "lazy" || attr(image, "decoding") !== "async" ||
      attr(image, "className") !== "evidence-frame-media" ||
      !hasDimension("width", width) || !hasDimension("height", height) ||
      /\bstyle\s*=|\{\s*\.\.\./.test(picture)) {
    fail(`${relativePath}: ${asset} image fallback source, alt, dimensions, loading, class or inline style contract changed`);
  } else {
    pass(`${relativePath}: ${asset} native fallback retains the capture, descriptive alt, dimensions and lazy loading`);
  }
}

const KNOWN_PRODUCT_FILES = new Set();
const derivativeProvenanceErrors = [];
for (const item of PRODUCT_DERIVATIVES) {
  for (const format of ["avif", "webp"]) {
    const filename = `${item.asset}.${format}`;
    KNOWN_PRODUCT_FILES.add(filename);
    const file = path.join(root, "public/product", filename);
    if (!existsSync(file)) {
      derivativeProvenanceErrors.push(`Missing expected asset: ${path.relative(root, file)}`);
      continue;
    }
    const bytes = await readFile(file);
    const digest = sha256(bytes);
    if (digest !== PRODUCT_DERIVATIVE_DIGESTS[filename]) {
      derivativeProvenanceErrors.push(`${filename}: bytes differ from the pinned derivative digest`);
    }
    const actual = await dims(file);
    if (actual.width !== item.width || actual.height !== item.height) {
      derivativeProvenanceErrors.push(`${filename}: expected ${item.width}x${item.height}, got ${actual.width}x${actual.height}`);
    }
    const recorded = captureProvenance.derivatives?.find((entry) => entry.path === `product/${filename}`);
    if (!recorded ||
        recorded.asset !== item.asset ||
        recorded.format !== format ||
        recorded.sha256 !== digest ||
        recorded.size !== bytes.length ||
        recorded.width !== item.width ||
        recorded.height !== item.height ||
        recorded.source !== `evidence/${item.source}` ||
        recorded.sourceSha256 !== RAW_FILE_DIGESTS[item.source] ||
        recorded.encoder?.format !== format ||
        recorded.encoder?.quality !== item.encoders[format].quality ||
        recorded.encoder?.effort !== item.encoders[format].effort) {
      derivativeProvenanceErrors.push(`${filename}: derivative provenance does not match its recorded digest, dimensions, source and encoder settings`);
    }
  }
}
if (captureProvenance.derivatives?.length !== PRODUCT_DERIVATIVES.length * 2) {
  derivativeProvenanceErrors.push("provenance.derivatives must record exactly the six product derivatives");
}
failIf(derivativeProvenanceErrors, "Product dashboard derivatives match recorded v2 digests, dimensions and sharp settings");

const productDir = path.join(root, "public/product");
if (existsSync(productDir)) {
  const productFiles = await readdir(productDir);
  for (const f of productFiles) {
    if (!KNOWN_PRODUCT_FILES.has(f)) {
      fail(`public/product/${f} is not one of the six v2 dashboard-capture derivatives`);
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
  } else {
    pass("Historical July 2026 SOC2 sample ZIP is byte-identical to the pinned digest");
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
// 7. v2 capture text exhibits, generated lines, and social cards.
// ---------------------------------------------------------------------------
console.log("\n== 7. Hosted invoice capture v2 exhibit parity ==");

const captureLines = await readCaptureLines(root);
const sourceTexts = await readCaptureLinesSources(root);
const expectedCaptureLines = await buildCaptureLines(root);
const linesErrors = [];
if (JSON.stringify(captureLines) !== JSON.stringify(expectedCaptureLines)) {
  linesErrors.push("capture-lines.json drifted from the raw text files; run node scripts/generate-capture-lines.mjs");
}
linesErrors.push(...verifyVerbatimExcerpt(captureLines.version, sourceTexts.versionText, "capture-lines.version"));
linesErrors.push(...verifyVerbatimExcerpt(captureLines.doctor, sourceTexts.doctorText, "capture-lines.doctor"));
linesErrors.push(...verifyVerbatimExcerpt(captureLines.scanImpact, sourceTexts.scanImpactText, "capture-lines.scanImpact"));
linesErrors.push(...verifyScanImpactSelection(captureLines.scanImpact));
linesErrors.push(...verifyNoBoxDrawing(captureLines.version, "capture-lines.version"));
linesErrors.push(...verifyNoBoxDrawing(captureLines.doctor, "capture-lines.doctor"));
linesErrors.push(...verifyNoBoxDrawing(captureLines.scanImpact, "capture-lines.scanImpact"));
failIf(linesErrors, "capture-lines.json matches the raw text files, every line is a verbatim excerpt, scanImpact uses the curated plain-text selection, and no displayed line contains box-drawing characters");

const verifyExecuted = JSON.parse(
  await readFile(path.join(root, "public/evidence/verify-executed.json"), "utf8"),
);
const verifyHealth = JSON.parse(
  await readFile(path.join(root, "public/evidence/verify-health.json"), "utf8"),
);
const verifyHealthText = await readFile(path.join(root, "public/evidence/verify-health.json"), "utf8");

let evidenceModule;
const exhibitErrors = [];
try {
  evidenceModule = await loadCapturedEvidence(root);
} catch (error) {
  exhibitErrors.push(`Could not load src/components/captured-evidence.ts: ${error.message}`);
}

if (evidenceModule) {
  const {
    capturedEvidence,
    artifactPreviews,
    captureTag,
    captureDate,
    captureReceiptUrl,
    captureRunUrl,
  } = evidenceModule;

  if (captureTag !== captureProvenance.release.tag) {
    exhibitErrors.push("captureTag must come from the v2 provenance JSON release tag");
  }
  const expectedDate = new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(captureProvenance.observedAt)) + " UTC";
  if (captureDate !== expectedDate) {
    exhibitErrors.push("captureDate must come from the v2 provenance JSON observedAt");
  }
  if (captureRunUrl !== captureProvenance.hostedRun.url) {
    exhibitErrors.push("captureRunUrl must come from the v2 provenance JSON hostedRun.url");
  }
  if (captureReceiptUrl !== "/evidence/invoice-capture.json") {
    exhibitErrors.push("captureReceiptUrl must link the copied raw receipt");
  }

  exhibitErrors.push(...verifyVerbatimExcerpt(capturedEvidence.version.lines, sourceTexts.versionText, "capturedEvidence.version"));
  exhibitErrors.push(...verifyVerbatimExcerpt(capturedEvidence.doctor.lines, sourceTexts.doctorText, "capturedEvidence.doctor"));
  const scanImpactSummary = artifactPreviews.scanImpact.summary;
  const scanImpactExcerpt = artifactPreviews.scanImpact.excerpt;
  exhibitErrors.push(...verifyVerbatimExcerpt(scanImpactExcerpt.lines, sourceTexts.scanImpactText, "artifactPreviews.scanImpact.excerpt"));
  exhibitErrors.push(...verifyScanImpactSelection(scanImpactExcerpt.lines));
  if (scanImpactSummary.label !== "Summary values from the capture receipt" ||
      scanImpactExcerpt.label !== "Excerpt of the command output") {
    exhibitErrors.push("scan impact panel must label the derived and verbatim blocks distinctly");
  }
  if (JSON.stringify(scanImpactSummary.lines) !==
      JSON.stringify(deriveScanImpactReceiptLines(receipt.scanImpact))) {
    exhibitErrors.push("scan impact summary lines do not derive from invoice-capture.json scanImpact");
  }
  exhibitErrors.push(...verifyDerivedScanImpactSummary(scanImpactSummary.lines, receipt.scanImpact, sourceTexts.scanImpactText));

  if (JSON.stringify(capturedEvidence.version.lines) !== JSON.stringify(captureLines.version)) {
    exhibitErrors.push("version panel lines differ from capture-lines.json");
  }
  if (JSON.stringify(capturedEvidence.doctor.lines) !== JSON.stringify(captureLines.doctor)) {
    exhibitErrors.push("doctor panel lines differ from capture-lines.json");
  }
  if (JSON.stringify(scanImpactExcerpt.lines) !== JSON.stringify(captureLines.scanImpact)) {
    exhibitErrors.push("scan impact excerpt lines differ from capture-lines.json");
  }
  for (const { label, lines } of collectDisplayedExhibitLines(capturedEvidence, artifactPreviews)) {
    exhibitErrors.push(...verifyNoBoxDrawing(lines, label));
  }

  const expectedHealthLines = deriveVerificationHealthLines(verifyHealth);
  if (JSON.stringify(capturedEvidence.verifyHealth.lines) !== JSON.stringify(expectedHealthLines)) {
    exhibitErrors.push("verify --health --json panel lines do not derive from verify-health.json");
  }
  exhibitErrors.push(...verifyVerbatimExcerpt(capturedEvidence.verifyHealth.lines, verifyHealthText, "capturedEvidence.verifyHealth"));
  if (capturedEvidence.verifyHealth.lines[0] !== "{" ||
      capturedEvidence.verifyHealth.lines.at(-1) !== "}" ||
      capturedEvidence.verifyHealth.lines.filter((line) => line === "…").length !== 3) {
    exhibitErrors.push("verify health panel must wrap the selected fields in verbatim { } lines with … omission markers");
  }
  if (verifyHealth.ok !== true || verifyHealth.ledger?.clean !== true || verifyHealth.ledger?.stalePending !== false || verifyHealth.ledger?.noImpactReport !== false) {
    exhibitErrors.push("verify-health.json no longer shows the clean v2 verification health shape");
  }
  const scanCaption = `${artifactPreviews.scanImpact.caption} ${artifactPreviews.scanImpact.sourceLabel}`;
  if (artifactPreviews.scanImpact.sourceLabel !== receiptCommand(receipt, "scan-impact")) {
    exhibitErrors.push("scan impact source label is not the exact receipt command");
  }
  if (!scanCaption.includes("one commit under review")) {
    exhibitErrors.push("scan impact caption must say 'one commit under review'");
  }
  if (scanCaption.toLowerCase().includes("cargo")) {
    exhibitErrors.push("scan impact caption must not mention cargo");
  }

  const expectedVerificationLines = deriveVerificationPanelLines(verifyExecuted);
  if (JSON.stringify(artifactPreviews.verificationPlan.lines) !== JSON.stringify(expectedVerificationLines)) {
    exhibitErrors.push("verification panel lines do not derive from verify-executed.json");
  }
  const verificationText = `${artifactPreviews.verificationPlan.caption} ${artifactPreviews.verificationPlan.sourceLabel} ${artifactPreviews.verificationPlan.lines.join("\n")}`;
  if (!verificationText.includes("planned by Ledgerful's verification policy")) {
    exhibitErrors.push("verification panel must say 'planned by Ledgerful's verification policy'");
  }
  if (/\bunknown\b/i.test(verificationText) || /\bkind\b/i.test(verificationText)) {
    exhibitErrors.push("verification panel must not display kind/unknown fields");
  }
  if (/cargo/i.test(verificationText)) {
    exhibitErrors.push("verification panel must not mention cargo");
  }
  if (verifyExecuted.executionAssurance?.plannedSteps !== 4 ||
      verifyExecuted.executionAssurance?.recordedSteps !== 4 ||
      verifyExecuted.executionAssurance?.passedSteps !== 4 ||
      verifyExecuted.executionAssurance?.failedSteps !== 0 ||
      verifyExecuted.steps?.length !== 4 ||
      verifyExecuted.steps.some((step) => step.status !== "pass" || step.exitCode !== 0)) {
    exhibitErrors.push("verify-executed.json no longer records four planned and passed commands");
  }
  for (const step of verifyExecuted.steps ?? []) {
    const line = artifactPreviews.verificationPlan.lines.find((entry) => entry.startsWith(`${step.command} · exit `));
    if (!line || !line.includes(`exit ${step.exitCode}`) || !line.includes(step.status)) {
      exhibitErrors.push(`verification panel is missing command/exit line for ${step.command}`);
    }
  }
  if (artifactPreviews.verificationPlan.sourceLabel !== receiptCommand(receipt, "verify-executed")) {
    exhibitErrors.push("verification panel source label is not the exact receipt command");
  }

  for (const key of ["provenanceRecord", "evidenceExport"]) {
    if (!/July 2026 sample-soc2 export/.test(artifactPreviews[key].caption)) {
      exhibitErrors.push(`${key} preview must stay labelled as the July 2026 sample-soc2 export`);
    }
  }
  if (!capturedEvidence.doctor.command.includes("ledgerful doctor") ||
      capturedEvidence.doctor.command.includes("--json")) {
    exhibitErrors.push("doctor exhibit must be the ledgerful doctor command, not --json");
  }
}
failIf(exhibitErrors, "Captured-evidence exhibits match the raw v2 files (verbatim excerpts, JSON-derived values, labels)");

const ogProvenance = JSON.parse(
  await readFile(path.join(root, "public/evidence/invoice-og.json"), "utf8"),
);
const ogErrors = [];
const { cards, ...expectedCopy } = await readInvoiceCardContent(root, receipt);
const scanSummary = deriveScanImpactSummary(sourceTexts.scanImpactText);
if (ogProvenance.schemaVersion !== 2 ||
    ogProvenance.size?.width !== 1200 || ogProvenance.size?.height !== 630 ||
    ogProvenance.receipt?.path !== receiptPath ||
    ogProvenance.receipt?.sha256 !== RAW_FILE_DIGESTS["invoice-capture.json"]) {
  ogErrors.push("Social card provenance does not cite the v2 receipt or 1200x630 size");
}
const hotspotsBytes = await readFile(path.join(root, "public/evidence/dashboard-hotspots.png"));
const hotspotsMeta = await sharp(hotspotsBytes).metadata();
if (ogProvenance.dashboard?.sourcePath !== "evidence/dashboard-hotspots.png" ||
    ogProvenance.dashboard?.sourceSha256 !== RAW_FILE_DIGESTS["dashboard-hotspots.png"] ||
    ogProvenance.dashboard?.sourceWidth !== hotspotsMeta.width ||
    ogProvenance.dashboard?.sourceHeight !== hotspotsMeta.height) {
  ogErrors.push("Social cards do not cite the genuine dashboard-hotspots.png screenshot");
}
const crop = ogProvenance.dashboard?.crop;
if (!crop || !["left", "top", "width", "height"].every((key) => Number.isInteger(crop[key])) ||
    crop.left < 0 || crop.top < 0 ||
    crop.left + crop.width > hotspotsMeta.width || crop.top + crop.height > hotspotsMeta.height ||
    ogProvenance.dashboard.previewWidth !== crop.width ||
    ogProvenance.dashboard.previewHeight !== crop.height) {
  ogErrors.push("Social card hotspot crop is missing or out of bounds");
} else {
  const cropBuffer = await sharp(hotspotsBytes).extract(crop).png().toBuffer();
  if (sha256(cropBuffer) !== ogProvenance.dashboard.previewSha256) {
    ogErrors.push("Social card hotspot crop preview digest differs from the genuine screenshot crop");
  }
}
if (Object.entries(expectedCopy).some(([key, value]) => ogProvenance[key] !== value)) {
  ogErrors.push("Social card command, result, caption or copy does not match the capture files");
}
if (ogProvenance.command !== receiptCommand(receipt, "scan-impact") ||
    ogProvenance.commandLabel !== scanSummary.label ||
    ogProvenance.releaseTag !== captureProvenance.release.tag) {
  ogErrors.push("Social card command/result/footer values are not derived from the v2 capture files");
}
const installCard = cards.find((card) => card.filename === "install.png");
const doctorLines = textLines(sourceTexts.doctorText);
if (ogProvenance.evidenceCaption !== "Sample invoice-service repo") {
  ogErrors.push("Social card footer caption must be the sample invoice-service repo wording");
}
if (!installCard ||
    installCard.command !== receiptCommand(receipt, "doctor") ||
    installCard.commandLabel !== doctorLines[0] ||
    installCard.commandLabel !== "✓ Doctor: ready for publish env · 7 hint(s)") {
  ogErrors.push("Install social card must show ledgerful doctor with the verbatim first line of doctor.txt");
}
const ogCopyBlob = JSON.stringify({ ...expectedCopy, cards });
if (/cargo/i.test(ogCopyBlob)) {
  ogErrors.push("Social card copy must not mention cargo anywhere");
}
const expectedCards = cards.map(({ filename }) => filename).sort();
const actualOgFiles = (await readdir(ogDir)).filter((name) => name.endsWith(".png")).sort();
if (JSON.stringify(ogProvenance.cards.map(({ filename }) => filename).sort()) !== JSON.stringify(expectedCards) ||
    JSON.stringify(actualOgFiles) !== JSON.stringify(expectedCards)) {
  ogErrors.push("Social card PNGs and provenance must match the five route cards");
}
ogErrors.push(...(await verifySocialCardFreshness(root, { receipt, expectedCards: cards, ogProvenance })));
failIf(ogErrors, "OG social cards verified against hotspot crop, captured values, and generation digests");

// ---------------------------------------------------------------------------
// 7b. Exhibit inventory, displayed capture versions, and release currency.
// ---------------------------------------------------------------------------
console.log("\n== 7b. Exhibit inventory and release currency ==");

const launchFactsModule = await loadLaunchFacts(root);
const hasTestFixtures = !withoutTestFixtures;
if (!hasTestFixtures) console.log("  [SKIP] --without-test-fixtures: retained fixture digests were not checked");
const exhibitCurrencyErrors = await verifyExhibitCurrency(root, {
  launchModule: launchFactsModule,
  requireTestFixtures: hasTestFixtures,
  expectedCards: cards,
  ogProvenance,
});
failIf(
  exhibitCurrencyErrors,
  `Exhibit inventory, displayed capture labels,${hasTestFixtures ? " retained fixture digests," : ""} and release currency are source-bound`,
);

// ---------------------------------------------------------------------------
// 8. Generated illustrations are never evidence.
// ---------------------------------------------------------------------------
console.log("\n== 8. Generated illustrations are never evidence ==");
failIf(await verifyIllustrations(root), "Generated illustrations are separate from captures and match their manifest");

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
