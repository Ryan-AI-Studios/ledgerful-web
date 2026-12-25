// Shared helpers for the hosted invoice capture v2 exhibits.
//
// The exhibits must stay verbatim-valued against the raw hosted capture files
// under public/evidence/. This module derives the checked-in text excerpts,
// loads the actual component exports, and validates displayed lines against
// the raw files so both check scripts and node tests enforce the same rules.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";

export const CAPTURE_RUN = Object.freeze({
  repository: "Ryan-AI-Studios/ledgerful-verification",
  runId: "51710967432",
  attempt: 1,
  branch: "proof/0772-invoice-capture-v5",
  commit: "7c2ad9c64db34d86432585794970fc1a3f4c087d",
  artifactSha256: "b9cbbe35992611818f1c4385b362a04555116413913f6bb77d2bcf36020b9cec",
  artifactFile: "artifact-17819078392.zip",
});

export const RAW_FILE_DIGESTS = Object.freeze({
  "invoice-capture.json": "3a81499019c1e3b56bc9ecca2912429ec2f5bc12fb48a7347d8441fb4341dc15",
  "scan-impact.txt": "46fdae9a5c70a8eeeaf589b53394379a820605c27efa0755b5574e5294e5d1ba",
  "verify-executed.json": "161041351bdfb2da4f41f04cf6d45491019251c1d96be6e6082b2078c9e8f75a",
  "verify-health.json": "8629fc13ff6c4126ca399060c3993cf98fd3b69f96b16163f0ac5185313c173e",
  "doctor.txt": "111c2d7f9b0c989736abb63212ad21fc1f0502e59aa6d804700b2cf8668c7172",
  "version.txt": "5f8815caad18b2add4172501be5d2484bad7483cbe10d68955432c3a1562bdeb",
  "dashboard-hotspots.png": "f05d6de84eec8ff55bad6214d655aab34e41ebf5893c5e3d7229d6486f525b4e",
  "dashboard-changes.png": "2f3ccca18f7ca0d8adaa1bb929f9a4956c5f4a13c42b56a90dd66930b1016092",
  "dashboard-dependency.png": "81b406a32d65c9b6685b5ddea3ea780de682e31709bb3626e193d245d70cf6e1",
});

export const PRODUCT_DERIVATIVE_DIGESTS = Object.freeze({
  "dashboard-change-evidence.avif": "08437605da7a559df2d7f292ed214749d99bcef52c133d891b749704927efc6b",
  "dashboard-change-evidence.webp": "94e0a7ff3bf606905dd946dc83340dcbc01b16906bd88fb9228f71407f7d817b",
  "dashboard-dependency-changes.avif": "9128bfcec644ae026c20218ef96fe6b1f642f2f01f74d8ddabe31851db751ee2",
  "dashboard-dependency-changes.webp": "9bc5a8fa594ed8dfe3b59b48931e9f36171fa165644208b97a7cd37f2ce077e6",
  "dashboard-hotspots.avif": "5284ec08fbbb87ee382c82612ecbaf4029a20da8533dd676900484f9a8127cec",
  "dashboard-hotspots.webp": "6220432020450608f69d8954a83ec6ab22fff2d7d1c92cad795ed6b790b2fa42",
});

export const PRODUCT_DERIVATIVES = Object.freeze([
  {
    asset: "dashboard-hotspots",
    source: "dashboard-hotspots.png",
    width: 2880,
    height: 1800,
    encoders: { avif: { quality: 55, effort: 6 }, webp: { quality: 72, effort: 6 } },
  },
  {
    asset: "dashboard-change-evidence",
    source: "dashboard-changes.png",
    width: 2880,
    height: 1800,
    encoders: { avif: { quality: 55, effort: 6 }, webp: { quality: 72, effort: 6 } },
  },
  {
    asset: "dashboard-dependency-changes",
    source: "dashboard-dependency.png",
    width: 1880,
    height: 814,
    encoders: { avif: { quality: 55, effort: 6 }, webp: { quality: 72, effort: 6 } },
  },
]);

export function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

