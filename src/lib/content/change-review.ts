/**
 * Copy and captured evidence for /docs/change-review (track 0665).
 *
 * Output excerpts are copied from the hosted invoice capture raw files.
 * Lines may be cut only by a line containing exactly "...".
 * tests/change-review-evidence.test.mjs checks every displayed output line
 * against tests/fixtures/change-review/ and checks the displayed commit ids,
 * exit codes, edge and counts against the capture files.
 *
 * All version mentions come from the capture JSON, not from typed literals.
 */

import invoiceCapture from "../../../public/evidence/invoice-capture.json";
import verifyExecuted from "../../../public/evidence/verify-executed.json";

export type ChangeReviewCapture = {
  id: string;
  /** Raw capture file name under tests/fixtures/change-review/raw. */
  file: string;
  /** Verbatim output lines, with whole-line cuts marked by a line containing only "...". */
  output: string;
  label: string;
  caption: string;
};

export const captureVersion = invoiceCapture.version;
export const captureTag = invoiceCapture.release.tag;

function receiptCommand(key: keyof typeof invoiceCapture.commands): string {
  const entry = invoiceCapture.commands[key];
  return [entry.command, ...entry.argv.slice(1)].join(" ");
}

export const changeReviewHero = {
  title: "Review one change, from edit to result.",
  summary: "A small sample invoice service gains an optional discount. Follow that commit through every step.",
};

export const changeReviewSections = [
  { id: "edit", label: "The edit" },
  { id: "impact", label: "What it can affect" },
  { id: "dependencies", label: "What changed in the dependencies" },
  { id: "checks", label: "What actually ran" },
  { id: "record", label: "The signed record" },
  { id: "try", label: "Try it on your own change" },
] as const;

const parentOid = invoiceCapture.fixture.parent.oid;
const childOid = invoiceCapture.fixture.child.oid;

export const changeReviewEdit = {
  heading: "The edit",
  intro:
    "One commit makes an optional discount available in src/invoice.ts and adds a test. The parent is the commit before the edit; the child is the commit after it. The diff below shows the code change in src/invoice.ts.",
  file: "src/invoice.ts",
  parentOid,
  childOid,
  parentShort: parentOid.slice(0, 7),
  childShort: childOid.slice(0, 7),
  diff: `--- a/src/invoice.ts
+++ b/src/invoice.ts
@@ -1,4 +1,5 @@
 import { taxFor } from "./tax.ts";
+import { discountFor } from "./discount.ts";
${" "}
 export interface Line {
   unitCents: number;
@@ -9,10 +10,11 @@
 export interface InvoiceTotal {
   netCents: number;
   taxCents: number;
+  discountCents: number;
   totalCents: number;
 }
${" "}
-export function invoiceTotal(lines: Line[]): InvoiceTotal {
+export function invoiceTotal(lines: Line[], discountPercent: number = 0): InvoiceTotal {
   let net = 0;
   let tax = 0;
   for (const line of lines) {
@@ -20,5 +22,11 @@
     net += amount;
     tax += taxFor(amount, line.band);
   }
-  return { netCents: net, taxCents: tax, totalCents: net + tax };
+  const discount = discountFor(net, discountPercent);
+  return {
+    netCents: net,
+    taxCents: tax,
+    discountCents: discount,
+    totalCents: net + tax - discount,
+  };
 }
`,
};

