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
  runId: "49605284885",
  attempt: 1,
  branch: "proof/0664-invoice-capture-v2",
  commit: "b38b24ad25fecc88d6203e5223119aaae9b1040f",
  artifactSha256: "f6a5c9ff4e82644fa89f244db295e889ee2cedac39d147778d3109b64619f1de",
  artifactFile: "artifact-16909848484.zip",
});

export const RAW_FILE_DIGESTS = Object.freeze({
  "invoice-capture.json": "9d1a48273f42ce77e92f3b11b169bb428c8645d23760f85896ffc23f965f8421",
  "scan-impact.txt": "8ca580582522a19a8c58e593bfa165703063c752b78fe0090572f572bd75d7dc",
  "verify-executed.json": "b848c60476ca22c308c5128e4c677a33c1f613a232b1d85fe2850c6fe12bb204",
  "verify-health.json": "8629fc13ff6c4126ca399060c3993cf98fd3b69f96b16163f0ac5185313c173e",
  "doctor.txt": "3ed1716e7dedbb162e70fe1114e8f622662c0132b940408a1536d73027e8cdf6",
  "version.txt": "e9004ff3ec3feac9ddcbce8dc6b3585ebf514a79e9527f3bf5a52c106bb517bb",
  "dashboard-hotspots.png": "c9e91b34ed8013e0a74c00efa554680ea291c69b61e26377751b3bff9a6fb78a",
  "dashboard-changes.png": "df35810c77df47f32c4acd2a8f93b37f81f59487445977f63ff6e0782ba2ef75",
  "dashboard-dependency.png": "e2de63afcf426315550825a14770ef90b3a8719509d3907aa5868a6867db50f2",
});

export const PRODUCT_DERIVATIVE_DIGESTS = Object.freeze({
  "dashboard-change-evidence.avif": "5f659cdc5bc14e8109a0104074db9209025e541db7a0a20e70b18cbefafb8938",
  "dashboard-change-evidence.webp": "706ec41257db3fc114b702d5b89f385f8f3dcd43f27c60a7b7f8fd5e52791eb1",
  "dashboard-dependency-changes.avif": "f744a015d0ca4654e7f0a08d3c1bb2c1f0cc05db51526ba614701526f31fe067",
  "dashboard-dependency-changes.webp": "d163c4afa54620f66d535a99072d60bc6a274015cdd872f489e36683ca1aeb1a",
  "dashboard-hotspots.avif": "4a2cadd0a0862e53416abc7a0cb2599c2af203aec991da0b2c8c2dad7fea9d7c",
  "dashboard-hotspots.webp": "1e9f46855e0a457e51613e3048c57bb5db786179781717e75224f9d7fa42cb94",
});

export const PRODUCT_DERIVATIVES = Object.freeze([
  {
    asset: "dashboard-hotspots",
    source: "dashboard-hotspots.png",
    width: 1440,
    height: 900,
    encoders: { avif: { quality: 55, effort: 6 }, webp: { quality: 72, effort: 6 } },
  },
  {
    asset: "dashboard-change-evidence",
    source: "dashboard-changes.png",
    width: 1440,
    height: 900,
    encoders: { avif: { quality: 55, effort: 6 }, webp: { quality: 72, effort: 6 } },
  },
  {
    asset: "dashboard-dependency-changes",
    source: "dashboard-dependency.png",
    width: 940,
    height: 407,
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
  let scanEnd = scan.length - 1;
  while (scanEnd >= scanStart && scan[scanEnd] === "") scanEnd -= 1;
  const scanImpactLines = scan.slice(scanStart, scanEnd + 1);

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
    `  "ok": ${verifyHealth.ok},`,
    "…",
    '  "ledger": {',
    `    "clean": ${ledger.clean},`,
    `    "unauditedCount": ${ledger.unauditedCount},`,
    `    "stalePending": ${ledger.stalePending},`,
    `    "noImpactReport": ${ledger.noImpactReport}`,
    "  },",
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
  const rawLines = textLines(rawText);
  const errors = [];
  let searchFrom = 0;
  let block = [];
  const blocks = [];
  for (const line of displayedLines) {
    if (line === "…") {
      if (block.length > 0) {
        blocks.push(block);
        block = [];
      }
      continue;
    }
    block.push(line);
  }
  if (block.length > 0) blocks.push(block);

  let previousEnd = -1;
  for (const [blockIndex, lines] of blocks.entries()) {
    if (lines.length === 0) continue;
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
      errors.push(`${label}: non-contiguous blocks require a "…" omission marker`);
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
    rewritten = rewritten.replace(statement, `const ${name} = ${JSON.stringify(json)};`);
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
