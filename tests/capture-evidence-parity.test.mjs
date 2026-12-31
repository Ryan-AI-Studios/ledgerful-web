import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import {
  CAPTURE_RUN,
  PRODUCT_DERIVATIVES,
  PRODUCT_DERIVATIVE_DIGESTS,
  RAW_FILE_DIGESTS,
  assertVerbatimExcerpt,
  collectDisplayedExhibitLines,
  deriveScanImpactReceiptLines,
  deriveScanImpactSummary,
  deriveVerificationHealthLines,
  deriveVerificationPanelLines,
  loadCapturedEvidence,
  parseScanImpactRawSummary,
  readCaptureLinesSources,
  receiptCommand,
  sha256,
  textLines,
  verifyDerivedScanImpactSummary,
  verifyNoBoxDrawing,
  verifyScanImpactSelection,
  verifyVerbatimExcerpt,
} from "../scripts/lib/capture-evidence.mjs";
import { searchCaptures } from "../src/lib/content/search.ts";
import {
  SEARCH_GUIDE_CAPTURE_VERSION,
  stringProperties,
  verifySearchDisplayedVersions,
} from "../scripts/lib/exhibit-currency.mjs";
import { buildCaptureLines } from "../scripts/generate-capture-lines.mjs";
import { readInvoiceCardContent } from "../scripts/lib/invoice-proof-cards.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const pub = (...parts) => path.join(root, "public", ...parts);
const proofAssetsScript = fileURLToPath(
  new URL("../scripts/check-proof-assets.mjs", import.meta.url),
);
const captureHygieneScript = fileURLToPath(
  new URL("../scripts/check-capture-hygiene.mjs", import.meta.url),
);

async function copyGateRepo() {
  const dir = await mkdtemp(path.join(tmpdir(), "ledgerful-gate-negative-"));
  await cp(path.join(root, "src"), path.join(dir, "src"), { recursive: true });
  await cp(path.join(root, "public"), path.join(dir, "public"), { recursive: true });
  await cp(path.join(root, "scripts"), path.join(dir, "scripts"), { recursive: true });
  await cp(path.join(root, "docs"), path.join(dir, "docs"), { recursive: true });
  return dir;
}

function runCaptureGates(dir) {
  const options = { cwd: dir, encoding: "utf8", maxBuffer: 10 * 1024 * 1024 };
  const hygiene = spawnSync(process.execPath, [captureHygieneScript], options);
  const proofAssets = spawnSync(process.execPath, [proofAssetsScript, dir, "--without-test-fixtures"], options);
  return { hygiene, proofAssets };
}

test("v2 raw capture files are byte-identical to the pinned hosted artifact", async () => {
  for (const [name, expected] of Object.entries(RAW_FILE_DIGESTS)) {
    const bytes = await readFile(pub("evidence", name));
    assert.equal(sha256(bytes), expected, name);
  }
  const provenance = JSON.parse(
    await readFile(pub("evidence", "invoice-capture-provenance.json"), "utf8"),
  );
  assert.equal(provenance.hostedRun.runId, CAPTURE_RUN.runId);
  assert.equal(provenance.hostedRun.branch, CAPTURE_RUN.branch);
  assert.equal(provenance.hostedRun.commit, CAPTURE_RUN.commit);
  assert.equal(provenance.hostedRun.artifactSha256, CAPTURE_RUN.artifactSha256);
  assert.equal(provenance.hostedRun.artifactSha256, "0f1bd89e01c7bbc382b450286b9419291b8151f423446fa1dc736cd49980ee93");
  assert.equal(provenance.release.tag, "v0.2.27");
  assert.equal(provenance.observedAt, "2026-12-29T18:25:32.705Z");
  for (const entry of provenance.files) {
    const bytes = await readFile(pub(...entry.path.split("/")));
    assert.equal(sha256(bytes), entry.sha256, entry.path);
    assert.equal(bytes.length, entry.size, entry.path);
  }
});

test("product dashboard derivatives match their recorded sharp digests and dimensions", async () => {
  const provenance = JSON.parse(
    await readFile(pub("evidence", "invoice-capture-provenance.json"), "utf8"),
  );
  assert.equal(provenance.derivatives.length, PRODUCT_DERIVATIVES.length * 2);
  for (const item of PRODUCT_DERIVATIVES) {
    for (const format of ["avif", "webp"]) {
      const filename = `${item.asset}.${format}`;
      const bytes = await readFile(pub("product", filename));
      assert.equal(sha256(bytes), PRODUCT_DERIVATIVE_DIGESTS[filename], filename);
      const recorded = provenance.derivatives.find(
        (entry) => entry.path === `product/${filename}`,
      );
      assert.ok(recorded, `${filename} recorded`);
      assert.equal(recorded.sha256, sha256(bytes));
      assert.equal(recorded.source, `evidence/${item.source}`);
      assert.equal(recorded.sourceSha256, RAW_FILE_DIGESTS[item.source]);
      assert.equal(recorded.width, item.width);
      assert.equal(recorded.height, item.height);
      assert.equal(recorded.encoder.format, format);
      assert.equal(recorded.encoder.quality, format === "avif" ? 55 : 72);
      assert.equal(recorded.encoder.effort, 6);
      const meta = await sharp(bytes).metadata();
      assert.equal(meta.width, item.width);
      assert.equal(meta.height, item.height);
    }
  }
  // A deliberately wrong expectation (mutated derivative bytes) fails the digest gate.
  const original = await readFile(pub("product", "dashboard-hotspots.webp"));
  const mutated = Buffer.from(original);
  mutated[mutated.length - 1] ^= 0xff;
  assert.notEqual(sha256(mutated), PRODUCT_DERIVATIVE_DIGESTS["dashboard-hotspots.webp"]);
});