export function textLines(text) {
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

export function deriveCaptureLines({ versionText, doctorText, scanImpactText }) {
  const versionLines = textLines(versionText);
  if (versionLines.length !== 1) {
    throw new Error(`version.txt: expected one line, got ${versionLines.length}`);
  }

  const doctor = textLines(doctorText);
  if (doctor.length < 2) throw new Error("doctor.txt: missing initial summary lines");
  const indexHealthStart = doctor.indexOf("Index Health:");
  if (indexHealthStart < 0) throw new Error("doctor.txt: missing Index Health block");
  let indexHealthEnd = indexHealthStart;
  while (indexHealthEnd + 1 < doctor.length && doctor[indexHealthEnd + 1] !== "") {
    indexHealthEnd += 1;
  }
  const doctorLines = [
    doctor[0],
    doctor[1],
    "…",
    ...doctor.slice(indexHealthStart, indexHealthEnd + 1),
  ];

  const scan = textLines(scanImpactText);
  const scanStart = scan.indexOf("Change Impact Analysis");
  if (scanStart < 0) throw new Error("scan-impact.txt: missing Change Impact Analysis");
  const riskBoxEnd = scan.findIndex((line, index) => index > scanStart && line.startsWith("╰"));
  if (riskBoxEnd < 0 ||
      !scan.slice(scanStart, riskBoxEnd + 1).some((line) => line.includes("OVERALL RISK"))) {
    throw new Error("scan-impact.txt: missing OVERALL RISK box");
  }
  const blastHeader = "Structural blast radius (call graph — not deploy high-blast resources)";
  const blastIndex = scan.indexOf(blastHeader);
  if (blastIndex < 0) throw new Error("scan-impact.txt: missing structural blast radius block");
  const mustTouchIndex = scan.indexOf("  Must-touch files:");
  if (mustTouchIndex < 0) throw new Error("scan-impact.txt: missing Must-touch files");
  const topCallersIndex = scan.indexOf("  Top callers (hop · status · evidence):");
  if (topCallersIndex < 0) throw new Error("scan-impact.txt: missing Top callers block");
  let callersEnd = topCallersIndex;
  while (callersEnd + 1 < scan.length && scan[callersEnd + 1].startsWith("    - hop")) {
    callersEnd += 1;
  }
  const temporalIndex = scan.indexOf("Temporal Couplings (>70% co-change)");
  if (temporalIndex < 0) throw new Error("scan-impact.txt: missing Temporal Couplings table");
  const couplingTableEnd = scan.findIndex((line, index) => index > temporalIndex && line.startsWith("╰"));
  if (couplingTableEnd < 0) throw new Error("scan-impact.txt: unterminated Temporal Couplings table");
  const flowsHeader = "Affected HTTP flows (registered routes — not CRG call-chain traces)";
  const flowsIndex = scan.indexOf(flowsHeader);
  if (flowsIndex < 0) throw new Error("scan-impact.txt: missing Affected HTTP flows block");
  let flowsEnd = flowsIndex;
  while (flowsEnd + 1 < scan.length && scan[flowsEnd + 1] !== "" &&
         !scan[flowsEnd + 1].startsWith("SUCCESS Wrote impact report")) {
    flowsEnd += 1;
  }
  const successIndex = scan.findIndex(
    (line, index) => index > flowsEnd && line.startsWith("SUCCESS Wrote impact report"),
  );
  if (successIndex < 0) throw new Error("scan-impact.txt: missing final SUCCESS line");
  if (!(
    scanStart < riskBoxEnd &&
    riskBoxEnd < blastIndex &&
    blastIndex < mustTouchIndex &&
    mustTouchIndex < topCallersIndex &&
    topCallersIndex <= callersEnd &&
    callersEnd < temporalIndex &&
    temporalIndex < couplingTableEnd &&
    couplingTableEnd < flowsIndex &&
    flowsIndex < flowsEnd &&
    flowsEnd < successIndex
  )) {
    throw new Error("scan-impact.txt: exhibit sections are out of the expected order");
  }
  // Curated plain-text hero excerpt: structural blast-radius header,
  // must-touch/callers block, and affected HTTP flows block. Box-drawing
  // tables are not displayed (the web font lacks several table glyphs);
  // the receipt-derived summary panel carries their values instead. Every
  // omitted span is marked with an ellipsis line so the displayed text stays
  // a verbatim excerpt.
  const scanImpactLines = [
    scan[blastIndex],
    "…",
    ...scan.slice(mustTouchIndex, callersEnd + 1),
    "…",
    ...scan.slice(flowsIndex, flowsEnd + 1),
  ];
  const boxErrors = verifyNoBoxDrawing(scanImpactLines, "scan-impact excerpt");
  if (boxErrors.length > 0) {
    throw new Error(`scan-impact.txt: derived excerpt contains box-drawing characters: ${boxErrors.join("; ")}`);
  }

  return {
    version: versionLines,
    doctor: doctorLines,
    scanImpact: scanImpactLines,
  };
}

export async function readCaptureLinesSources(root) {
  const [versionText, doctorText, scanImpactText] = await Promise.all([
    readFile(path.join(root, "public/evidence/version.txt"), "utf8"),
    readFile(path.join(root, "public/evidence/doctor.txt"), "utf8"),
    readFile(path.join(root, "public/evidence/scan-impact.txt"), "utf8"),
  ]);
  return { versionText, doctorText, scanImpactText };
}

export async function readCaptureLines(root) {
  return JSON.parse(await readFile(path.join(root, "public/evidence/capture-lines.json"), "utf8"));
}

export function receiptCommand(receipt, key) {
  const entry = receipt.commands?.[key];
  if (!entry || typeof entry.command !== "string" || !Array.isArray(entry.argv)) {
    throw new Error(`receipt.commands.${key}: missing command/argv`);
  }
  return [entry.command, ...entry.argv.slice(1)].join(" ");
}

export function deriveVerificationHealthLines(verifyHealth) {
  const ledger = verifyHealth.ledger;
  return [
    "{",
    "…",
    `  "ok": ${verifyHealth.ok},`,
    "…",
    '  "ledger": {',
    `    "clean": ${ledger.clean},`,
    `    "unauditedCount": ${ledger.unauditedCount},`,
    `    "stalePending": ${ledger.stalePending},`,
    `    "noImpactReport": ${ledger.noImpactReport}`,
    "  },",
    "…",
    "}",
  ];
}

export function deriveVerificationPanelLines(verifyExecuted) {
  const assurance = verifyExecuted.executionAssurance;
  return [
    `${assurance.plannedSteps} planned · ${assurance.recordedSteps} recorded · ${assurance.passedSteps} passed · ${assurance.failedSteps} failed`,
    `scope requested: ${verifyExecuted.scopeRequested} · scope executed: ${verifyExecuted.scopeExecuted}`,
    `plan source: ${assurance.planSource}`,
    ...verifyExecuted.steps.map(
      (step) => `${step.command} · exit ${step.exitCode} · ${step.status}`,
    ),
  ];
}

/**
 * Verify that displayed lines are selected verbatim from the raw file.
 * A line containing only "…" separates contiguous excerpt blocks; blocks must
 * appear in file order, and skipped raw lines require a "…" marker.
 */
export function verifyVerbatimExcerpt(displayedLines, rawText, label) {
  if (!Array.isArray(displayedLines) || displayedLines.length === 0) {
    return [`${label}: displayed excerpt is empty`];
  }
  if (displayedLines.every((line) => line === "…")) {
    return [`${label}: displayed excerpt contains only omission markers`];
  }
  const markerErrors = [];
  for (let index = 0; index < displayedLines.length; index += 1) {
    if (displayedLines[index] !== "…") continue;
    if (index === 0) {
      markerErrors.push(`${label}: displayed excerpt must not start with a "…" omission marker`);
    } else if (index === displayedLines.length - 1) {
      markerErrors.push(`${label}: displayed excerpt must not end with a "…" omission marker`);
    } else if (displayedLines[index - 1] === "…") {
      markerErrors.push(`${label}: displayed excerpt must not contain consecutive "…" omission markers`);
    }
  }
  if (markerErrors.length > 0) return markerErrors;

  const rawLines = textLines(rawText);
  const errors = [];
  let searchFrom = 0;
  let block = [];
  const blocks = [];
  for (const line of displayedLines) {
    if (line === "…") {
      blocks.push(block);
      block = [];
      continue;
    }
    block.push(line);
  }
  if (block.length > 0) blocks.push(block);

  let previousEnd = -1;
  for (const [blockIndex, lines] of blocks.entries()) {
    let foundAt = -1;
    for (let start = searchFrom; start + lines.length <= rawLines.length; start += 1) {
      let matches = true;
      for (let i = 0; i < lines.length; i += 1) {
        if (rawLines[start + i] !== lines[i]) {
          matches = false;
          break;
        }
      }
      if (matches) {
        foundAt = start;
        break;
      }
    }
    if (foundAt < 0) {
      const first = lines[0];
      errors.push(
        `${label}: block ${blockIndex + 1} does not appear verbatim in source (starting with ${JSON.stringify(first)})`,
      );
      continue;
    }
    if (previousEnd >= 0 && foundAt === previousEnd + 1) {
      errors.push(`${label}: superfluous "…" omission marker between contiguous blocks`);
    }
    previousEnd = foundAt + lines.length - 1;
    searchFrom = previousEnd + 1;
  }
  return errors;
}

export function assertVerbatimExcerpt(displayedLines, rawText, label) {
  const errors = verifyVerbatimExcerpt(displayedLines, rawText, label);
  if (errors.length > 0) throw new Error(errors.join("\n"));
}

export const BOX_DRAWING_RANGE = /[\u2500-\u257f]/;

/** Find displayed exhibit lines containing Unicode box-drawing characters. */
export function verifyNoBoxDrawing(displayedLines, label) {
  if (!Array.isArray(displayedLines)) {
    return [`${label}: displayed lines must be an array`];
  }
  const errors = [];
  for (const line of displayedLines) {
    if (typeof line === "string" && BOX_DRAWING_RANGE.test(line)) {
      errors.push(`${label}: displayed line contains a box-drawing character (U+2500-U+257F): ${JSON.stringify(line)}`);
    }
  }
  return errors;
}

/** Collect every displayed exhibit line from the captured-evidence exports. */
export function collectDisplayedExhibitLines(capturedEvidence, artifactPreviews) {
  const exhibits = [];
  for (const [id, panel] of Object.entries(capturedEvidence ?? {})) {
    if (Array.isArray(panel?.lines)) {
      exhibits.push({ label: `capturedEvidence.${id}`, lines: panel.lines });
    }
  }
  for (const [id, panel] of Object.entries(artifactPreviews ?? {})) {
    if (Array.isArray(panel?.lines)) {
      exhibits.push({ label: `artifactPreviews.${id}`, lines: panel.lines });
    }
    if (Array.isArray(panel?.summary?.lines)) {
      exhibits.push({ label: `artifactPreviews.${id}.summary`, lines: panel.summary.lines });
    }
    if (Array.isArray(panel?.excerpt?.lines)) {
      exhibits.push({ label: `artifactPreviews.${id}.excerpt`, lines: panel.excerpt.lines });
    }
  }
  return exhibits;
}

export const SCAN_IMPACT_REQUIRED_LINES = Object.freeze([
  "Structural blast radius (call graph — not deploy high-blast resources)",
  "  Must-touch files:",
  "    - src/report.ts",
  "    - src/server.ts",
  "  Top callers (hop · status · evidence):",
  "    - hop1 monthlyReport@src/report.ts → invoiceTotal  [RESOLVED call_expr:invoiceTotal()]",
  "    - hop1 createInvoice@src/server.ts → invoiceTotal  [RESOLVED call_expr:invoiceTotal()]",
  "Affected HTTP flows (registered routes — not CRG call-chain traces)",
  "  Status: available  flowCount=1",
  "  - POST /invoices  [express]  (createInvoice)",
]);

export const SCAN_IMPACT_OMITTED_PATTERNS = Object.freeze([
  /pathMode=/,
  /temporal coupling\(s\) excluded/,
  /Codebase Hotspots/,
  /Depth applied:/,
  /Confidence: scipBound=/,
  /Test gaps:/,
  /^Branch:/,
  /^HEAD:/,
  /^State:/,
  /^Ledgerful Git Scan Summary/,
  /^Change Impact Analysis/,
  /^OVERALL RISK/,
  /^Temporal Couplings/,
  /^SUCCESS Wrote impact report/,
]);

/**
 * Enforce the curated scanImpact verbatim excerpt selection: plain-text
 * blast-radius and flow blocks, no box-drawing tables or omitted debug/noise
 * sections, and an omission marker for each of the two elided spans.
 */
export function verifyScanImpactSelection(displayedLines) {
  const errors = [];
  for (const line of SCAN_IMPACT_REQUIRED_LINES) {
    if (!displayedLines.includes(line)) {
      errors.push(`scanImpact selection missing required line: ${JSON.stringify(line)}`);
    }
  }
  for (const line of displayedLines) {
    for (const pattern of SCAN_IMPACT_OMITTED_PATTERNS) {
      if (pattern.test(line)) {
        errors.push(`scanImpact selection must omit noise line: ${JSON.stringify(line)}`);
      }
    }
  }
  errors.push(...verifyNoBoxDrawing(displayedLines, "scanImpact selection"));
  const markers = displayedLines.filter((line) => line === "…").length;
  if (markers !== 2) {
    errors.push(`scanImpact selection must contain exactly 2 omission markers, found ${markers}`);
  }
  if (displayedLines[0] !== "Structural blast radius (call graph — not deploy high-blast resources)" ||
      displayedLines.at(-1) !== "  - POST /invoices  [express]  (createInvoice)") {
    errors.push("scanImpact selection must start at the structural blast radius header and end at the POST /invoices flow line");
  }
  return errors;
}

function boxRowCells(line) {
  if (!line.startsWith("│") || !line.endsWith("│")) return null;
  return line.slice(1, -1).split("┆").map((cell) => cell.trim());
}

/**
 * Parse the OVERALL RISK row and Temporal Couplings rows from the raw
 * scan-impact.txt output so receipt-derived summary values can be checked
 * against the command's real output.
 */
export function parseScanImpactRawSummary(scanImpactText) {
  const lines = textLines(scanImpactText);
  const riskLine = lines.find((line) => {
    const cells = boxRowCells(line);
    return cells?.length === 2 && cells[0] === "OVERALL RISK";
  });
  if (!riskLine) throw new Error("scan-impact.txt: missing OVERALL RISK row");
  const riskCells = boxRowCells(riskLine);
  const overallRisk = riskCells[1];
  if (!overallRisk) throw new Error("scan-impact.txt: empty OVERALL RISK value");
  const temporalIndex = lines.indexOf("Temporal Couplings (>70% co-change)");
  if (temporalIndex < 0) throw new Error("scan-impact.txt: missing Temporal Couplings table");
  const couplings = [];
  for (let index = temporalIndex + 1; index < lines.length && lines[index] !== ""; index += 1) {
    const cells = boxRowCells(lines[index]);
    if (cells?.length === 3 && /^\d+%$/.test(cells[0]) && cells[1] && cells[2]) {
      couplings.push({ strength: cells[0], fileA: cells[1], fileB: cells[2] });
    }
  }
  if (couplings.length === 0) {
    throw new Error("scan-impact.txt: missing Temporal Couplings rows");
  }
  return { overallRisk, couplings };
}

/** Build the derived impact-panel summary lines from the receipt's scanImpact object. */
export function deriveScanImpactReceiptLines(scanImpact) {
  if (!scanImpact || typeof scanImpact.overallRisk !== "string" ||
      !Array.isArray(scanImpact.couplings) || scanImpact.couplings.length === 0) {
    throw new Error("invoice-capture.json: missing structured scanImpact overallRisk/couplings");
  }
  const lines = [`Overall risk: ${scanImpact.overallRisk}`];
  for (const coupling of scanImpact.couplings) {
    if (typeof coupling?.strength !== "string" ||
        typeof coupling?.fileA !== "string" ||
        typeof coupling?.fileB !== "string") {
      throw new Error("invoice-capture.json: incomplete scanImpact coupling entry");
    }
    lines.push(`Co-change: ${coupling.strength} ${coupling.fileA} with ${coupling.fileB}`);
  }
  return lines;
}

/**
 * Enforce that the derived impact summary equals the receipt fields and that
 * the receipt fields agree with the raw scan-impact.txt output.
 */
export function verifyDerivedScanImpactSummary(displayedLines, scanImpactReceipt, scanImpactText) {
  const errors = [];
  let expectedLines;
  try {
    expectedLines = deriveScanImpactReceiptLines(scanImpactReceipt);
  } catch (error) {
    return [`scan impact summary: ${error.message}`];
  }
  let raw;
  try {
    raw = parseScanImpactRawSummary(scanImpactText);
  } catch (error) {
    return [`scan impact summary: ${error.message}`];
  }
  if (scanImpactReceipt.overallRisk !== raw.overallRisk) {
    errors.push(
      `scan impact summary overallRisk ${JSON.stringify(scanImpactReceipt.overallRisk)} disagrees with raw scan-impact.txt ${JSON.stringify(raw.overallRisk)}`,
    );
  }
  const receiptCouplings = scanImpactReceipt.couplings.map(({ strength, fileA, fileB }) => ({ strength, fileA, fileB }));
  if (JSON.stringify(receiptCouplings) !== JSON.stringify(raw.couplings)) {
    errors.push("scan impact summary coupling values disagree with the raw scan-impact.txt coupling rows");
  }
  if (JSON.stringify(displayedLines) !== JSON.stringify(expectedLines)) {
    errors.push(
      `scan impact summary lines do not equal the receipt-derived values (expected ${JSON.stringify(expectedLines)}, got ${JSON.stringify(displayedLines)})`,
    );
  }
  return errors;
}

export async function loadCapturedEvidence(root) {
  const modulePath = path.join(root, "src/components/captured-evidence.ts");
  const source = await readFile(modulePath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      resolveJsonModule: true,
    },
  }).outputText;

  const jsonImports = [...transpiled.matchAll(/import\s+(\w+)\s+from\s+"([^"]+\.json)";/g)];
  let rewritten = transpiled;
  for (const [statement, name, relativePath] of jsonImports) {
    const jsonPath = path.resolve(path.dirname(modulePath), relativePath);
    const json = JSON.parse(await readFile(jsonPath, "utf8"));
    rewritten = rewritten.replace(statement, () => `const ${name} = ${JSON.stringify(json)};`);
  }
  if (/\bfrom\s+"[^"]+\.json"/.test(rewritten)) {
    throw new Error("captured-evidence.ts: unrewritten JSON import");
  }
  return import(`data:text/javascript;base64,${Buffer.from(rewritten).toString("base64")}`);
}

