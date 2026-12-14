import invoiceCapture from "../../public/evidence/invoice-capture.json";
import invoiceCaptureProvenance from "../../public/evidence/invoice-capture-provenance.json";

const { attempts, childTest, commands, comparison, edge, hostedRun, parentTest, release, terminal } = invoiceCapture;

export const captureTag = release.tag;
export const captureDashboardUrl = invoiceCaptureProvenance.dashboard.url;
export const captureDate = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeZone: "UTC",
}).format(new Date(invoiceCapture.observedAt)) + " UTC";
export const captureReceiptUrl = "/evidence/invoice-capture.json";
export const captureRunUrl =
  `https://github.com/Ryan-AI-Studios/ledgerful-verification/actions/runs/${hostedRun.id}`;

export const invoiceChange = {
  file: comparison.changedFiles[0],
  callerPath: edge.callerPath,
  calleePath: edge.calleePath,
  unchangedRelationships: comparison.unchangedResolvedRelationships,
};

const cents = new Intl.NumberFormat("en-US");

export const capturedEvidence = {
  version: {
    command: "ledgerful --version",
    description: "Binary version",
    lines: [terminal.version],
  },
  doctor: {
    command: "ledgerful doctor --json",
    description: "Environment findings",
    lines: [
      `Blocking findings = ${terminal.doctor.findings.block}`,
      `Warnings = ${terminal.doctor.findings.warn}`,
      `Informational findings = ${terminal.doctor.findings.info}`,
    ],
  },
  verifyHealth: {
    command: "ledgerful verify --health --json",
    description: "Verification health",
    lines: [
      `Health check OK = ${terminal.verifyHealth.ok}`,
      `Ledger clean = ${terminal.verifyHealth.clean}`,
      `Unaudited count = ${terminal.verifyHealth.unauditedCount}`,
    ],
  },
} as const;

export const panelOrder = ["version", "doctor", "verifyHealth"] as const;

// The signed record and manifest come from the July 2026 sample-soc2 export.
export const artifactPreviews = {
  verificationPlan: {
    sourceLabel: "Hosted receipt",
    caption: "Verification and separate Cargo test results from the invoice fixture",
    lines: [
      `Ledgerful dry run · ${attempts.dryRun.step.state} · 0 commands run`,
      `Ledgerful execution · manual step (${attempts.executed.step.kind}) · exit ${commands["verify-executed"].exitCode}`,
      "",
      "Separate Cargo test",
      attempts.executed.step.command,
      childTest.case,
      `Parent · ${cents.format(parentTest.observedTotalCents)} cents · ${parentTest.status} · exit ${parentTest.exitCode}`,
      `Child  · ${cents.format(childTest.observedTotalCents)} cents · ${childTest.status} · exit ${childTest.exitCode}`,
    ],
  },
  provenanceRecord: {
    sourceLabel: "ledger.csv — signed entry",
    caption:
      "Signed provenance record — one row from the verified sample-soc2 export",
    lines: [
      "tx_id:        e09f48ab-0afe-4881-833f-8fd80048ea34",
      "category:     BUGFIX",
      "entity:       src/invoice.rs",
      "change_type:  Modify",
      "summary:      fix(invoice): [DEMO] fix rounding error in tax calculation",
      "reason:       Switch tax calculation from f64 to Decimal to eliminate floating-point rounding.",
      "committed_at: 2026-07-14T01:47:02.876335722+00:00",
      "signed:       yes",
      "signature:    f3e27176\u202639807",
    ],
  },
  evidenceExport: {
    sourceLabel: "manifest.json",
    caption:
      "Evidence export manifest — tamper-evidence hashes, sample-soc2 export",
    lines: [
      "{",
      '  "generatedAt": "2026-07-14T01:47:02.982622805+00:00",',
      '  "files": [',
      '    { "name": "chain_head.json", "sha256": "3a0555a3cdc06156530aaff441232247bae2c105ea7c199b8c9a77f836cba68f", "size": 431 },',
      '    { "name": "ledger.csv", "sha256": "25ca4a8d\u20262927b63", "size": 3266 },',
      '    { "name": "verification_history.csv", "sha256": "56ef6d6a\u20266ed0e84", "size": 57 }',
      "  ],",
      '  "entryCount": 7',
      "}",
    ],
  },
} as const;

export type ArtifactPreviewId = keyof typeof artifactPreviews;