test("capture-lines.json agrees with the raw text files and rejects wrong expectations", async () => {
  const checkedIn = JSON.parse(
    await readFile(pub("evidence", "capture-lines.json"), "utf8"),
  );
  const expected = await buildCaptureLines(root);
  assert.deepEqual(checkedIn, expected);
  const sources = await readCaptureLinesSources(root);
  assert.deepEqual(verifyVerbatimExcerpt(checkedIn.version, sources.versionText, "version"), []);
  assert.deepEqual(verifyVerbatimExcerpt(checkedIn.doctor, sources.doctorText, "doctor"), []);
  assert.deepEqual(verifyVerbatimExcerpt(checkedIn.scanImpact, sources.scanImpactText, "scanImpact"), []);
  assert.deepEqual(verifyScanImpactSelection(checkedIn.scanImpact), []);
  assert.equal(checkedIn.scanImpact.length, 15);
  assert.equal(checkedIn.scanImpact.filter((line) => line === "…").length, 2);
  assert.deepEqual(verifyNoBoxDrawing(checkedIn.version, "version"), []);
  assert.deepEqual(verifyNoBoxDrawing(checkedIn.doctor, "doctor"), []);
  assert.deepEqual(verifyNoBoxDrawing(checkedIn.scanImpact, "scanImpact"), []);
  for (const omitted of [
    "pathMode=",
    "temporal coupling(s) excluded",
    "Codebase Hotspots",
    "Depth applied:",
    "Confidence: scipBound=",
    "Test gaps:",
    "OVERALL RISK",
    "Temporal Couplings",
    "Change Impact Analysis",
    "SUCCESS Wrote impact report",
  ]) {
    assert.ok(
      !checkedIn.scanImpact.some((line) => line.includes(omitted)),
      `scanImpact must omit ${omitted}`,
    );
  }

  // Deliberately wrong displayed line must fail.
  const wrongLine = [...checkedIn.version, "ledgerful 0.2.27 (ffffffffffff)"];
  assert.throws(
    () => assertVerbatimExcerpt(wrongLine, sources.versionText, "wrong version"),
    /does not appear verbatim/,
  );
  // Deliberately removing the omission marker between non-contiguous blocks must fail.
  const unmarkedOmission = checkedIn.doctor.filter((line) => line !== "…");
  assert.ok(verifyVerbatimExcerpt(unmarkedOmission, sources.doctorText, "unmarked").length > 0);
  // A wrong scanImpact expectation (unmarked omission or reintroduced debug line) must fail.
  assert.ok(verifyVerbatimExcerpt(checkedIn.scanImpact.filter((line) => line !== "…"), sources.scanImpactText, "unmarked scanImpact").length > 0);
  const expandedScan = [...checkedIn.scanImpact];
  expandedScan.splice(5, 0, "  pathMode=code  demotedTemporal=3  analysisMode=base_ref");
  assert.ok(verifyScanImpactSelection(expandedScan).some((error) => /must omit/.test(error)));
  const missingAnchor = checkedIn.scanImpact.filter((line) => line !== "  - POST /invoices  [express]  (createInvoice)");
  assert.ok(verifyScanImpactSelection(missingAnchor).some((error) => /missing required line/.test(error)));
});

test("no displayed exhibit line contains box-drawing characters, with negative checks", async () => {
  const checkedIn = JSON.parse(
    await readFile(pub("evidence", "capture-lines.json"), "utf8"),
  );
  const evidence = await loadCapturedEvidence(root);
  for (const { label, lines } of collectDisplayedExhibitLines(
    evidence.capturedEvidence,
    evidence.artifactPreviews,
  )) {
    assert.deepEqual(verifyNoBoxDrawing(lines, label), [], label);
  }
  assert.deepEqual(verifyNoBoxDrawing(checkedIn.version, "capture-lines.version"), []);
  assert.deepEqual(verifyNoBoxDrawing(checkedIn.doctor, "capture-lines.doctor"), []);
  assert.deepEqual(verifyNoBoxDrawing(checkedIn.scanImpact, "capture-lines.scanImpact"), []);

  // Deliberately wrong displayed lines containing box-drawing characters must fail.
  const boxy = verifyNoBoxDrawing(["│ OVERALL RISK ┆ HIGH │"], "negative");
  assert.equal(boxy.length, 1);
  assert.match(boxy[0], /box-drawing character \(U\+2500-U\+257F\)/);
  for (const glyph of ["╭", "╮", "╰", "╯", "┆", "╌", "╞", "╪", "╡", "┼", "│", "─"]) {
    assert.ok(
      verifyNoBoxDrawing([`summary ${glyph} line`], "negative-glyph").length > 0,
      glyph,
    );
  }
  assert.ok(
    verifyScanImpactSelection([...checkedIn.scanImpact, "╭──────────────┬──────╮"]).some((error) =>
      /box-drawing/.test(error),
    ),
  );
});

