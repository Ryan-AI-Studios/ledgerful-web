// check-capture-hygiene.mjs
//
// Capture-hygiene gate (Track 0056-HomepageLaunchIntegrityFix, Phase 3).
// Prevents personal/local data and stale version labels from re-entering
// public evidence captures. Runs as part of `check:truth`.
//
// What this catches:
//   - Present-tense engine version labels older than launch-facts
//     release.localSourceVersion, except allowlisted historical / dated-capture
//     phrasing ("since v0.1.8", "captured from a real v0.1.9 run", Scoop measure notes)
//   - Personal/local paths (C:\Users\, RyanB, gemini.cmd) in text captures
//   - Machine-specific noise (GPU VRAM, Driver limitation) in text captures
//   - "Quiet preview" / "ready to install" contradiction language
//
// What this does NOT catch:
//   - Text baked into image pixels (public/og/*.png, public/product/*.webp)
//     — grep is blind to image content. Images must be visually inspected
//     and re-captured in a neutral environment. This script checks text only.
//   - Historical public ledger NDJSON (not under SCAN_DIRS)
//
// Capture-hygiene rule: captures are generated from a neutral environment
// (Docker Ubuntu 24.04 or equivalent), are byte-authentic to real engine
// output, and are grep-verified (this script) AND visually inspected (images)
// before shipping. Never hand-edit capture text to "clean it up" — for a
// tamper-evidence product, editing evidence is self-refuting. Clean output
// comes from how you capture, not from editing.

import { readFile, readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  PRODUCT_DERIVATIVE_DIGESTS,
  RAW_FILE_DIGESTS,
  collectDisplayedExhibitLines,
  deriveScanImpactReceiptLines,
  deriveVerificationHealthLines,
  deriveVerificationPanelLines,
  loadCapturedEvidence,
  readCaptureLinesSources,
  receiptCommand,
  sha256,
  verifyDerivedScanImpactSummary,
  verifyNoBoxDrawing,
  verifyScanImpactSelection,
  verifyVerbatimExcerpt,
} from "./lib/capture-evidence.mjs";
import { buildCaptureLines } from "./generate-capture-lines.mjs";

const root = process.cwd();

// Parse launch-facts without importing TypeScript (plain node gate).
const launchFactsRaw = await readFile(
  join(root, "src", "lib", "content", "launch-facts.ts"),
  "utf8",
);
const currentVersion =
  launchFactsRaw.match(/localSourceVersion:\s*"([^"]+)"/)?.[1] ?? "0.1.9";
const currentParts = currentVersion.split(".").map((n) => Number.parseInt(n, 10));
if (currentParts.length !== 3 || currentParts.some((n) => Number.isNaN(n))) {
  console.error(`capture-hygiene: invalid launch-facts version "${currentVersion}"`);
  process.exit(1);
}

/**
 * True if dotted version a.b.c is strictly older than current launch-facts version.
 * @param {string} version
 */
