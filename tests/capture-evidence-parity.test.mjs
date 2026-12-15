import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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
  deriveScanImpactSummary,
  deriveVerificationHealthLines,
  deriveVerificationPanelLines,
  loadCapturedEvidence,
  readCaptureLinesSources,
  receiptCommand,
  sha256,
  textLines,
  verifyScanImpactSelection,
  verifyVerbatimExcerpt,
} from "../scripts/lib/capture-evidence.mjs";
import { buildCaptureLines } from "../scripts/generate-capture-lines.mjs";
import { readInvoiceCardContent } from "../scripts/lib/invoice-proof-cards.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const pub = (...parts) => path.join(root, "public", ...parts);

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
  assert.equal(provenance.hostedRun.artifactSha256, "f6a5c9ff4e82644fa89f244db295e889ee2cedac39d147778d3109b64619f1de");
  assert.equal(provenance.release.tag, "v0.2.24");
  assert.equal(provenance.observedAt, "2026-12-15T17:40:46.191Z");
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
  assert.equal(checkedIn.scanImpact.length, 28);
  assert.equal(checkedIn.scanImpact.filter((line) => line === "…").length, 3);
  for (const omitted of [
    "pathMode=",
    "temporal coupling(s) excluded",
    "Codebase Hotspots",
    "Depth applied:",
    "Confidence: scipBound=",
    "Test gaps:",
  ]) {
    assert.ok(
      !checkedIn.scanImpact.some((line) => line.includes(omitted)),
      `scanImpact must omit ${omitted}`,
    );
  }

  // Deliberately wrong displayed line must fail.
  const wrongLine = [...checkedIn.version, "ledgerful 0.2.24 (ffffffffffff)"];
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
  expandedScan.splice(5, 0, "  pathMode=code  demotedTemporal=4  analysisMode=base_ref");
  assert.ok(verifyScanImpactSelection(expandedScan).some((error) => /must omit/.test(error)));
  const missingAnchor = checkedIn.scanImpact.filter((line) => line !== "│ 79%      ┆ tests/invoice.test.ts ┆ src/tax.ts │");
  assert.ok(verifyScanImpactSelection(missingAnchor).some((error) => /missing required line/.test(error)));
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
  assert.deepEqual(evidence.artifactPreviews.scanImpact.lines, checkedIn.scanImpact);
  assert.deepEqual(
    verifyVerbatimExcerpt(evidence.capturedEvidence.version.lines, sources.versionText, "version"),
    [],
  );
  assert.deepEqual(
    verifyVerbatimExcerpt(evidence.capturedEvidence.doctor.lines, sources.doctorText, "doctor"),
    [],
  );
  assert.deepEqual(
    verifyVerbatimExcerpt(evidence.artifactPreviews.scanImpact.lines, sources.scanImpactText, "scanImpact"),
    [],
  );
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
  assert.equal(summary.callers, 2);
  assert.equal(summary.couplings, 2);
  assert.equal(provenance.command, receiptCommand(receipt, "scan-impact"));
  assert.equal(provenance.commandLabel, "OVERALL RISK HIGH · 2 callers to check · 2 co-change pairs");
  assert.equal(provenance.releaseTag, "v0.2.24");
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
  assert.equal(installCard.commandLabel, "✓ Doctor: ready for publish env · 1 optional");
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