test("receipt-derived scan impact summary equals receipt fields and agrees with raw output", async () => {
  const receipt = JSON.parse(await readFile(pub("evidence", "invoice-capture.json"), "utf8"));
  const sources = await readCaptureLinesSources(root);
  const evidence = await loadCapturedEvidence(root);
  const summary = evidence.artifactPreviews.scanImpact.summary;
  const excerpt = evidence.artifactPreviews.scanImpact.excerpt;

  assert.equal(summary.label, "Summary values from the capture receipt");
  assert.equal(excerpt.label, "Excerpt of the command output");
  assert.deepEqual(summary.lines, [
    "Overall risk: HIGH",
    "Co-change: 87% src/invoice.ts with src/tax.ts",
    "Co-change: 79% tests/invoice.test.ts with src/tax.ts",
  ]);
  assert.deepEqual(summary.lines, deriveScanImpactReceiptLines(receipt.scanImpact));
  assert.deepEqual(
    verifyDerivedScanImpactSummary(summary.lines, receipt.scanImpact, sources.scanImpactText),
    [],
  );
  assert.deepEqual(parseScanImpactRawSummary(sources.scanImpactText), {
    overallRisk: "HIGH",
    couplings: [
      { strength: "87%", fileA: "src/invoice.ts", fileB: "src/tax.ts" },
      { strength: "79%", fileA: "tests/invoice.test.ts", fileB: "src/tax.ts" },
    ],
  });

  // A wrong displayed summary line must fail.
  const wrongLine = summary.lines.map((line) =>
    line === "Overall risk: HIGH" ? "Overall risk: LOW" : line,
  );
  assert.ok(
    verifyDerivedScanImpactSummary(wrongLine, receipt.scanImpact, sources.scanImpactText).some((error) =>
      /do not equal the receipt-derived values/.test(error),
    ),
  );
  // A receipt field that drifts from the raw command output must fail.
  assert.ok(
    verifyDerivedScanImpactSummary(
      summary.lines,
      { ...receipt.scanImpact, overallRisk: "LOW" },
      sources.scanImpactText,
    ).some((error) => /disagrees with raw scan-impact\.txt/.test(error)),
  );
  assert.ok(
    verifyDerivedScanImpactSummary(
      summary.lines.map((line) => line.replace("87%", "88%")),
      { ...receipt.scanImpact, couplings: [{ ...receipt.scanImpact.couplings[0], strength: "88%" }, receipt.scanImpact.couplings[1]] },
      sources.scanImpactText,
    ).some((error) => /coupling values disagree with the raw/.test(error)),
  );
  // A raw output change that the derived block does not follow must fail.
  assert.ok(
    verifyDerivedScanImpactSummary(
      summary.lines,
      receipt.scanImpact,
      sources.scanImpactText.replace("OVERALL RISK ┆ HIGH", "OVERALL RISK ┆ LOW"),
    ).some((error) => /disagrees with raw scan-impact\.txt/.test(error)),
  );
  assert.ok(
    verifyDerivedScanImpactSummary(
      summary.lines,
      receipt.scanImpact,
      sources.scanImpactText.replace("│ 87%      ┆ src/invoice.ts        ┆ src/tax.ts │", "│ 88%      ┆ src/invoice.ts        ┆ src/tax.ts │"),
    ).some((error) => /coupling values disagree with the raw/.test(error)),
  );
});