function isOlderThanCurrent(version) {
  const parts = version.split(".").map((n) => Number.parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return false;
  for (let i = 0; i < 3; i++) {
    if (parts[i] < currentParts[i]) return true;
    if (parts[i] > currentParts[i]) return false;
  }
  return false;
}

/** Historical / dated-capture mentions that may still cite an older release honestly. */
const HISTORICAL_ALLOW =
  /\b(since|shipped with|shipped since|continues? in|older(?: archives?)?|predate|before|captured from|captured artifact|real v?\d+\.\d+\.\d+ run|measured on|through v?\d+\.\d+\.\d+|era|sample-repo capture|dual-number|ledgerful-mcp-server-|mcp-server@|@ledgerful\/mcp-server|engine pin|package version|action-repo residual|action default|defaultValue|default ledgerful-version|residual default is still|ledgerful-action@)\b[\s\S]{0,120}v?0\.\d+\.\d+/gi;

/**
 * Paths whose version tokens are dated capture provenance, not present-tense
 * currency claims. Do not re-capture in claim-currency tracks (0103 DoD-4).
 */
const DATED_CAPTURE_PATH =
  /(?:captured-evidence\.ts|golden-path\.ts|[\\/]public[\\/]evidence[\\/])/i;

/**
 * Labels that name the release an exhibit was captured with. They must keep
 * that release when launch-facts moves on: scripts/lib/exhibit-currency.mjs
 * fails if they change without a new capture. Only the version recorded for
 * the exhibit in web-exhibits.json is accepted, and only in these places; the
 * rest of each file is scanned as usual.
 */
const cardDescription = /\balt:\s*"[^"]*"/g;
const CAPTURE_LABELS = [
  { file: "src/lib/content/navigation.ts", group: "invoice", places: [cardDescription] },
  { file: "src/app/editions/page.tsx", group: "invoice", places: [cardDescription] },
  { file: "src/app/install/page.tsx", group: "invoice", places: [cardDescription] },
  { file: "src/app/trust/page.tsx", group: "invoice", places: [cardDescription] },
  {
    file: "scripts/check-proof-assets.mjs",
    group: "invoice",
    places: [/receipt\.release\?\.tag !== "[^"]*"/g],
  },
  {
    file: "src/lib/content/search.ts",
    group: "search-guide",
    places: [
      /\b(?:caption|version):\s*"[^"]*"/g,
      /\bcaptures-v\d+\.\d+\.\d+/g,
      /\bv\d+\.\d+\.\d+ fixes this\b/g,
    ],
  },
  {
    file: "scripts/lib/exhibit-currency.mjs",
    group: "search-guide",
    places: [/SEARCH_GUIDE_CAPTURE_VERSION = "[^"]*"/g, /\bcaptures-v\d+\.\d+\.\d+/g],
  },
  {
    file: "src/lib/content/coding-agents.ts",
    group: "coding-agents",
    places: [/^ledgerful \d+\.\d+\.\d+ \([0-9a-f]+\)$/gm],
  },
];

/** Release recorded for each exhibit, without a leading "v". */
const capturedVersions = new Map();
try {
  const inventory = JSON.parse(
    await readFile(join(root, "scripts", "data", "web-exhibits.json"), "utf8"),
  );
  for (const group of inventory.groups) {
    const version = group.originalVersion?.engineVersion ?? group.originalVersion;
    if (typeof version === "string") capturedVersions.set(group.id, version.replace(/^v/, ""));
  }
} catch (error) {
  // The isolated launch-truth fixture has no inventory; then nothing is exempt.
  if (error?.code !== "ENOENT") throw error;
}

function withoutCaptureLabels(filePath, text) {
  const label = CAPTURE_LABELS.find((entry) => filePath === join(root, ...entry.file.split("/")));
  const captured = label && capturedVersions.get(label.group);
  if (!captured) return text;
  const token = new RegExp(`\\bv?${captured.replaceAll(".", "\\.")}(?![\\w.+-]*\\w)`, "g");
  return label.places.reduce(
    (result, place) => result.replace(place, (match) => match.replace(token, "")),
    text,
  );
}