export const changeReviewImpact = {
  heading: "What it can affect",
  intro: "The impact scan reads the change against its parent commit. It names two callers in src, three test functions that call the changed function, and one affected route.",
  command: receiptCommand("scan-impact"),
  overallRisk: invoiceCapture.scanImpact.overallRisk,
  derivedLabel: "Overall risk from the capture receipt",
  excerptLabel: "Excerpt of the command output",
  capture: {
    id: "impact-excerpt",
    file: "scan-impact.txt",
    label: "Impact scan command output excerpt",
    output: `...
  pathMode=code  demotedTemporal=3  analysisMode=base_ref
...
Structural blast radius (call graph — not deploy high-blast resources)
  Depth applied: 1 (requested 1)
  Confidence: scipBound=0 resolved=5 ambiguous=0 unresolved=0 capped=0 unknown=0 expandable=5 total=5
  Must-touch files:
    - src/report.ts
    - src/server.ts
  Top callers (hop · status · evidence):
    - hop1 monthlyReport@src/report.ts → invoiceTotal  [RESOLVED call_expr:invoiceTotal()]
    - hop1 createInvoice@src/server.ts → invoiceTotal  [RESOLVED call_expr:invoiceTotal()]
    - hop1 testDiscountApplied@tests/invoice.test.ts → invoiceTotal  [RESOLVED call_expr:invoiceTotal()]
    - hop1 testTotalsSimpleInvoice@tests/invoice.test.ts → invoiceTotal  [RESOLVED call_expr:invoiceTotal()]
    - hop1 testZeroRatedBand@tests/invoice.test.ts → invoiceTotal  [RESOLVED call_expr:invoiceTotal()]
...
Affected HTTP flows (registered routes — not CRG call-chain traces)
  Status: available  flowCount=1
  - POST /invoices  [express]  (createInvoice)
...`,
    caption: `Output from ${captureVersion} on the sample invoice-service repo.`,
  } satisfies ChangeReviewCapture,
  reading: {
    label: "Our reading of the source, not tool output",
    before: "The two callers in src still call ",
    functionName: "invoiceTotal",
    after: " without a discount, so neither applies one yet.",
    calls: [
      { path: "src/server.ts", line: "  const total = invoiceTotal(req.body.lines);" },
      { path: "src/report.ts", line: "    totalCents += invoiceTotal(invoice.lines).totalCents;" },
    ],
  },
};

const comparison = invoiceCapture.comparison;
const addedItem = comparison.items[0];

export const changeReviewDependencies = {
  heading: "What changed in the dependencies",
  intro: `Ledgerful compared resolved file-to-file calls before and after the edit. It reports ${comparison.counts.added} added dependency edge, ${comparison.counts.worsened} file pair with more calls than before, ${comparison.counts.unchanged} unchanged resolved relationships and ${comparison.counts.removed} removed.`,
  addedEdge: {
    from: addedItem.srcPath,
    to: addedItem.dstPath,
    className: addedItem.class,
  },
  regression: comparison.regression,
  note: `Ledgerful reports an added dependency, which is not by itself a defect. The comparison field regression is ${comparison.regression} because the comparison saw an added dependency and more calls between two files.`,
  imageAlt:
    "Ledgerful Change Evidence dependency changes showing the added call from src/invoice.ts to src/discount.ts and more calls from tests/invoice.test.ts to src/invoice.ts for the sample invoice-service repo",
};

const dryRun = invoiceCapture.verification.dryRun;
const dryRunUnexecuted =
  dryRun.executed === false && dryRun.steps.every((step) => step.status === "planned");
const executedExitZero = verifyExecuted.steps.filter((step) => step.exitCode === 0).length;
const assurance = verifyExecuted.executionAssurance;
const selectionSteps = verifyExecuted.selectionEvidence.steps;
const unknownKindCommands = selectionSteps
  .filter((step) => step.kind === "unknown")
  .map((step) => step.command);

export const changeReviewChecks = {
  heading: "What actually ran",
  intro: `The executed attempt recorded ${executedExitZero} commands with exit code 0. ${
    dryRunUnexecuted
      ? `The dry run planned ${dryRun.plannedSteps} commands and executed none.`
      : "The dry run is unavailable."
  } Some facts about the test run stay unknown.`,
  scope: `scope requested: ${verifyExecuted.scopeRequested}, scope executed: ${verifyExecuted.scopeExecuted}`,
  unknowns: {
    label: "What remains unknown",
    testCommandEvidence: assurance.testCommandEvidence,
    testCasesRun: assurance.testCasesRun,
    testCaseCountStatus: assurance.testCaseCountStatus,
    selectionCompleteness: assurance.selectionCompleteness,
    exclusionsStatus: assurance.exclusionsStatus,
    unknownKindCommands,
    capture: {
      id: "unknown-fields",
      file: "verify-executed.json",
      label: "Test case fields from verify-executed.json",
      output: `...
    "testCommandEvidence": "unknown",
    "testCasesRun": null,
    "testCaseCountStatus": "unavailable",
    "selectionCompleteness": "not-established",
    "exclusionsStatus": "not-inventoried",
...`,
      caption: `Fields from verify-executed.json, ${captureVersion}.`,
    } satisfies ChangeReviewCapture,
  },
};