test("captured-evidence component displays verbatim v2 lines derived from raw files", async () => {
  const sources = await readCaptureLinesSources(root);
  const checkedIn = JSON.parse(
    await readFile(pub("evidence", "capture-lines.json"), "utf8"),
  );
  const verifyExecuted = JSON.parse(
    await readFile(pub("evidence", "verify-executed.json"), "utf8"),
  );
  const verifyHealth = JSON.parse(
    await readFile(pub("evidence", "verify-health.json"), "utf8"),
  );
  const verifyHealthText = await readFile(pub("evidence", "verify-health.json"), "utf8");
  const receipt = JSON.parse(await readFile(pub("evidence", "invoice-capture.json"), "utf8"));
  const provenance = JSON.parse(
    await readFile(pub("evidence", "invoice-capture-provenance.json"), "utf8"),
  );
  const evidence = await loadCapturedEvidence(root);

  assert.equal(evidence.captureTag, provenance.release.tag);
  assert.equal(evidence.captureRunUrl, provenance.hostedRun.url);
  assert.equal(
    evidence.captureDate,
    new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" })
      .format(new Date(provenance.observedAt)) + " UTC",
  );
  assert.equal(evidence.captureReceiptUrl, "/evidence/invoice-capture.json");

  assert.deepEqual(evidence.capturedEvidence.version.lines, checkedIn.version);
  assert.deepEqual(evidence.capturedEvidence.doctor.lines, checkedIn.doctor);
  assert.deepEqual(evidence.artifactPreviews.scanImpact.excerpt.lines, checkedIn.scanImpact);
  assert.deepEqual(
    verifyVerbatimExcerpt(evidence.capturedEvidence.version.lines, sources.versionText, "version"),
    [],
  );
  assert.deepEqual(
    verifyVerbatimExcerpt(evidence.capturedEvidence.doctor.lines, sources.doctorText, "doctor"),
    [],
  );
  assert.deepEqual(
    verifyVerbatimExcerpt(evidence.artifactPreviews.scanImpact.excerpt.lines, sources.scanImpactText, "scanImpact"),
    [],
  );
  assert.deepEqual(
    evidence.artifactPreviews.scanImpact.summary.lines,
    deriveScanImpactReceiptLines(receipt.scanImpact),
  );
  assert.deepEqual(
    verifyDerivedScanImpactSummary(
      evidence.artifactPreviews.scanImpact.summary.lines,
      receipt.scanImpact,
      sources.scanImpactText,
    ),
    [],
  );
  assert.equal(evidence.artifactPreviews.scanImpact.summary.label, "Summary values from the capture receipt");
  assert.equal(evidence.artifactPreviews.scanImpact.excerpt.label, "Excerpt of the command output");
  assert.equal(evidence.artifactPreviews.scanImpact.sourceLabel, receiptCommand(receipt, "scan-impact"));
  assert.match(evidence.artifactPreviews.scanImpact.caption, /one commit under review/);

  assert.deepEqual(evidence.capturedEvidence.verifyHealth.lines, deriveVerificationHealthLines(verifyHealth));
  assert.deepEqual(
    verifyVerbatimExcerpt(evidence.capturedEvidence.verifyHealth.lines, verifyHealthText, "verifyHealth"),
    [],
  );
  assert.equal(evidence.capturedEvidence.verifyHealth.lines[0], "{");
  assert.equal(evidence.capturedEvidence.verifyHealth.lines.at(-1), "}");
  assert.equal(evidence.capturedEvidence.verifyHealth.lines.filter((line) => line === "…").length, 3);
  // Deliberately wrong verify-health expectations must fail.
  const missingHealthMarker = evidence.capturedEvidence.verifyHealth.lines.filter((line) => line !== "…");
  assert.ok(verifyVerbatimExcerpt(missingHealthMarker, verifyHealthText, "unmarked health").length > 0);
  const wrongHealthField = evidence.capturedEvidence.verifyHealth.lines.map((line) =>
    line === '    "clean": true,' ? '    "clean": false,' : line,
  );
  assert.ok(verifyVerbatimExcerpt(wrongHealthField, verifyHealthText, "wrong health field").length > 0);
  assert.notDeepEqual(
    deriveVerificationHealthLines({ ...verifyHealth, ledger: { ...verifyHealth.ledger, clean: false } }),
    evidence.capturedEvidence.verifyHealth.lines,
  );
  assert.equal(evidence.capturedEvidence.verifyHealth.command, "ledgerful verify --health --json");
  assert.doesNotMatch(
    evidence.capturedEvidence.verifyHealth.lines.join("\n"),
    /Warnings = 4|Ledger clean = false/,
  );

  assert.deepEqual(
    evidence.artifactPreviews.verificationPlan.lines,
    deriveVerificationPanelLines(verifyExecuted),
  );
  const panelText = [
    evidence.artifactPreviews.verificationPlan.caption,
    evidence.artifactPreviews.verificationPlan.sourceLabel,
    ...evidence.artifactPreviews.verificationPlan.lines,
  ].join("\n");
  assert.match(panelText, /planned by Ledgerful's verification policy/);
  for (const step of verifyExecuted.steps) {
    assert.ok(
      evidence.artifactPreviews.verificationPlan.lines.includes(
        `${step.command} · exit ${step.exitCode} · ${step.status}`,
      ),
      step.command,
    );
  }
  assert.doesNotMatch(panelText, /\bunknown\b|\bkind\b|cargo/i);
  assert.equal(evidence.artifactPreviews.verificationPlan.sourceLabel, receiptCommand(receipt, "verify-executed"));
  assert.equal(evidence.capturedEvidence.doctor.command, "ledgerful doctor");

  assert.match(evidence.artifactPreviews.provenanceRecord.caption, /July 2026 sample-soc2 export/);
  assert.match(evidence.artifactPreviews.evidenceExport.caption, /July 2026 sample-soc2 export/);
});

test("social card provenance uses the hotspot crop and captured scan values, with no cargo", async () => {
  const provenance = JSON.parse(await readFile(pub("evidence", "invoice-og.json"), "utf8"));
  const receipt = JSON.parse(await readFile(pub("evidence", "invoice-capture.json"), "utf8"));
  const scanImpactText = await readFile(pub("evidence", "scan-impact.txt"), "utf8");
  const summary = deriveScanImpactSummary(scanImpactText);
  assert.equal(summary.overallRisk, "HIGH");
  assert.equal(summary.callers, 5);
  assert.equal(summary.couplings, 2);
  assert.equal(provenance.command, receiptCommand(receipt, "scan-impact"));
  assert.equal(provenance.commandLabel, "OVERALL RISK HIGH · 5 callers to check · 2 co-change pairs");
  assert.equal(provenance.releaseTag, "v0.2.27");
  assert.equal(provenance.dashboard.sourcePath, "evidence/dashboard-hotspots.png");
  assert.equal(provenance.dashboard.sourceSha256, RAW_FILE_DIGESTS["dashboard-hotspots.png"]);
  const hotspots = await readFile(pub("evidence", "dashboard-hotspots.png"));
  const cropBytes = await sharp(hotspots).extract(provenance.dashboard.crop).png().toBuffer();
  assert.equal(sha256(cropBytes), provenance.dashboard.previewSha256);

  const { cards, ...copy } = await readInvoiceCardContent(root, receipt);
  assert.doesNotMatch(JSON.stringify({ ...copy, cards }), /cargo/i);
  assert.doesNotMatch(JSON.stringify({ ...copy, cards }), /synthetic invoice-service example/i);
  assert.equal(copy.evidenceCaption, "Sample invoice-service repo");
  const doctorLines = textLines(await readFile(pub("evidence", "doctor.txt"), "utf8"));
  const installCard = cards.find((card) => card.filename === "install.png");
  assert.ok(installCard, "install card");
  assert.equal(installCard.command, receiptCommand(receipt, "doctor"));
  assert.equal(installCard.commandLabel, doctorLines[0]);
  assert.equal(installCard.commandLabel, "✓ Doctor: ready for publish env · 7 hint(s)");
  const homeCard = cards.find((card) => card.filename === "home.png");
  assert.equal(homeCard.command, receiptCommand(receipt, "scan-impact"));
  assert.notEqual(installCard.command, homeCard.command);
  assert.notEqual(installCard.commandLabel, homeCard.commandLabel);
  for (const card of cards) {
    const bytes = await readFile(pub("og", card.filename));
    const recorded = provenance.cards.find((entry) => entry.filename === card.filename);
    assert.ok(recorded, card.filename);
    assert.equal(sha256(bytes), recorded.sha256, card.filename);
  }

  // Synthetic negative proof: a wrong expected value fails the value gate.
  const wrongSummary = deriveScanImpactSummary(scanImpactText.replace("OVERALL RISK ┆ HIGH", "OVERALL RISK ┆ LOW"));
  assert.notEqual(wrongSummary.label, provenance.commandLabel);
  assert.equal(textLines("a\nb\n").length, 2);
});

test("July 2026 sample archive remains byte-identical and labelled separately", async () => {
  const zip = await readFile(pub("evidence", "sample-soc2", "ledgerful-soc2-evidence-sample.zip"));
  assert.equal(
    sha256(zip),
    "b682e0570f322dcd91ea3ee0db6487cceeeb8d7152d986852291bb9b70da3edc",
  );
});

test("verifyVerbatimExcerpt rejects empty, marker-only and malformed excerpts while accepting valid ones", async () => {
  const sources = await readCaptureLinesSources(root);
  const checkedIn = JSON.parse(
    await readFile(pub("evidence", "capture-lines.json"), "utf8"),
  );
  const verifyHealthText = await readFile(pub("evidence", "verify-health.json"), "utf8");
  const evidence = await loadCapturedEvidence(root);

  // Valid excerpts in use.
  assert.deepEqual(verifyVerbatimExcerpt(checkedIn.version, sources.versionText, "version"), []);
  assert.deepEqual(verifyVerbatimExcerpt(checkedIn.doctor, sources.doctorText, "doctor"), []);
  assert.deepEqual(
    verifyVerbatimExcerpt(checkedIn.scanImpact, sources.scanImpactText, "scanImpact"),
    [],
  );
  assert.deepEqual(
    verifyVerbatimExcerpt(
      evidence.capturedEvidence.verifyHealth.lines,
      verifyHealthText,
      "verifyHealth",
    ),
    [],
  );

  // Empty array fails.
  assert.deepEqual(
    verifyVerbatimExcerpt([], sources.doctorText, "empty"),
    ["empty: displayed excerpt is empty"],
  );
  assert.throws(
    () => assertVerbatimExcerpt([], sources.doctorText, "empty"),
    /displayed excerpt is empty/,
  );

  // Ellipsis-only arrays fail.
  for (const lines of [["…"], ["…", "…"]]) {
    const errors = verifyVerbatimExcerpt(lines, sources.doctorText, "ellipsis-only");
    assert.equal(errors.length, 1);
    assert.match(errors[0], /only omission markers/);
  }

  // Leading and trailing markers fail.
  const leading = verifyVerbatimExcerpt(
    ["…", ...checkedIn.doctor],
    sources.doctorText,
    "leading",
  );
  assert.equal(leading.length, 1);
  assert.match(leading[0], /must not start with a "…" omission marker/);
  const trailing = verifyVerbatimExcerpt(
    [...checkedIn.doctor, "…"],
    sources.doctorText,
    "trailing",
  );
  assert.equal(trailing.length, 1);
  assert.match(trailing[0], /must not end with a "…" omission marker/);

  // Consecutive markers fail.
  const consecutive = verifyVerbatimExcerpt(
    [...checkedIn.doctor.slice(0, 2), "…", "…", ...checkedIn.doctor.slice(3)],
    sources.doctorText,
    "consecutive",
  );
  assert.ok(consecutive.some((error) => /consecutive "…" omission markers/.test(error)));

  // A superfluous marker between contiguous blocks fails with the right message.
  const superfluous = verifyVerbatimExcerpt(
    ["  Must-touch files:", "…", "    - src/report.ts"],
    sources.scanImpactText,
    "superfluous",
  );
  assert.equal(superfluous.length, 1);
  assert.match(superfluous[0], /superfluous "…" omission marker between contiguous blocks/);
  assert.doesNotMatch(superfluous[0], /non-contiguous/);

  // A missing marker between non-contiguous displayed rows still fails.
  const unmarked = verifyVerbatimExcerpt(
    ["  Must-touch files:", "  Top callers (hop · status · evidence):"],
    sources.scanImpactText,
    "unmarked",
  );
  assert.ok(unmarked.some((error) => /does not appear verbatim/.test(error)));
});

test("loadCapturedEvidence preserves dollar replacement patterns from imported JSON", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "ledgerful-captured-evidence-"));
  try {
    await mkdir(path.join(dir, "src", "components"), { recursive: true });
    await mkdir(path.join(dir, "data"), { recursive: true });
    const tricky = { value: "$& $' $` $$ $1" };
    await writeFile(path.join(dir, "data", "tricky.json"), JSON.stringify(tricky));
    await writeFile(
      path.join(dir, "src", "components", "captured-evidence.ts"),
      'import tricky from "../../data/tricky.json";\n' +
        'export const matched = "const tricky = ";\n' +
        "export const value = tricky.value;\n" +
        "export const matchedIsUntouched = matched;\n",
    );
    const loaded = await loadCapturedEvidence(dir);
    assert.equal(loaded.value, tricky.value);
    assert.equal(loaded.matchedIsUntouched, "const tricky = ");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("later releases pass both gates with a compatibility review and no relabelling", async () => {
  const dir = await copyGateRepo();
  const edit = async (file, change) => {
    const target = path.join(dir, ...file.split("/"));
    const before = await readFile(target, "utf8");
    const after = change(before);
    assert.notEqual(after, before, `${file} must change`);
    await writeFile(target, after);
    return () => writeFile(target, before);
  };
  const output = ({ hygiene, proofAssets }) => ({
    hygiene: `${hygiene.status}\n${hygiene.stdout}${hygiene.stderr}`,
    proof: `${proofAssets.status}\n${proofAssets.stdout}${proofAssets.stderr}`,
  });
  try {
    const receipt = await readFile(path.join(dir, "public/evidence/invoice-capture.json"));
    const captured = JSON.parse(receipt).release.tag;
    const setReview = (review, change = (inventory) => inventory) =>
      edit("scripts/data/web-exhibits.json", (text) => {
        const inventory = change(JSON.parse(text));
        inventory.groups.find((group) => group.id === "invoice").compatibilityReview = review;
        // Another indent on purpose, so that clearing an empty review is a change.
        return JSON.stringify(inventory, null, review ? 2 : 1);
      });
    const advance = async (current, next) => {
      await edit("src/lib/content/launch-facts.ts", (text) => text.replaceAll(current, next));
      await edit("src/lib/content/changelog.ts", (text) =>
        text.replace(
          /const rawEntries: [^\n]*\[\r?\n/,
          (start) =>
            `${start}  {\n    date: "2099-01-01",\n    area: "Public web",\n    title: "Launch facts refreshed for v${next}",\n    state: "completed",\n    details: "Rehearsal",\n  },\n`,
        ),
      );
      // /demo takes no review: a newer release needs a new capture, stood in for here.
      await edit("public/evidence/demo/receipt.json", (text) =>
        text.replace(`"engineTag": "v${current}"`, `"engineTag": "v${next}"`),
      );
      // A review counts for one release. The refresh guide says to replace or clear it.
      await setReview(null);
      const unreviewed = output(runCaptureGates(dir));
      assert.match(unreviewed.hygiene, /^0\n/, unreviewed.hygiene);
      assert.match(unreviewed.proof, /^1\n/);
      assert.match(unreviewed.proof, /requires recapture or a compatibility review/);

      const review = {
        decision: "compatible",
        release: `v${next}`,
        originalEvidenceDigest: createHash("sha256").update(receipt).digest("hex"),
        scope: `Invoice ${captured} on /install`,
        reviewer: "test",
        rationale: "The walkthrough shows ledgerful verify and does not claim a separate cargo test.",
      };
      // The recorded package and catalog facts move with launch-facts.
      await setReview(review, (inventory) => ({
        ...inventory,
        groups: inventory.groups.map((group) =>
          group.id === "distribution-facts"
            ? {
                ...group,
                originalVersion: {
                  ...JSON.parse(JSON.stringify(group.originalVersion).replaceAll(current, next)),
                  actionDefault: group.originalVersion.actionDefault,
                },
              }
            : group.id === "demo"
              ? { ...group, originalVersion: `v${next}` }
              : group,
        ),
      }));
      const reviewed = output(runCaptureGates(dir));
      assert.match(reviewed.hygiene, /^0\n/, reviewed.hygiene);
      assert.match(reviewed.proof, /^0\n/, reviewed.proof);
    };
    const facts = await readFile(path.join(dir, "src/lib/content/launch-facts.ts"), "utf8");
    const current = facts.match(/localSourceVersion:\s*"([^"]+)"/)[1];
    const [major, minor, patch] = current.split(".").map(Number);
    const nextPatch = [major, minor, patch + 1].join(".");
    const next = [major, minor + 1, 0].join(".");
    // The published Action moves on its own. Start with it at the engine's
    // release, the case in which a careless replacement would move it too.
    await edit("scripts/data/web-exhibits.json", (text) =>
      text.replace(/"actionDefault":\s*"[^"]*"/, `"actionDefault":  "v${current}"`),
    );
    const actionDefault = /(defaultValue:\s*)["'`]v\d+\.\d+\.\d+["'`]/;
    await edit("src/lib/content/docs-pages.ts", (text) => {
      assert.match(text, actionDefault);
      return `${text.replace(actionDefault, `$1"v${current}"`)}\n`;
    });
    // Two releases in a row, the second a new minor series.
    await advance(current, nextPatch);
    await advance(nextPatch, next);

    // Relabelling a card without a new capture still fails.
    let undo = await edit("src/app/trust/page.tsx", (text) => text.replace(captured, `v${next}`));
    assert.match(output(runCaptureGates(dir)).proof, /^1\n/);
    await undo();
    // An old release anywhere else in the same files still fails.
    // That includes a picture or caption that the currency check does not read.
    for (const [file, claim] of [
      ["src/app/trust/page.tsx", `"Install ${captured} today"`],
      ["src/app/install/page.tsx", `{ alt: "Ledgerful ${captured} dashboard" }`],
      ["src/lib/content/navigation.ts", `{ alt: "Ledgerful ${captured} dashboard" }`],
      ["src/lib/content/search.ts", `{ caption: "Output from ledgerful ${captured}.", version: "${captured}" }`],
      ["src/lib/content/coding-agents.ts", `"ledgerful ${captured.slice(1)} (0123abc)"`],
    ]) {
      undo = await edit(file, (text) => `${text}\nexport const claim = ${claim};\n`);
      const { hygiene } = output(runCaptureGates(dir));
      assert.match(hygiene, /^1\n/, file);
      assert.ok(hygiene.includes(path.join(...file.split("/"))), hygiene);
      await undo();
    }
    // Only the release that the capability files name for themselves is exempt.
    for (const file of ["scripts/data/capability-decisions.json", "scripts/data/released-capabilities.json"]) {
      undo = await edit(file, (text) => JSON.stringify({ ...JSON.parse(text), note: `Install ${captured} today` }));
      assert.match(output(runCaptureGates(dir)).hygiene, /^1\n/, file);
      await undo();
      // The same field name anywhere else is not.
      undo = await edit(file, (text) => JSON.stringify({ ...JSON.parse(text), nested: { engineTag: captured } }));
      assert.match(output(runCaptureGates(dir)).hygiene, /^1\n/, file);
      await undo();
    }
    // The historical wording of one JSON value does not excuse the next one, in any layout.
    for (const indent of [undefined, 2]) {
      undo = await edit("scripts/data/capability-decisions.json", (text) =>
        JSON.stringify({ ...JSON.parse(text), note: ["It needs a fix before we show it.", `Check ${captured}.`] }, null, indent),
      );
      assert.match(output(runCaptureGates(dir)).hygiene, /^1\n/);
      await undo();
    }
    // Nor does it excuse the next sentence, or a version used as a property name.
    for (const extra of [
      { note: `Verify the fix before publication. Install ${captured} today.` },
      { note: `Verify it before marking the view "ready." Install the latest ${captured} today.` },
      { note: `Before you test the view, install the latest ${captured}.` },
      { byRelease: { [captured]: "current" } },
    ]) {
      undo = await edit("scripts/data/capability-decisions.json", (text) =>
        JSON.stringify({ ...JSON.parse(text), ...extra }),
      );
      assert.match(output(runCaptureGates(dir)).hygiene, /^1\n/);
      await undo();
    }
    // So does a second version inside any label that names the capture.
    const captions = searchCaptures.map((capture) => capture.caption);
    // Rewrites the captured captions and versions where the source has them.
    const editCaptures = async (names, change, write = (name, value) => `${name}: ${JSON.stringify(value)}`) => {
      const file = path.join(dir, "src/lib/content/search.ts");
      const before = await readFile(file, "utf8");
      const targets = [];
      for (const name of names) {
        const values = name === "caption" ? captions : searchCaptures.map((capture) => capture.version);
        const found = (await stringProperties(before, name)).filter(({ value }) => values.includes(value));
        assert.equal(found.length, searchCaptures.length, name);
        targets.push(...found.map((target) => ({ ...target, name })));
      }
      let after = before;
      for (const { name, value, start, end } of targets.toSorted((left, right) => right.start - left.start)) {
        after = after.slice(0, start) + write(name, change(value, start, name)) + after.slice(end);
      }
      await writeFile(file, after);
      const starts = new Set(targets.map(({ start }) => start));
      for (const name of names) {
        const expected = (await stringProperties(before, name)).map(({ value, start }) =>
          starts.has(start) ? change(value, start, name) : value,
        );
        assert.deepEqual((await stringProperties(after, name)).map(({ value }) => value), expected, name);
      }
      return { targets, undo: () => writeFile(file, before) };
    };
    const { targets, undo: restore } = await editCaptures(["caption"], (value) => value);
    await restore();
    for (const target of targets) {
      ({ undo } = await editCaptures(["caption"], (value, start) =>
        start === target.start ? `${value} Latest version is ${SEARCH_GUIDE_CAPTURE_VERSION}.` : value,
      ));
      assert.match(output(runCaptureGates(dir)).proof, /names v[\d.]+ more than once/, target.value);
      await undo();
    }

    // Spacing, line breaks and quotes in the source do not matter.
    const singleQuoted = (value) => `'${JSON.stringify(value).slice(1, -1).replaceAll("'", "\\'")}'`;
    const twoLines = (value, _start, name) => (name === "caption" ? `${value}\nIt's one "result" in C:\\src.` : value);
    ({ undo } = await editCaptures(["caption", "version"], twoLines, (name, value) =>
      name === "caption" ? `${name}:\n\n      ${singleQuoted(value)}` : `${name}:  ${singleQuoted(value)}`,
    ));
    const reformatted = output(runCaptureGates(dir));
    assert.match(reformatted.hygiene, /^0\n/, reformatted.hygiene);
    assert.match(reformatted.proof, /^0\n/, reformatted.proof);
    await undo();
    // An old release after a sentence about history is still an old release.
    undo = await edit("src/lib/content/navigation.ts", (text) =>
      `${text}\nexport const claim = "Since v0.2.20 we support Windows. Install Ledgerful ${captured} today.";\n`,
    );
    assert.match(output(runCaptureGates(dir)).hygiene, /^1\n/);
    await undo();

    // Recapturing the search guide later.
    // Every caption is worded anew too, one with quotes and two the same.
    await editCaptures(["caption", "version"], (value) =>
      value === SEARCH_GUIDE_CAPTURE_VERSION
        ? `v${next}`
        : value === captions[0] ? `Search for "processing fee", ledgerful v${next}.` : `Captured with v${next}.`,
    );
    assert.deepEqual(await verifySearchDisplayedVersions(dir, { originalVersion: `v${next}` }), []);
    await edit("scripts/lib/exhibit-currency.mjs", (text) =>
      text.replace(/SEARCH_GUIDE_CAPTURE_VERSION = "[^"]*"/, `SEARCH_GUIDE_CAPTURE_VERSION = "v${next}"`),
    );
    await edit("scripts/data/web-exhibits.json", (text) => {
      const inventory = JSON.parse(text);
      inventory.groups.find((group) => group.id === "search-guide").originalVersion = `v${next}`;
      return JSON.stringify(inventory, null, 2);
    });
    const recaptured = output(runCaptureGates(dir)).hygiene;
    assert.match(recaptured, /^0\n/, recaptured);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("real capture gates reject tampered, missing and emptied v2 evidence", async () => {
  const scenarios = [
    {
      name: "tampered derivative",
      mutate: async (dir) => {
        const file = path.join(dir, "public", "product", "dashboard-hotspots.webp");
        const bytes = await readFile(file);
        bytes[bytes.length - 1] ^= 0xff;
        await writeFile(file, bytes);
      },
    },
    {
      name: "tampered raw file",
      mutate: async (dir) => {
        const file = path.join(dir, "public", "evidence", "scan-impact.txt");
        await writeFile(file, (await readFile(file, "utf8")) + "\ntampered\n");
      },
    },
    {
      name: "missing provenance file",
      mutate: async (dir) => {
        await rm(path.join(dir, "public", "evidence", "invoice-capture-provenance.json"));
      },
    },
    {
      name: "emptied provenance",
      mutate: async (dir) => {
        await writeFile(
          path.join(dir, "public", "evidence", "invoice-capture-provenance.json"),
          "{}\n",
        );
      },
    },
    {
      name: "box-drawing character in displayed exhibit",
      expectedError: /box-drawing/,
      mutate: async (dir) => {
        const file = path.join(dir, "src", "components", "captured-evidence.ts");
        const source = await readFile(file, "utf8");
        assert.ok(source.includes(`'  "entryCount": 7',`), "expected evidenceExport line source");
        await writeFile(
          file,
          source.replace(`'  "entryCount": 7',`, `'  "entryCount": 7 │',`),
        );
      },
    },
  ];

  const baselineDir = await copyGateRepo();
  try {
    const baseline = runCaptureGates(baselineDir);
    assert.equal(
      baseline.hygiene.status,
      0,
      `check-capture-hygiene baseline failed:\n${baseline.hygiene.stdout}${baseline.hygiene.stderr}`,
    );
    assert.equal(
      baseline.proofAssets.status,
      0,
      `check-proof-assets baseline failed:\n${baseline.proofAssets.stdout}${baseline.proofAssets.stderr}`,
    );
  } finally {
    await rm(baselineDir, { recursive: true, force: true });
  }

  for (const { name, mutate, expectedError } of scenarios) {
    const dir = await copyGateRepo();
    try {
      await mutate(dir);
      const { hygiene, proofAssets } = runCaptureGates(dir);
      assert.notEqual(
        hygiene.status,
        0,
        `${name}: check-capture-hygiene should fail\n${hygiene.stdout}${hygiene.stderr}`,
      );
      assert.notEqual(
        proofAssets.status,
        0,
        `${name}: check-proof-assets should fail\n${proofAssets.stdout}${proofAssets.stderr}`,
      );
      if (expectedError) {
        assert.match(
          `${hygiene.stdout}${hygiene.stderr}`,
          expectedError,
          `${name}: check-capture-hygiene should report the expected failure`,
        );
        assert.match(
          `${proofAssets.stdout}${proofAssets.stderr}`,
          expectedError,
          `${name}: check-proof-assets should report the expected failure`,
        );
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

test("a source reference with a blank page does not exempt its shows text from the version check", async () => {
  const dir = await copyGateRepo();
  try {
    const file = path.join(dir, "scripts/data/capability-decisions.json");
    const data = JSON.parse(await readFile(file, "utf8"));
    const decision = data.decisions.find((entry) => entry.source);
    decision.shows = `ledgerful ledger status in v0.2.1`;
    for (const page of [" ", 123]) {
      decision.page = page;
      await writeFile(file, JSON.stringify(data));
      const { hygiene } = runCaptureGates(dir);
      assert.equal(hygiene.status, 1, `${JSON.stringify(page)} ${hygiene.stdout}${hygiene.stderr}`);
      assert.match(hygiene.stderr + hygiene.stdout, /capability-decisions\.json: stale engine version/);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