const FORBIDDEN_PATTERNS = [
  { pattern: /C:\\Users\\RyanB/gi, label: "personal Windows path (C:\\Users\\RyanB)" },
  { pattern: /RyanB/gi, label: "personal username (RyanB)" },
  { pattern: /gemini\.cmd/gi, label: "local toolchain filename (gemini.cmd)" },
  {
    pattern: /GPU VRAM.*(Driver limitation|Intel Arc|NVIDIA|AMD|Radeon|\d+\.\d+\s*GB)/gi,
    label: "machine-specific GPU noise",
  },
  { pattern: /quiet preview/gi, label: "stale quiet-preview language" },
  { pattern: /ready to install/gi, label: "stale ready-to-install language" },
  { pattern: /let you know when/gi, label: "stale waitlist language" },
  // 0168-A: currency-lie caption — never allow "command shape current through"
  // even inside dated-capture paths (version scan skips those files).
  {
    pattern: /\bcommand shape current through\b/i,
    label: "currency-lie caption (command shape current through)",
  },
  // 0664 hosted capture v2: legacy exhibit content must not reappear.
  { pattern: /dashboard-risk-summary/gi, label: "legacy dashboard asset name (dashboard-risk-summary)" },
  { pattern: /Synthetic invoice fixture/gi, label: "legacy fixture wording (Synthetic invoice fixture)" },
  { pattern: /synthetic invoice-service example/gi, label: "legacy wording (synthetic invoice-service example)" },
  { pattern: /invoice-fixture/gi, label: "legacy fixture wording (invoice-fixture)" },
  { pattern: /Separate Cargo test/gi, label: "legacy exhibit heading (Separate Cargo test)" },
  { pattern: /1,105/g, label: "legacy test value (1,105)" },
  { pattern: /\b1105\b/g, label: "legacy test value (1105)" },
  { pattern: /invoice_rounding/gi, label: "legacy test name (invoice_rounding)" },
  { pattern: /cargo test/gi, label: "legacy test command (cargo test)" },
  { pattern: /Warnings = 4/g, label: "legacy doctor projection (Warnings = 4)" },
  { pattern: /Ledger clean = false/g, label: "legacy verify-health projection (Ledger clean = false)" },
  { pattern: /kind:\s*unknown/gi, label: "legacy verification field (kind: unknown)" },
];

const EXHIBIT_FILES = new Set([
  join(root, "src", "components", "captured-evidence.ts"),
  join(root, "src", "app", "page.tsx"),
  join(root, "src", "app", "install", "page.tsx"),
  join(root, "src", "app", "architecture", "page.tsx"),
  join(root, "public", "evidence", "capture-lines.json"),
  join(root, "public", "evidence", "invoice-og.json"),
  join(root, "public", "evidence", "invoice-capture-provenance.json"),
]);

const EXHIBIT_FORBIDDEN_PATTERNS = [
  { pattern: /\bUnavailable\b/g, label: "legacy exhibit text (Unavailable)" },
  { pattern: /\bCritical\b/g, label: "legacy exhibit text (Critical)" },
  { pattern: /\bv?0\.2\.12\b/g, label: "legacy exhibit version (0.2.12)" },
];

const SCAN_DIRS = [
  join(root, "src"),
  join(root, "public", "evidence"),
  join(root, "scripts"),
];

const EXCLUDE_FILES = new Set([
  join(root, "scripts", "check-capture-hygiene.mjs"),
]);

const SCAN_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs", ".txt", ".md", ".json"]);

let scanned = 0;
const violations = [];

/**
 * @param {string} filePath
 * @param {string} content
 */