export function deriveScanImpactSummary(scanImpactText) {
  const risk = scanImpactText.match(/│ OVERALL RISK ┆ ([A-Z]+) │/)?.[1];
  const lines = textLines(scanImpactText);
  const callersStart = lines.findIndex((line) => line.startsWith("  Top callers"));
  let callersEnd = callersStart;
  if (callersStart >= 0) {
    while (callersEnd + 1 < lines.length && lines[callersEnd + 1].startsWith("    - hop")) {
      callersEnd += 1;
    }
  }
  const callers = callersStart >= 0
    ? lines.slice(callersStart + 1, callersEnd + 1).filter((line) => line.includes("[RESOLVED ")).length
    : 0;
  const couplingsStart = lines.findIndex((line) => line.startsWith("Temporal Couplings"));
  let couplingsEnd = couplingsStart;
  if (couplingsStart >= 0) {
    while (couplingsEnd + 1 < lines.length && lines[couplingsEnd + 1] !== "") {
      couplingsEnd += 1;
    }
  }
  const couplings = couplingsStart >= 0
    ? lines.slice(couplingsStart + 1, couplingsEnd + 1).filter((line) => /^│ \d+%\s+┆/.test(line)).length
    : 0;
  if (!risk || callers === 0 || couplings === 0) {
    throw new Error("scan-impact.txt: could not derive card summary values");
  }
  return {
    overallRisk: risk,
    callers,
    couplings,
    label: `OVERALL RISK ${risk} · ${callers} callers to check · ${couplings} co-change pairs`,
  };
}