export const changeReviewRecord = {
  heading: "The signed record",
  intro: `Ledgerful recorded ${invoiceCapture.signatures.entries} signed entries for the sample repository. The signature check reports ${invoiceCapture.signatures.valid} valid signatures, and the chain check verifies ${invoiceCapture.export.verifyAgainstExport.entries} linked entries from genesis to head.`,
  signaturesCommand: receiptCommand("verify-signatures"),
  chainCommand: receiptCommand("verify-against-export"),
  validSignatures: invoiceCapture.signatures.valid,
  signatureEntries: invoiceCapture.signatures.entries,
  chainEntries: invoiceCapture.export.verifyAgainstExport.entries,
  signaturesCapture: {
    id: "signatures",
    file: "verify-signatures.txt",
    label: "Signature verification output",
    output: `...
Signature verification summary: 2 valid, 0 invalid, 0 skipped, 0 federated-skip.
...`,
    caption: `Signature check on the sample invoice-service repo, ${captureVersion}.`,
  } satisfies ChangeReviewCapture,
  chainCapture: {
    id: "chain",
    file: "verify-against-export.txt",
    label: "Chain verification output",
    output:
      "Chain verified: 2 linked entries from genesis 2026-12-29T18:25:34.079997563+00:00 to head 85a9bc0611ebfcacb92ece88ffab6bb2e0d08169399ea4e84b026a5c7aaa62fd.",
    caption: `Chain check against the retained export on the sample invoice-service repo, ${captureVersion}.`,
  } satisfies ChangeReviewCapture,
  meaning:
    "A valid signature shows the record was not altered since it was signed. It does not show that the code is right.",
  linkLabel: "Verify a signed export with the demo",
};

export const changeReviewTry = {
  heading: "Try it on your own change",
  intro:
    "Use the same commands on your own repository. Replace invoice-parent with your baseline name.",
  commands: [
    { command: receiptCommand("init"), explanation: "Initialize Ledgerful in the repository root." },
    { command: receiptCommand("parent-index"), explanation: "On the clean parent commit, index files and resolve calls." },
    { command: receiptCommand("baseline-create"), explanation: "Save the parent dependency graph as a named baseline." },
    { command: receiptCommand("attest-baseline"), explanation: "Attest the baseline to the parent commit." },
    { command: receiptCommand("child-index"), explanation: "After you commit the edit, refresh the index on the child commit." },
    { command: receiptCommand("scan-impact"), explanation: "Scan the changed files, callers and affected HTTP flows." },
    { command: receiptCommand("prepare"), explanation: "Prepare the comparison for the child commit." },
    { command: receiptCommand("baseline-compare"), explanation: "Compare resolved dependency edges with the baseline." },
    { command: receiptCommand("verify-dry-run"), explanation: "Preview the verification plan without executing commands." },
    { command: receiptCommand("verify-executed"), explanation: "Run the planned commands and record the attempt." },
    { command: receiptCommand("verify-signatures"), explanation: "Verify the ledger signatures." },
  ],
  limits: [
    `Prerequisite: a published Ledgerful CLI on PATH. The capture used ${captureVersion}, from a standalone Git checkout with project-local .ledgerful state.`,
    "The comparison binds a child commit and its sole parent. Re-run prepare after a relevant checkout or index change.",
    "A dry run records a plan and executes no commands.",
    `The capture does not establish the number of test cases or whether every affected test was included. testCasesRun is ${String(assurance.testCasesRun)}, testCaseCountStatus is ${assurance.testCaseCountStatus}, and selectionCompleteness is ${assurance.selectionCompleteness}.`,
    "A valid signature shows that the ledger record was not altered since signing. It does not show that the code is right.",
  ],
};

export const changeReviewCaptures: ChangeReviewCapture[] = [
  changeReviewImpact.capture,
  changeReviewChecks.unknowns.capture,
  changeReviewRecord.signaturesCapture,
  changeReviewRecord.chainCapture,
];