function findStaleVersionHits(filePath, content) {
  // Dated capture modules keep their provenance versions on purpose.
  if (DATED_CAPTURE_PATH.test(filePath)) return;

  // Dated changelog history may cite the release that was current at the time.
  // Only the newest entry speaks in the present tense, so only it must agree
  // with launch-facts. Scanning the whole array forced a per-release special
  // case for every retired entry.
  let historicalText = withoutCaptureLabels(filePath, content);
  if (filePath === join(root, "src", "lib", "content", "launch-facts.ts")) {
    // The indexed catalog version can lag the current engine release. Exempt
    // only its quoted numeric version field; scan every other claim normally.
    historicalText = historicalText.replace(
      /(const wingetCatalog\s*=\s*\{[^}]*?\bversion\s*:\s*)"(\d+\.\d+\.\d+)"/s,
      '$1""',
    );
  }
  if (filePath === join(root, "scripts", "data", "web-exhibits.json")) {
    // An exhibit keeps the version it was captured with, and check-proof-assets
    // binds each one to its source. Exempt only that field.
    historicalText = historicalText.replace(/"originalVersion":\s*("[^"]*"|\{[^{}]*\})/g, '"originalVersion": ""');
  }
  if (filePath === join(root, "src", "lib", "content", "changelog.ts")) {
    const arrStart = content.indexOf("const rawEntries");
    const firstOpen = arrStart === -1 ? -1 : content.indexOf("  {", arrStart);
    const firstClose = firstOpen === -1 ? -1 : content.indexOf("\n  },", firstOpen);
    if (firstClose !== -1) historicalText = content.slice(0, firstClose + 6);
  }
  const scrubbed = historicalText.replace(HISTORICAL_ALLOW, " ");
  const re = /\bv?0\.\d+\.\d+\b/g;
  /** @type {string[]} */
  const hits = [];
  let m;
  // Engine is 0.2.x (localSourceVersion). MCP package stays on 0.1.x dual-number —
  // do not treat every 0.1.x token as a stale engine claim.
  const engineMajorMinor = `${currentParts[0]}.${currentParts[1]}.`;
  while ((m = re.exec(scrubbed)) !== null) {
    const token = m[0].replace(/^v/, "");
    // Only engine-line majors matching current series (e.g. 0.2.x when current is 0.2.3).
    // Older major/minor series in remaining text are treated as non-engine or residual
    // after HISTORICAL_ALLOW; explicit present-tense stale minors still flag.
    if (!token.startsWith(engineMajorMinor) && !token.startsWith("0.1.")) {
      // other series (future-proof)
    }
    // Flag 0.1.x only when they look like bare present-tense engine claims
    // (e.g. "v0.1.9 is installed") — after HISTORICAL_ALLOW scrubbing.
    // Prefer engine series match when current is 0.2+:
    const isEngineSeries = token.startsWith(engineMajorMinor);
    const isLegacyEngineSeries = token.startsWith("0.1.");
    if (!isEngineSeries && !isLegacyEngineSeries) continue;
    // MCP 0.1.1x package numbers: skip when clearly package-shaped (>= 0.1.10)
    // while engine has moved to 0.2.x.
    if (isLegacyEngineSeries && currentParts[1] >= 2) {
      const patch = Number.parseInt(token.split(".")[2] ?? "", 10);
      // 0.1.10+ are MCP package line; 0.1.0–0.1.9 may still be bare engine claims
      if (!Number.isNaN(patch) && patch >= 10) continue;
    }
    if (isOlderThanCurrent(token)) {
      hits.push(m[0]);
    }
  }
  if (hits.length > 0) {
    violations.push(
      `${filePath}: stale engine version older than launch-facts ${currentVersion} (${hits.length} hit${hits.length > 1 ? "s" : ""}: ${[...new Set(hits)].join(", ")})`,
    );
  }
}

async function scanFile(filePath) {
  if (EXCLUDE_FILES.has(filePath)) return;
  let content;
  try {
    content = await readFile(filePath, "utf8");
  } catch (error) {
    violations.push(`${filePath}: could not be read for capture hygiene (${error.message})`);
    return;
  }
  scanned++;
  for (const { pattern, label } of FORBIDDEN_PATTERNS) {
    pattern.lastIndex = 0;
    const matches = content.match(pattern);
    if (matches) {
      violations.push(
        `${filePath}: ${label} (${matches.length} hit${matches.length > 1 ? "s" : ""})`,
      );
    }
  }
  if (EXHIBIT_FILES.has(filePath)) {
    for (const { pattern, label } of EXHIBIT_FORBIDDEN_PATTERNS) {
      pattern.lastIndex = 0;
      const matches = content.match(pattern);
      if (matches) {
        violations.push(
          `${filePath}: ${label} (${matches.length} hit${matches.length > 1 ? "s" : ""})`,
        );
      }
    }
  }
  findStaleVersionHits(filePath, content);
}

async function scanDir(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    violations.push(`${dir}: could not be read for capture hygiene (${error.message})`);
    return;
  }
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      await scanDir(fullPath);
    } else {
      const ext = entry.name.slice(entry.name.lastIndexOf("."));
      if (SCAN_EXTENSIONS.has(ext)) {
        await scanFile(fullPath);
      }
    }
  }
}

