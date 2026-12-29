import invoiceCapture from "../../public/evidence/invoice-capture.json";
import invoiceCaptureProvenance from "../../public/evidence/invoice-capture-provenance.json";
import captureLines from "../../public/evidence/capture-lines.json";
import verifyExecuted from "../../public/evidence/verify-executed.json";
import verifyHealth from "../../public/evidence/verify-health.json";

const { comparison, commands, edge, scanImpact } = invoiceCapture;

function receiptCommand(key: keyof typeof commands): string {
  const entry = commands[key];
  return [entry.command, ...entry.argv.slice(1)].join(" ");
}

// Provenance metadata comes from the v2 provenance JSON.
export const captureTag = invoiceCaptureProvenance.release.tag;
export const captureDate =
  new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(invoiceCaptureProvenance.observedAt)) + " UTC";
export const captureReceiptUrl = "/evidence/invoice-capture.json";
export const captureProvenanceUrl = "/evidence/invoice-capture-provenance.json";
export const captureRunUrl = invoiceCaptureProvenance.hostedRun.url;
export const captureDashboardUrl = invoiceCaptureProvenance.dashboardBaseUrl;

const addedItem = comparison.items.find((item) => item.class === "added");
const moreCallsItem = comparison.items.find((item) => item.class === "worsened");

export const invoiceChange = {
  file: comparison.changedFiles[0],
  changedFiles: comparison.changedFiles,
  callerPath: edge.callerPath,
  calleePath: edge.calleePath,
  unchangedRelationships: comparison.unchangedResolvedRelationships,
  addedEdge: addedItem
    ? {
        from: addedItem.srcPath,
        to: addedItem.dstPath,
      }
    : null,
  moreCallsEdge: moreCallsItem
    ? {
        from: moreCallsItem.srcPath,
        to: moreCallsItem.dstPath,
      }
    : null,
};

export const capturedEvidence = {
  version: {
    command: receiptCommand("version"),
    description: "Binary version",
    lines: [...captureLines.version],
  },
  doctor: {
    command: receiptCommand("doctor"),
    description: "Environment and index health",
    lines: [...captureLines.doctor],
  },
  verifyHealth: {
    command: receiptCommand("verify-health"),
    description: "Verification health",
    lines: [
      "{",
      "…",
      `  "ok": ${verifyHealth.ok},`,
      "…",
      '  "ledger": {',
      `    "clean": ${verifyHealth.ledger.clean},`,
      `    "unauditedCount": ${verifyHealth.ledger.unauditedCount},`,
      `    "stalePending": ${verifyHealth.ledger.stalePending},`,
      `    "noImpactReport": ${verifyHealth.ledger.noImpactReport}`,
      "  },",
      "…",
      "}",
    ],
  },
} as const;

export const scanImpactCommand = receiptCommand("scan-impact");
const verifyExecutedCommand = receiptCommand("verify-executed");
const assurance = verifyExecuted.executionAssurance;

// The signed record and manifest come from the July 2026 sample-soc2 export.
// Derived from the receipt's structured scanImpact object at build time;
// checked against the raw scan-impact.txt output by the proof-asset gates.
const scanImpactSummaryLines = [
  `Overall risk: ${scanImpact.overallRisk}`,
  ...scanImpact.couplings.map(
    (coupling) =>
      `Co-change: ${coupling.strength} ${coupling.fileA} with ${coupling.fileB}`,
  ),
];

export const artifactPreviews = {
  scanImpact: {
    sourceLabel: scanImpactCommand,
    caption: "Change impact scan: one commit under review",
    summary: {
      label: "Summary values from the capture receipt",
      lines: [...scanImpactSummaryLines],
    },
    excerpt: {
      label: "Excerpt of the command output",
      lines: [...captureLines.scanImpact],
    },
  },
  verificationPlan: {
    sourceLabel: verifyExecutedCommand,
    caption: "Verification results, planned by Ledgerful's verification policy",
    lines: [
      `${assurance.plannedSteps} planned · ${assurance.recordedSteps} recorded · ${assurance.passedSteps} passed · ${assurance.failedSteps} failed`,
      `scope requested: ${verifyExecuted.scopeRequested} · scope executed: ${verifyExecuted.scopeExecuted}`,
      `plan source: ${assurance.planSource}`,
      ...verifyExecuted.steps.map(
        (step) => `${step.command} · exit ${step.exitCode} · ${step.status}`,
      ),
    ],
  },
  provenanceRecord: {
    sourceLabel: "ledger.csv: signed entry",
    caption:
      "Signed provenance record: one row from the verified July 2026 sample-soc2 export",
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
      "Evidence export manifest: tamper-evidence hashes, July 2026 sample-soc2 export",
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