for (const dir of SCAN_DIRS) {
  await scanDir(dir);
}

// Hosted capture v2 parity: raw files and derivatives must match the pinned
// digest constants and provenance, generated lines must match raw text, and
// displayed lines must stay verbatim. Only a root with neither the provenance
// file nor src/components/captured-evidence.ts (e.g. the isolated launch-truth
// temp fixture) may skip this block; any other provenance error is a failure.
const provenancePath = join(root, "public", "evidence", "invoice-capture-provenance.json");
const capturedEvidencePath = join(root, "src", "components", "captured-evidence.ts");
let provenanceText = null;
let v2Checked = false;
try {
  provenanceText = await readFile(provenancePath, "utf8");
} catch (error) {
  if (error?.code !== "ENOENT") {
    violations.push(
      `public/evidence/invoice-capture-provenance.json could not be read (${error.message})`,
    );
  } else {
    let componentPresent = true;
    try {
      await readFile(capturedEvidencePath, "utf8");
    } catch (componentError) {
      if (componentError?.code === "ENOENT") {
        componentPresent = false;
      } else {
        violations.push(
          `src/components/captured-evidence.ts could not be read (${componentError.message})`,
        );
      }
    }
    if (componentPresent) {
      violations.push(
        "public/evidence/invoice-capture-provenance.json is missing while src/components/captured-evidence.ts is present",
      );
    }
  }
}
if (provenanceText !== null) {
  v2Checked = true;
  try {
    const publicDir = join(root, "public");
    const provenance = JSON.parse(provenanceText);
    const pinnedRawPaths = Object.keys(RAW_FILE_DIGESTS).map((name) => `evidence/${name}`);
    const pinnedDerivativePaths = Object.keys(PRODUCT_DERIVATIVE_DIGESTS).map(
      (name) => `product/${name}`,
    );
    if (!Array.isArray(provenance.files) || provenance.files.length === 0) {
      violations.push("provenance.files must be a non-empty list of copied raw capture files");
    } else {
      if (provenance.files.length !== pinnedRawPaths.length) {
        violations.push(
          `provenance.files must record exactly ${pinnedRawPaths.length} raw capture files, found ${provenance.files.length}`,
        );
      }
      const seen = new Set();
      for (const entry of provenance.files) {
        const entryPath = entry?.path;
        if (typeof entryPath !== "string" || !pinnedRawPaths.includes(entryPath)) {
          violations.push(
            `provenance.files lists unexpected raw capture path ${JSON.stringify(entryPath)}`,
          );
          continue;
        }
        if (seen.has(entryPath)) {
          violations.push(`provenance.files lists duplicate raw capture path ${entryPath}`);
          continue;
        }
        seen.add(entryPath);
        const pinned = RAW_FILE_DIGESTS[basename(entryPath)];
        let bytes;
        try {
          bytes = await readFile(join(publicDir, entryPath));
        } catch (error) {
          violations.push(`public/${entryPath}: raw capture copy could not be read (${error.message})`);
          continue;
        }
        const digest = sha256(bytes);
        if (entry.sha256 !== pinned || digest !== pinned || bytes.length !== entry.size) {
          violations.push(
            `public/${entryPath}: raw capture copy differs from its pinned v2 digest or provenance entry`,
          );
        }
      }
      for (const expectedPath of pinnedRawPaths) {
        if (!seen.has(expectedPath)) {
          violations.push(`provenance.files is missing required raw capture ${expectedPath}`);
        }
      }
    }
    if (!Array.isArray(provenance.derivatives) || provenance.derivatives.length === 0) {
      violations.push("provenance.derivatives must be a non-empty list of product derivatives");
    } else {
      if (provenance.derivatives.length !== pinnedDerivativePaths.length) {
        violations.push(
          `provenance.derivatives must record exactly ${pinnedDerivativePaths.length} product derivatives, found ${provenance.derivatives.length}`,
        );
      }
      const seen = new Set();
      for (const entry of provenance.derivatives) {
        const entryPath = entry?.path;
        if (typeof entryPath !== "string" || !pinnedDerivativePaths.includes(entryPath)) {
          violations.push(
            `provenance.derivatives lists unexpected derivative path ${JSON.stringify(entryPath)}`,
          );
          continue;
        }
        if (seen.has(entryPath)) {
          violations.push(`provenance.derivatives lists duplicate derivative path ${entryPath}`);
          continue;
        }
        seen.add(entryPath);
        const pinned = PRODUCT_DERIVATIVE_DIGESTS[basename(entryPath)];
        let bytes;
        try {
          bytes = await readFile(join(publicDir, entryPath));
        } catch (error) {
          violations.push(`public/${entryPath}: derivative could not be read (${error.message})`);
          continue;
        }
        const digest = sha256(bytes);
        if (entry.sha256 !== pinned || digest !== pinned || bytes.length !== entry.size) {
          violations.push(
            `public/${entryPath}: derivative differs from its pinned v2 digest or provenance entry`,
          );
        }
      }
      for (const expectedPath of pinnedDerivativePaths) {
        if (!seen.has(expectedPath)) {
          violations.push(`provenance.derivatives is missing required derivative ${expectedPath}`);
        }
      }
    }
    const expectedLines = await buildCaptureLines(root);
    const checkedInLines = JSON.parse(
      await readFile(join(root, "public", "evidence", "capture-lines.json"), "utf8"),
    );
    if (JSON.stringify(expectedLines) !== JSON.stringify(checkedInLines)) {
      violations.push("public/evidence/capture-lines.json disagrees with the raw text captures");
    }
    const [receiptBytes, verifyExecutedBytes, verifyHealthBytes] = await Promise.all([
      readFile(join(root, "public", "evidence", "invoice-capture.json")),
      readFile(join(root, "public", "evidence", "verify-executed.json")),
      readFile(join(root, "public", "evidence", "verify-health.json")),
    ]);
    const receipt = JSON.parse(receiptBytes.toString("utf8"));
    const verifyExecuted = JSON.parse(verifyExecutedBytes.toString("utf8"));
    const verifyHealth = JSON.parse(verifyHealthBytes.toString("utf8"));
    const sources = await readCaptureLinesSources(root);
    const evidence = await loadCapturedEvidence(root);
    const scanImpactSummary = evidence.artifactPreviews.scanImpact.summary;
    const scanImpactExcerpt = evidence.artifactPreviews.scanImpact.excerpt;
    for (const error of [
      ...verifyVerbatimExcerpt(evidence.capturedEvidence.version.lines, sources.versionText, "version"),
      ...verifyVerbatimExcerpt(evidence.capturedEvidence.doctor.lines, sources.doctorText, "doctor"),
      ...verifyVerbatimExcerpt(scanImpactExcerpt.lines, sources.scanImpactText, "scanImpact.excerpt"),
      ...verifyVerbatimExcerpt(evidence.capturedEvidence.verifyHealth.lines, verifyHealthBytes.toString("utf8"), "verifyHealth"),
      ...verifyDerivedScanImpactSummary(scanImpactSummary.lines, receipt.scanImpact, sources.scanImpactText),
    ]) {
      violations.push(error);
    }
    if (JSON.stringify(evidence.capturedEvidence.version.lines) !==
        JSON.stringify(checkedInLines.version)) {
      violations.push("version display drifted from capture-lines.json");
    }
    if (JSON.stringify(evidence.capturedEvidence.doctor.lines) !==
        JSON.stringify(checkedInLines.doctor)) {
      violations.push("doctor display drifted from capture-lines.json");
    }
    if (JSON.stringify(evidence.capturedEvidence.verifyHealth.lines) !==
        JSON.stringify(deriveVerificationHealthLines(verifyHealth))) {
      violations.push("verify-health display drifted from verify-health.json");
    }
    for (const error of verifyScanImpactSelection(scanImpactExcerpt.lines)) {
      violations.push(error);
    }
    if (JSON.stringify(scanImpactExcerpt.lines) !==
        JSON.stringify(checkedInLines.scanImpact)) {
      violations.push("scan-impact excerpt display drifted from capture-lines.json");
    }
    for (const error of verifyScanImpactSelection(checkedInLines.scanImpact)) {
      violations.push(error);
    }
    if (scanImpactSummary.label !== "Summary values from the capture receipt" ||
        scanImpactExcerpt.label !== "Excerpt of the command output") {
      violations.push("scan-impact panel must label the derived and verbatim blocks distinctly");
    }
    if (JSON.stringify(scanImpactSummary.lines) !==
        JSON.stringify(deriveScanImpactReceiptLines(receipt.scanImpact))) {
      violations.push("scan-impact summary display drifted from invoice-capture.json scanImpact");
    }
    for (const { label, lines } of collectDisplayedExhibitLines(
      evidence.capturedEvidence,
      evidence.artifactPreviews,
    )) {
      for (const error of verifyNoBoxDrawing(lines, label)) {
        violations.push(error);
      }
    }
    for (const error of [
      ...verifyNoBoxDrawing(checkedInLines.version, "capture-lines.version"),
      ...verifyNoBoxDrawing(checkedInLines.doctor, "capture-lines.doctor"),
      ...verifyNoBoxDrawing(checkedInLines.scanImpact, "capture-lines.scanImpact"),
    ]) {
      violations.push(error);
    }
    if (JSON.stringify(evidence.artifactPreviews.verificationPlan.lines) !==
        JSON.stringify(deriveVerificationPanelLines(verifyExecuted))) {
      violations.push("verification panel display drifted from verify-executed.json");
    }
    if (evidence.artifactPreviews.scanImpact.sourceLabel !== receiptCommand(receipt, "scan-impact") ||
        !evidence.artifactPreviews.scanImpact.caption.includes("one commit under review")) {
      violations.push("scan-impact caption must show the exact receipt command and 'one commit under review'");
    }
    if (!evidence.artifactPreviews.verificationPlan.caption.includes("planned by Ledgerful's verification policy")) {
      violations.push("verification panel must say planned by Ledgerful's verification policy");
    }
  } catch (error) {
    violations.push(`v2 capture parity check failed: ${error.message}`);
  }
}

console.log(
  `\n== Capture hygiene (0056) — ${scanned} text files scanned; current engine ${currentVersion}` +
    `${v2Checked ? "; v2 capture parity checked" : ""} ==`,
);

if (violations.length > 0) {
  console.error(`  [FAIL] ${violations.length} violation(s):`);
  for (const v of violations) {
    console.error(`    - ${v}`);
  }
  console.error(
    "\n  Capture-hygiene rule: captures must be generated from a neutral" +
      " environment (Docker Ubuntu 24.04 or equivalent), never hand-edited." +
      " Stale versions and personal data are removed by re-capturing, not" +
      " by editing. See scripts/check-capture-hygiene.mjs header for the" +
      " full rule. Image assets (public/og/*.png, public/product/*.webp)" +
      " are not checked here — grep cannot read pixels; visually inspect" +
      " and re-capture those separately.",
  );
  process.exit(1);
}

console.log(
  "  [OK]   No stale engine versions, personal paths, or quiet-preview language found in text assets.",
);
console.log(
  "  [NOTE] Image assets (public/og/*.png, public/product/*.webp) are not" +
    " checked here — visually inspect and re-capture those separately.",
);
