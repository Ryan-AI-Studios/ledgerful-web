/**
 * check-docs-truth.mjs — WEB-0004 automated truth assertions.
 *
 * Reads static HTML from .next/server/app/docs/ after a production build.
 * Exits 1 if any assertion fails. Run via: npm run check:docs
 */

import { readFileSync } from "fs";
import { join } from "path";
import { parse } from "parse5";
import { goldenPathBash, goldenPathCanonicalSteps, goldenPathPowerShell } from "../src/lib/content/golden-path.ts";
import { verifyGoldenPathParity } from "./lib/golden-path-parity.mjs";
import { dashboardAuthCopyFailures } from "./lib/dashboard-auth-copy.mjs";
import { sourceInstallCopyFailures } from "./lib/source-install-copy.mjs";

// ── HTML loader ────────────────────────────────────────────────────────────────
// Next.js App Router emits static pages at one of two paths depending on the
// route shape. Try both before failing.

function readHtml(slug) {
  const base = join(process.cwd(), ".next/server/app");
  const candidates =
    slug === "index"
      ? [join(base, "docs.html"), join(base, "docs", "index.html")]
      : [
          join(base, "docs", `${slug}.html`),
          join(base, "docs", slug, "index.html"),
        ];

  for (const p of candidates) {
    try {
      return readFileSync(p, "utf8");
    } catch {
      // try next candidate
    }
  }
  throw new Error(
    `Could not read HTML for docs/${slug}. Tried:\n  ${candidates.join("\n  ")}\nRun npm run build first.`
  );
}

// ── Load the docs pages that this script actually asserts on ──────────────────

const pages = {};
const slugs = [
  "index",
  "cli",
  "dashboard",
  "mcp",
  "github-action",
  "policy-check",
  "compliance",
  "sync",
  "releases",
  "public-ledger",
  "search",
  "change-review",
  "coding-agents",
  "dependency-baselines",
  "golden-path",
];

for (const slug of slugs) {
  try {
    pages[slug] = readHtml(slug);
  } catch (err) {
    console.error(`FAIL: ${err.message}`);
    process.exit(1);
  }
}

// ── Load /install (top-level route, not nested under /docs) ───────────────────
// WEB-0023: the fake "ledgerful compliance export" CLI command lived on
// /install, not under /docs — check-docs-truth never looked at it, which is
// exactly how the bug survived Assert 12 (docs/compliance only). Assert 16
// below closes that gap.

function readTopLevelHtml(slug) {
  const base = join(process.cwd(), ".next/server/app");
  const candidates = [join(base, `${slug}.html`), join(base, slug, "index.html")];
  for (const p of candidates) {
    try {
      return readFileSync(p, "utf8");
    } catch {
      // try next candidate
    }
  }
  throw new Error(
    `Could not read HTML for ${slug}. Tried:\n  ${candidates.join("\n  ")}\nRun npm run build first.`
  );
}

let installHtml;
let architectureHtml;
let homepageHtml;
let ledgerHtml;
try {
  installHtml = readTopLevelHtml("install");
  architectureHtml = readTopLevelHtml("architecture");
  homepageHtml = readTopLevelHtml("index");
  ledgerHtml = readTopLevelHtml("ledger");
} catch (err) {
  console.error(`FAIL: ${err.message}`);
  process.exit(1);
}

const failures = [];

function parseHtml(html) {
  const document = parse(html);
  attachParents(document, null);
  return document;
}

function attachParents(node, parent) {
  if (!node || typeof node !== "object") return;
  node.parentNode = parent;
  for (const child of node.childNodes ?? []) {
    attachParents(child, node);
  }
}

function getAttr(node, name) {
  return node.attrs?.find((attr) => attr.name === name)?.value ?? null;
}

function getText(node) {
  if (!node || typeof node !== "object") return "";
  if (node.nodeName === "#text") return node.value ?? "";
  return (node.childNodes ?? []).map(getText).join("");
}

function collectElements(node, predicate, results = []) {
  if (!node || typeof node !== "object") return results;
  if (predicate(node)) results.push(node);
  for (const child of node.childNodes ?? []) {
    collectElements(child, predicate, results);
  }
  return results;
}

function hasAncestor(node, predicate) {
  let current = node.parentNode;
  while (current) {
    if (predicate(current)) return true;
    current = current.parentNode;
  }
  return false;
}

// ── Assert 21: homepage release line reflects published release facts ─────────

{
  const lower = homepageHtml.toLowerCase();
  if (lower.includes("releases are checksum-verified")) {
    failures.push(
      "Assert 21 FAIL [home]: do not claim 'releases are checksum-verified' as a blanket statement",
    );
  }
  const lines = collectElements(parseHtml(homepageHtml), (node) =>
    getAttr(node, "class")?.split(/\s+/).includes("hero-launch-line"),
  );
  const [line] = lines;
  const statements = collectElements(line, (node) => node.tagName === "strong");
  const links = collectElements(
    line,
    (node) => node.tagName === "a" && getAttr(node, "href") === "/docs/releases",
  );
  if (
    lines.length !== 1 ||
    statements.length !== 1 ||
    !/^v\d+\.\d+\.\d+ with SHA-256 checksums, SBOM, and cosign signing\.$/.test(
      getText(statements[0]).replace(/\s+/g, " ").trim(),
    ) ||
    !links.some((link) => getText(link).trim() === "release notes and verification")
  ) {
    failures.push(
      "Assert 21 FAIL [home]: release line must state the published checksum, SBOM and cosign facts and link /docs/releases",
    );
  }
}

// ── Assert 17: sync docs distinguish build availability from opt-in activation ──────────────

{
  const syncDoc = parseHtml(pages["sync"]);
  const syncSurfaceNodes = collectElements(
    syncDoc,
    (node) => getAttr(node, "data-feature") === "sync",
  );

  if (syncSurfaceNodes.length === 0) {
    failures.push(
      'Assert 17 FAIL [docs/sync]: expected at least one semantic sync surface node tagged with data-feature="sync"',
    );
  }

  const missingActivation = syncSurfaceNodes.filter(
    (node) => getAttr(node, "data-sync-activation") !== "opt-in",
  );
  if (missingActivation.length > 0) {
    failures.push(
      'Assert 17 FAIL [docs/sync]: every semantic sync surface node must carry data-sync-activation="opt-in"',
    );
  }

  const syncCaveatNode = syncSurfaceNodes.find((node) => {
    const lower = getText(node).toLowerCase();
    return (
      lower.includes("cargo default") &&
      lower.includes("prebuilt cli releases include sync") &&
      lower.includes("disabled by default") &&
      lower.includes("dir://") &&
      lower.includes("opt in")
    );
  });
  if (!syncCaveatNode) {
    failures.push(
      'Assert 17 FAIL [docs/sync]: a semantic sync surface node must explain sync is included in standard builds and stays disabled until users configure dir:// and opt in',
    );
  }

  const syncCommandNodes = collectElements(
    syncDoc,
    (node) => node.nodeName === "code" && /\bledgerful sync\b/i.test(getText(node)),
  );
  if (syncCommandNodes.length === 0) {
    failures.push(
      'Assert 17 FAIL [docs/sync]: expected at least one code node showing a "ledgerful sync" command',
    );
  }

  const unscopedCommands = syncCommandNodes.filter(
    (node) =>
      !hasAncestor(
        node,
        (ancestor) =>
          getAttr(ancestor, "data-feature") === "sync" &&
          getAttr(ancestor, "data-sync-activation") === "opt-in",
      ),
  );
  if (unscopedCommands.length > 0) {
    failures.push(
      'Assert 17 FAIL [docs/sync]: every "ledgerful sync" code example must live inside a semantic sync surface node with the opt-in activation hook',
    );
  }
}

// ── Assert 18: architecture distinguishes standard builds from opt-in activation ───

{
  const architectureDoc = parseHtml(architectureHtml);
  const modes = collectElements(architectureDoc, (node) => getAttr(node, "id") === "modes");
  const modeText = getText(modes[0]).replace(/\s+/g, " ");
  if (!modeText.includes("Sync is off by default.") || /\bfeature-gated sync\b/i.test(modeText)) {
    failures.push(
      "Assert 18 FAIL [architecture]: the operating modes must distinguish disabled-by-default sync from build availability",
    );
  }

  const syncSurfaceNodes = collectElements(
    architectureDoc,
    (node) => getAttr(node, "data-feature") === "sync",
  );

  if (syncSurfaceNodes.length === 0) {
    failures.push(
      'Assert 18 FAIL [architecture]: expected a semantic sync surface node tagged with data-feature="sync"',
    );
  }

  const missingQualifier = syncSurfaceNodes.filter((node) => {
    const lower = getText(node).toLowerCase();
    return (
      getAttr(node, "data-sync-activation") !== "opt-in" ||
      !lower.includes("included in standard builds") ||
      !lower.includes("opt-in shared folder")
    );
  });
  if (missingQualifier.length > 0) {
    failures.push(
      'Assert 18 FAIL [architecture]: the sync surface must carry the opt-in activation hook and describe standard-build availability and the opt-in shared folder',
    );
  }
}

// Dashboard handoff and storage claims must agree across the public guides.
for (const [route, html, explainHandoff] of [
  ["/docs/dashboard", pages.dashboard, true],
  ["/architecture", architectureHtml, true],
  ["/docs/compliance", pages.compliance, false],
  ["/install", installHtml, false],
]) {
  for (const detail of dashboardAuthCopyFailures(html, { explainHandoff })) {
    failures.push(`Auth-flow FAIL [${route}]: ${detail}`);
  }
}

// ── Assert 2: /docs/mcp — package status near @ledgerful/mcp-server ─────────

{
  const html = pages["mcp"];
  const lower = html.toLowerCase();
  const mcpPkg = "@ledgerful/mcp-server";
  const idx = lower.indexOf(mcpPkg);
  if (idx === -1) {
    failures.push(
      `Assert 2 FAIL [docs/mcp]: "@ledgerful/mcp-server" not found in HTML`
    );
  } else {
    const window = lower.slice(Math.max(0, idx - 300), idx + mcpPkg.length + 300);
    if (!window.includes("published") && !window.includes("release") && !window.includes("npm")) {
      failures.push(
        `Assert 2 FAIL [docs/mcp]: "@ledgerful/mcp-server" found but "published", "release", or "npm" not found within 300 chars`
      );
    }
  }
}

// Verify that the published npm command and signed CLI installer are actionable.
{
  const doc = parseHtml(pages["mcp"]);
  const installerLinks = collectElements(doc, (node) => node.tagName === "a" &&
    getAttr(node, "href") === "/install#one-line-installers");
  const installerTargets = collectElements(parseHtml(installHtml), (node) =>
    getAttr(node, "id") === "one-line-installers");
  const wrapperCommand = collectElements(doc, (node) => node.tagName === "code" &&
    getText(node).trim() === "npx @ledgerful/mcp-server");
  const directCommand = collectElements(doc, (node) => node.tagName === "code" &&
    getText(node).trim() === "ledgerful mcp");
  if (installerLinks.length === 0 || installerTargets.length === 0 ||
      wrapperCommand.length === 0 || directCommand.length === 0 ||
      !getText(doc).includes("On Windows x64, macOS (Apple Silicon or Intel), and Linux x64")) {
    failures.push("Assert 2a FAIL [docs/mcp]: installer link or target, npm platform scope, or MCP command missing");
  }
}

// ── Assert 3: /docs/mcp — no premature npmjs.com link before package is live ──
// (Package is now published on npm; a link to npmjs.com is acceptable)
// Removed — no assertion needed.

// ── Assert 4: /docs/github-action — "GitHub App" absent OR near "planned" ────
// Check every occurrence, same approach as trust check for enterprise terms.

{
  const lower = pages["github-action"].toLowerCase();
  const term = "github app";
  const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g");
  let match;
  let failedOccurrence = false;
  while ((match = re.exec(lower)) !== null) {
    const idx = match.index;
    const surrounding = lower.slice(Math.max(0, idx - 200), idx + term.length + 200);
    if (!surrounding.includes("planned")) {
      failedOccurrence = true;
      break;
    }
  }
  if (failedOccurrence) {
    failures.push(
      `Assert 4 FAIL [docs/github-action]: "GitHub App" appears without "planned" qualifier within 200 chars`
    );
  }
}

// ── Assert 5: /docs/github-action — uses: pin + honesty near pin ─────────────
// Public action is installable; docs must show a real uses: pin and nearby
// pin / Marketplace / residual honesty (not a floating "latest" claim).

{
  const lower = pages["github-action"].toLowerCase();
  const usesIdx = lower.indexOf("uses:");
  if (usesIdx === -1) {
    failures.push(
      `Assert 5 FAIL [docs/github-action]: "uses:" not found — workflow YAML section missing`
    );
  } else {
    const window = lower.slice(Math.max(0, usesIdx - 100), usesIdx + 280);
    const hasPin =
      /ledgerful-action@v?\d/.test(window) ||
      window.includes("ledgerful-action@");
    if (!hasPin) {
      failures.push(
        `Assert 5 FAIL [docs/github-action]: uses: pin to ledgerful-action@ not found near "uses:" line`
      );
    }
    // Honesty: pin language, Marketplace disclaimer, or note residual near the pin
    const honestyTerms = [
      "pin",
      "marketplace",
      "note",
      "residual",
      "not `latest`",
      "not latest",
      "caveat",
    ];
    if (!honestyTerms.some((term) => window.includes(term))) {
      failures.push(
        `Assert 5 FAIL [docs/github-action]: pin honesty (pin/Marketplace/residual/not latest) not found near "uses:" line`
      );
    }
  }
}

// ── Assert 6: /docs/cli — release artifact note present ──────────────────────

{
  const lower = pages["cli"].toLowerCase();
  const hasReleaseBinary =
    lower.includes("release artifact") ||
    lower.includes("release binary") ||
    lower.includes("release artifacts") ||
    lower.includes("pre-built release");
  if (!hasReleaseBinary) {
    failures.push(
      `Assert 6 FAIL [docs/cli]: "release artifact", "release binary", or "pre-built release" not found`
    );
  }
  // Regression guard: when launch-facts.ts says the release is resolved,
  // /docs/cli must NOT say binaries are "not yet available" or "planned for a future release"
  const stalePhrases = [
    "not yet available",
    "planned for a future release",
    "are a launch fact",
  ];
  for (const phrase of stalePhrases) {
    if (lower.includes(phrase)) {
      failures.push(
        `Assert 6 FAIL [docs/cli]: stale phrase "${phrase}" found — release is resolved and available`
      );
    }
  }
  // "when available" / "once available" as future tense for a shipped release
  if (lower.includes("when available") || lower.includes("once available")) {
    failures.push(
      `Assert 6 FAIL [docs/cli]: future-tense "when/once available" found — release is resolved and available`
    );
  }
}

// ── Assert 7: /docs/dashboard — "loopback" or "127.0.0.1" present ────────────

{
  const lower = pages["dashboard"].toLowerCase();
  if (!lower.includes("loopback") && !lower.includes("127.0.0.1")) {
    failures.push(
      `Assert 7 FAIL [docs/dashboard]: "loopback" or "127.0.0.1" not found — daemon bind address not documented`
    );
  }
}

// ── Assert 8: /docs/dashboard — "token" with safety warning in proximity ───────

{
  const lower = pages["dashboard"].toLowerCase();
  const safetyTerms = ["safety", "safe", "warning", "do not", "never", "exposed", "restart"];
  let tokenIdx = lower.indexOf("token");
  if (tokenIdx === -1) {
    failures.push(
      `Assert 8 FAIL [docs/dashboard]: "token" not found — token security section missing`
    );
  } else {
    // Check all "token" occurrences; pass if any has safety language within 400 chars.
    // (The first occurrence may be in the HTML <meta> description, far from body content.)
    let anySafe = false;
    while (tokenIdx !== -1) {
      const window = lower.slice(Math.max(0, tokenIdx - 400), tokenIdx + "token".length + 400);
      if (safetyTerms.some((term) => window.includes(term))) {
        anySafe = true;
        break;
      }
      tokenIdx = lower.indexOf("token", tokenIdx + 1);
    }
    if (!anySafe) {
      failures.push(
        `Assert 8 FAIL [docs/dashboard]: "token" found but no safety warning language within 400 chars of any token occurrence (safety/safe/warning/do not/never/exposed/restart)`
      );
    }
  }
}
// ── Assert 9: /docs/compliance — "local" near "soc2" or "export" ─────────────

{
  const lower = pages["compliance"].toLowerCase();
  // Check that "local" appears near "soc2" or "export"
  const checkProximity = (termA, termB, windowSize = 200) => {
    let idx = lower.indexOf(termA);
    while (idx !== -1) {
      const surrounding = lower.slice(Math.max(0, idx - windowSize), idx + termA.length + windowSize);
      if (surrounding.includes(termB)) return true;
      idx = lower.indexOf(termA, idx + 1);
    }
    return false;
  };

  const localNearSoc2 = checkProximity("local", "soc2");
  const localNearExport = checkProximity("local", "export");

  if (!localNearSoc2 && !localNearExport) {
    failures.push(
      `Assert 9 FAIL [docs/compliance]: "local" not found near "soc2" or "export" — local-only scope not clearly stated`
    );
  }
}

// ── Assert 10: /docs/releases — no raw release download URLs; status disclosed ─

{
  const lower = pages["releases"].toLowerCase();

  // Look for patterns that would indicate a live release download link
  const downloadUrlPatterns = [
    /href=["'][^"']*releases\/download\/[^"']+\.(tar\.gz|zip|exe|pkg|dmg)/i,
    /href=["'][^"']*releases\/download\/v\d/i,
  ];

  for (const pattern of downloadUrlPatterns) {
    if (pattern.test(pages["releases"])) {
      // A raw href to a download is a fail — link to the releases page instead
      failures.push(
        `Assert 10 FAIL [docs/releases]: live release download URL found in href — link to the releases page, not direct asset downloads`
      );
      break;
    }
  }

  // The page must disclose the release status — available/pending or a version tag
  const hasVersionTag = /v\d+\.\d+\.\d+/.test(lower);
  if (!lower.includes("pending") && !lower.includes("available") && !hasVersionTag) {
    failures.push(
      `Assert 10 FAIL [docs/releases]: no "available", "pending", or version notice found — must disclose release status`
    );
  }
  // Regression guard: when release is resolved, /docs/releases must NOT use
  // future tense "when release artifacts are available" for a shipped release
  if (lower.includes("when release artifacts are available")) {
    failures.push(
      `Assert 10 FAIL [docs/releases]: stale future-tense "when release artifacts are available" found — release is resolved and available`
    );
  }
}

// ── Assert 11: /docs/github-action — secrets.GITHUB_TOKEN present ─────────────

{
  const lower = pages["github-action"].toLowerCase();
  if (!lower.includes("secrets.github_token")) {
    failures.push(
      `Assert 11 FAIL [docs/github-action]: "secrets.GITHUB_TOKEN" not found in HTML`
    );
  }
}

// ── Assert 12: /docs/compliance — no "ledgerful compliance export" CLI command ─
// The export is dashboard-only; ledgerful compliance export does not exist.

{
  const lower = pages["compliance"].toLowerCase();
  if (lower.includes("ledgerful compliance export")) {
    failures.push(
      `Assert 12 FAIL [docs/compliance]: "ledgerful compliance export" found — this CLI command does not exist; the export is dashboard-only`
    );
  }
}

// ── Assert 13: Windows release checksum covers the emitted ZIP archive ───────

{
  const lower = pages["releases"].toLowerCase();
  if (!lower.includes("ledgerful-x86_64-pc-windows-msvc.zip")) {
    failures.push(
      "Assert 13 FAIL [docs/releases]: Windows ZIP archive name is missing",
    );
  }
  if (lower.includes("get-filehash ledgerful.exe")) {
    failures.push(
      "Assert 13 FAIL [docs/releases]: checksum incorrectly hashes ledgerful.exe instead of the ZIP",
    );
  }
}

// ── Assert 14: action example points at the public ledgerful-action repo ──────

if (!pages["github-action"].includes("Ryan-AI-Studios/ledgerful-action@")) {
  failures.push(
    "Assert 14 FAIL [docs/github-action]: uses reference must be Ryan-AI-Studios/ledgerful-action@",
  );
}

// ── Assert 15: doctor is a report, not a generated bundle ────────────────────

{
  const releasesText = getText(parseHtml(pages["releases"])).replace(/\s+/g, " ").toLowerCase();
  const cliText = getText(parseHtml(pages["cli"])).replace(/\s+/g, " ").toLowerCase();
  if (releasesText.includes("support bundle") || releasesText.includes("generate a support")) {
    failures.push(
      "Assert 15 FAIL [docs/releases]: ledgerful doctor must not be described as generating a bundle",
    );
  }
  if (!releasesText.includes("health report")) {
    failures.push(
      "Assert 15 FAIL [docs/releases]: ledgerful doctor health-report wording is missing",
    );
  }
  for (const [route, text] of [
    ["docs/releases", releasesText],
    ["docs/cli", cliText],
  ]) {
    for (const item of [
      "environment",
      "tools",
      "paths",
      "model backend",
      "native graph",
      "index health",
      "optional accelerators",
    ]) {
      if (!text.includes(item)) {
        failures.push(
          `Assert 15 FAIL [${route}]: ledgerful doctor description is missing "${item}" from the captured report`,
        );
      }
    }
    if (!text.includes("check the output before you share it")) {
      failures.push(
        `Assert 15 FAIL [${route}]: ledgerful doctor must say it prints local paths and to check the output before sharing it`,
      );
    }
    for (const old of [
      "daemon reachability",
      "key pair presence",
      "safe to share",
      "verifies daemon, ledger, and key state",
    ]) {
      if (text.includes(old)) {
        failures.push(
          `Assert 15 FAIL [${route}]: old wrong doctor claim "${old}" returned`,
        );
      }
    }
  }
}

// ── Assert 16: /install — no "ledgerful compliance export" fake CLI command ──
// Same check as Assert 12, extended to /install — see the comment above
// readTopLevelHtml() for why this page needed its own coverage.

{
  const lower = installHtml.toLowerCase();
  if (lower.includes("ledgerful compliance export")) {
    failures.push(
      `Assert 16 FAIL [install]: "ledgerful compliance export" found — this CLI command does not exist; the export is dashboard-only`
    );
  }
}

// ── Assert 23: /install — package-manager channels (0051 DoD-5) ───────────────
// Live channels must appear with real commands. winget is live after
// microsoft/winget-pkgs#405128 merged (2026-07-30).

{
  const lower = installHtml.toLowerCase();

  if (!installHtml.includes("brew install Ryan-AI-Studios/tap/ledgerful")) {
    failures.push(
      'Assert 23 FAIL [install]: Homebrew live command missing — expected "brew install Ryan-AI-Studios/tap/ledgerful"',
    );
  }

  if (
    !installHtml.includes(
      "cargo binstall --git https://github.com/Ryan-AI-Studios/Ledgerful",
    )
  ) {
    failures.push(
      'Assert 23 FAIL [install]: cargo binstall live command missing',
    );
  }

  const toolchainFile = "https://github.com/Ryan-AI-Studios/Ledgerful/blob/main/rust-toolchain.toml";
  const sourceInstallRoutes = [
    ["home", homepageHtml, {}],
    ["install", installHtml, { requireCommands: true, requiredLink: toolchainFile }],
    ["docs/cli", pages["cli"], { requireCommands: true, requiredLink: toolchainFile }],
    ["docs/policy-check", pages["policy-check"], { requireCommands: true, requiredLink: "/docs/cli#cargo-source" }],
    ["docs/releases", pages["releases"], { requiredLink: "/docs/cli#cargo-source" }],
  ];
  for (const [route, html, requirements] of sourceInstallRoutes) {
    failures.push(...sourceInstallCopyFailures(route, html, requirements));
  }

  // Scoop is live (public scoop-bucket seed merged 2026-07-20).
  if (!installHtml.includes("scoop install ledgerful")) {
    failures.push(
      'Assert 23 FAIL [install]: Scoop live command missing — expected "scoop install ledgerful"',
    );
  }
  if (
    !installHtml.includes(
      "scoop bucket add ledgerful https://github.com/Ryan-AI-Studios/scoop-bucket",
    )
  ) {
    failures.push(
      "Assert 23 FAIL [install]: Scoop bucket-add command missing",
    );
  }

  // winget first package accepted 2026-07-30 — command must be present as live.
  if (!installHtml.includes("winget install Ledgerful.Ledgerful")) {
    failures.push(
      'Assert 23 FAIL [install]: winget live command missing — expected "winget install Ledgerful.Ledgerful"',
    );
  }
  if (!lower.includes("winget")) {
    failures.push(
      "Assert 23 FAIL [install]: winget channel must appear on /install",
    );
  }

  // Gatekeeper interim path (unsigned macOS artifacts).
  if (
    !installHtml.includes("xattr -d com.apple.quarantine") &&
    !lower.includes("quarantine")
  ) {
    failures.push(
      "Assert 23 FAIL [install]: macOS Gatekeeper/quarantine interim guidance missing",
    );
  }

  // One-line installers must not claim checksum verification they do not do
  // (engine install.sh / install.ps1 download + extract only).
  if (
    lower.includes("verifies the published checksum") ||
    lower.includes("verify the published sha-256") ||
    lower.includes("verify the published checksum")
  ) {
    failures.push(
      "Assert 23 FAIL [install]: one-line installers must not claim checksum verification (scripts do not re-check .sha256 sidecars)",
    );
  }

  // docs/cli must also document the live package-manager paths.
  const cliLower = pages["cli"].toLowerCase();
  if (!pages["cli"].includes("brew install Ryan-AI-Studios/tap/ledgerful")) {
    failures.push(
      'Assert 23 FAIL [docs/cli]: Homebrew live command missing',
    );
  }
  if (
    !pages["cli"].includes(
      "cargo binstall --git https://github.com/Ryan-AI-Studios/Ledgerful",
    )
  ) {
    failures.push(
      "Assert 23 FAIL [docs/cli]: cargo binstall live command missing",
    );
  }
  if (!pages["cli"].includes("scoop install ledgerful")) {
    failures.push(
      'Assert 23 FAIL [docs/cli]: Scoop live command missing',
    );
  }
  if (!pages["cli"].includes("winget install Ledgerful.Ledgerful")) {
    failures.push(
      'Assert 23 FAIL [docs/cli]: winget live command missing — expected "winget install Ledgerful.Ledgerful"',
    );
  }
  if (!cliLower.includes("winget")) {
    failures.push(
      "Assert 23 FAIL [docs/cli]: winget channel must be documented",
    );
  }
}

// ── Assert 22: /docs/policy-check — command, rules, base-branch, honest limit, permissions ──
// Track 0049-CiPolicyGates web slice (DoD-4).

{
  const page = pages["policy-check"];
  const lower = page.toLowerCase();

  if (!lower.includes("ledgerful policy check") && !lower.includes("policy check")) {
    failures.push(
      'Assert 22 FAIL [docs/policy-check]: "policy check" command not documented',
    );
  }

  for (const ruleId of [
    "require_signed_entries",
    "no_pending_tx",
    "verification_must_pass",
    "max_risk_without_adr",
    "fail_on",
  ]) {
    if (!page.includes(ruleId)) {
      failures.push(
        `Assert 22 FAIL [docs/policy-check]: built-in rule id "${ruleId}" missing`,
      );
    }
  }

  if (!lower.includes("base branch") && !lower.includes("base-branch")) {
    failures.push(
      "Assert 22 FAIL [docs/policy-check]: base-branch policy constraint not documented",
    );
  }
  if (lower.includes("bypass-proof")) {
    failures.push(
      'Assert 22 FAIL [docs/policy-check]: old "bypass-proof" claim returned',
    );
  }
  if (!lower.includes("cannot change the policy it is checked against")) {
    failures.push(
      "Assert 22 FAIL [docs/policy-check]: must state that a pull request cannot change the policy it is checked against",
    );
  }
  if (
    !lower.includes("protect the workflow") ||
    !lower.includes("make the check required")
  ) {
    failures.push(
      "Assert 22 FAIL [docs/policy-check]: must say a pull request can still edit the workflow, so protect the workflow and make the check required",
    );
  }

  if (
    !lower.includes("declared") ||
    !lower.includes("presented") ||
    !(
      lower.includes("not a compliance") ||
      lower.includes("compliance verdict") ||
      lower.includes("not a certification")
    )
  ) {
    failures.push(
      "Assert 22 FAIL [docs/policy-check]: honest-limit language missing (declared/presented + not certification)",
    );
  }

  for (const perm of ["contents: read", "pull-requests: read", "checks: write"]) {
    if (!lower.includes(perm)) {
      failures.push(
        `Assert 22 FAIL [docs/policy-check]: CI permission "${perm}" missing`,
      );
    }
  }

  if (!lower.includes("--format json") && !lower.includes("format json")) {
    failures.push(
      "Assert 22 FAIL [docs/policy-check]: JSON machine contract (--format json) not documented",
    );
  }

  // Must not overclaim compliance / certification (positive claims only —
  // "not a compliance certificate" / "not a certification" are allowed).
  for (const banned of ["you are compliant", "makes you compliant", "soc 2 certified"]) {
    if (lower.includes(banned)) {
      failures.push(
        `Assert 22 FAIL [docs/policy-check]: banned overclaim "${banned}"`,
      );
    }
  }

  // Availability honesty: prebuilt caveat or source-install path.
  if (
    !lower.includes("cargo install") &&
    !lower.includes("source install") &&
    !lower.includes("build from source")
  ) {
    failures.push(
      "Assert 22 FAIL [docs/policy-check]: install path (cargo install / source) missing",
    );
  }
}

// ── Assert 24: /docs/golden-path — 0070 DoD-5 ────────────────────────────────
// Canonical commands, two clocks, DEMO honesty, no compliance overclaim,
// install link, commercial CTA after 0069, public ledger out of stopwatch.

{
  const page = pages["golden-path"];
  const lower = page.toLowerCase();

  try {
    await verifyGoldenPathParity({
      root: process.cwd(),
      html: page,
      canonical: [
        goldenPathCanonicalSteps.demo,
        goldenPathCanonicalSteps.cd,
        goldenPathCanonicalSteps.signaturesChain,
        goldenPathCanonicalSteps.againstExport,
      ],
      bash: goldenPathBash,
      powershell: goldenPathPowerShell,
    });
  } catch (error) {
    failures.push(`Assert 24 FAIL [docs/golden-path]: ${error.message}`);
  }

  // Two clocks, never averaged
  if (!page.includes("T_proof") || !page.includes("T_first")) {
    failures.push(
      "Assert 24 FAIL [docs/golden-path]: T_proof and T_first clocks must both appear",
    );
  }
  if (!lower.includes("never average") && !lower.includes("never averaged")) {
    failures.push(
      "Assert 24 FAIL [docs/golden-path]: never-average two-clocks language missing",
    );
  }

  // Pin real measured numbers from review.md (no invented figures)
  for (const pin of ["5.31", "12.92", "2026-07-21"]) {
    if (!page.includes(pin)) {
      failures.push(
        `Assert 24 FAIL [docs/golden-path]: pinned timing/date "${pin}" missing`,
      );
    }
  }

  // DEMO / observe / disposable-key honesty
  for (const phrase of [
    "disposable",
    "observe",
    "synthetic",
    "not a certification",
  ]) {
    if (!lower.includes(phrase)) {
      failures.push(
        `Assert 24 FAIL [docs/golden-path]: honesty phrase "${phrase}" missing`,
      );
    }
  }

  // What you should see checklist surface
  if (!lower.includes("what you should see") || !lower.includes("crypto valid")) {
    failures.push(
      'Assert 24 FAIL [docs/golden-path]: "what you should see" checklist / CRYPTO VALID missing',
    );
  }
  for (const oldLabel of [
    "skeptic exit-criteria",
    "honesty (load-bearing)",
    "brand moment",
    "valid beat",
  ]) {
    if (lower.includes(oldLabel)) {
      failures.push(
        `Assert 24 FAIL [docs/golden-path]: old internal label "${oldLabel}" returned`,
      );
    }
  }

  // Install link (post-0068)
  if (!lower.includes('href="/install"') && !lower.includes("href=\\\"/install\\\"")) {
    // Built HTML may rewrite; also accept plain path text + Install CTA
    if (!lower.includes("/install") || !lower.includes("install ledgerful")) {
      failures.push(
        "Assert 24 FAIL [docs/golden-path]: install link/CTA missing",
      );
    }
  }

  // Commercial CTA (0069 shipped) — request path, not generic "review license" only
  if (
    !lower.includes("request commercial license") &&
    !lower.includes("mailto:legal@ledgerful.dev")
  ) {
    failures.push(
      "Assert 24 FAIL [docs/golden-path]: commercial license request CTA missing",
    );
  }

  // Public ledger is post-success / not in stopwatch
  if (
    !lower.includes("not in this stopwatch") &&
    !lower.includes("post-success")
  ) {
    failures.push(
      "Assert 24 FAIL [docs/golden-path]: public-ledger-out-of-stopwatch framing missing",
    );
  }

  // CLI-only default
  if (!lower.includes("cli-only") && !lower.includes("cli only")) {
    failures.push(
      "Assert 24 FAIL [docs/golden-path]: CLI-only default not stated",
    );
  }

  // Banned overclaims on this path (positive claims only — negation phrases
  // like "not a certification" are required and must not be treated as hits
  // on partial substrings such as "compliant" alone).
  for (const banned of [
    "you are compliant",
    "makes you compliant",
    "soc 2 certified",
    "soc2 certified",
  ]) {
    if (lower.includes(banned)) {
      // Allow only when the same sentence clearly negates certification.
      const idx = lower.indexOf(banned);
      const window = lower.slice(Math.max(0, idx - 40), idx + banned.length + 40);
      if (
        window.includes("not ") ||
        window.includes("never ") ||
        window.includes("not a ")
      ) {
        continue;
      }
      failures.push(
        `Assert 24 FAIL [docs/golden-path]: banned overclaim "${banned}"`,
      );
    }
  }

  // Must not claim control-mapping / 0048 certification on this path
  if (
    lower.includes("control lens") ||
    (lower.includes("control-mapping") && lower.includes("makes you"))
  ) {
    failures.push(
      "Assert 24 FAIL [docs/golden-path]: control-mapping compliance claim must not appear as positive claim",
    );
  }
}

// ── Assert 25: /docs/search - task guide sections and the long-line limit ─────

{
  const page = pages["search"];
  for (const heading of [
    "Pick the right search",
    "Try it",
    "Code and decisions are separate",
    "How results are found",
    "Keep the index current",
    "Limits",
    "From an AI assistant",
  ]) {
    if (!page.includes(heading)) {
      failures.push(`Assert 25 FAIL [docs/search]: section heading "${heading}" missing`);
    }
  }
  if (!page.includes("1,000-byte")) {
    failures.push("Assert 25 FAIL [docs/search]: the 1,000-byte long-line limit is not disclosed");
  }
  const pageText = getText(parseHtml(page)).replace(/\s+/g, " ").toLowerCase();
  if (
    !pageText.includes("older releases, v0.2.24 and earlier") ||
    !pageText.includes("v0.2.25 fixes this")
  ) {
    failures.push(
      'Assert 25 FAIL [docs/search]: the long-line limit must say "Older releases, v0.2.24 and earlier" and "v0.2.25 fixes this"',
    );
  }
  if (!page.includes("ledgerful --version")) {
    failures.push("Assert 25 FAIL [docs/search]: version check command missing");
  }
  const staleLimit = "includes examples, limits, and the 1,000-byte line limit";
  const indexPath = getText(parseHtml(pages["index"])).replace(/\s+/g, " ").toLowerCase();
  if (!indexPath.includes("includes examples and version-specific limits")) {
    failures.push(
      "Assert 25 FAIL [docs]: the search index card must describe version-specific limits",
    );
  }
  if (indexPath.includes(staleLimit)) {
    failures.push(
      "Assert 25 FAIL [docs]: the search index card still presents the 1,000-byte line limit as current",
    );
  }
  const searchDescription = (
    collectElements(
      parseHtml(page),
      (node) => node.tagName === "meta" && getAttr(node, "name") === "description",
    ).map((node) => getAttr(node, "content") ?? "")[0] ?? ""
  ).toLowerCase();
  if (!searchDescription.includes("includes examples and version-specific limits")) {
    failures.push(
      "Assert 25 FAIL [docs/search]: metadata must describe version-specific limits",
    );
  }
  if (searchDescription.includes(staleLimit)) {
    failures.push(
      "Assert 25 FAIL [docs/search]: metadata still presents the 1,000-byte line limit as current",
    );
  }
}

// ── Assert 26: /docs/change-review - worked example sections and honest limits ─

{
  const page = pages["change-review"];
  for (const heading of [
    "The edit",
    "What it can affect",
    "What changed in the dependencies",
    "What actually ran",
    "The signed record",
    "Try it on your own change",
  ]) {
    if (!page.includes(heading)) {
      failures.push(`Assert 26 FAIL [docs/change-review]: section heading "${heading}" missing`);
    }
  }
  for (const phrase of [
    "not tool output",
    "not by itself a defect",
    "number of test cases",
    "every affected test was included",
    "not altered since it was signed",
    "does not show that the code is right",
  ]) {
    if (!page.includes(phrase)) {
      failures.push(`Assert 26 FAIL [docs/change-review]: required statement "${phrase}" missing`);
    }
  }
  if (!page.includes("testCasesRun") || !page.includes("not-established")) {
    failures.push("Assert 26 FAIL [docs/change-review]: capture unknown fields are not shown");
  }
}

// ── Assert 27: /docs/coding-agents - recorded run sections and honest limits ──

{
  const page = pages["coding-agents"];
  for (const heading of [
    "Connect your agent",
    "Ask before editing",
    "Find out why",
    "Make the edit and check it",
    "Three kinds of answer",
    "What leaves your machine",
  ]) {
    if (!page.includes(heading)) {
      failures.push(`Assert 27 FAIL [docs/coding-agents]: section heading "${heading}" missing`);
    }
  }
  for (const phrase of [
    "sample repository",
    "separate local run",
    "hosted capture",
    "A script made the tool calls below. No agent conversation was recorded.",
    "does not test the connection",
    "example prompt you can try",
    "always unknown",
    "STORAGE_UNAVAILABLE",
    "ARCHITECTURE_STORAGE_UNAVAILABLE",
    "no new session is needed",
    "right before this check",
    "Ledgerful reports that gap instead of hiding it.",
    "boundary check still fails",
    "No MCP tool ran the tests here",
    "separate program",
    "its own model provider",
    "Tool responses are",
    "a line containing only ... marks lines omitted from a capture",
    "git commit -m",
    "staged the edit with git add -A first",
  ]) {
    const lowerPage = page.toLowerCase();
    if (!lowerPage.includes(phrase.toLowerCase())) {
      failures.push(`Assert 27 FAIL [docs/coding-agents]: required statement "${phrase}" missing`);
    }
  }
  if (!page.includes("mappingKind") || !page.includes("monthlyReport")) {
    failures.push("Assert 27 FAIL [docs/coding-agents]: missing test mapping context not shown");
  }
  if (!page.includes("Recorded verification commands") || page.includes("durationMs")) {
    failures.push(
      "Assert 27 FAIL [docs/coding-agents]: verify must show the table without the JSON block",
    );
  }
  if (pages["mcp"].includes("recorded local run with Claude Code and Codex")) {
    failures.push(
      "Assert 27 FAIL [docs/mcp]: must not claim Claude Code or Codex made the recorded tool calls",
    );
  }
  for (const href of ["/docs/mcp", "/docs/change-review"]) {
    if (!page.includes(`href="${href}"`)) {
      failures.push(`Assert 27 FAIL [docs/coding-agents]: link to ${href} missing`);
    }
  }
  for (const [slug, href] of [
    ["mcp", "/docs/coding-agents"],
    ["change-review", "/docs/coding-agents"],
    ["dependency-baselines", "/docs/coding-agents"],
    ["index", "/docs/coding-agents"],
  ]) {
    const pageHtml = pages[slug] ?? "";
    if (!pageHtml.includes(`href="${href}"`)) {
      failures.push(`Assert 27 FAIL [docs/${slug}]: link to ${href} missing`);
    }
  }
  if (!pages["mcp"].includes("Predicts the verification plan for current changes and runs nothing.")) {
    failures.push("Assert 27 FAIL [docs/mcp]: verify_plan description is not corrected");
  }
  const mcpText = getText(parseHtml(pages["mcp"])).replace(/\s+/g, " ").toLowerCase();
  if (mcpText.includes("layout.root")) {
    failures.push(
      'Assert 27 FAIL [docs/mcp]: "layout.root" must be described as "the repository root"',
    );
  }
  if (!mcpText.includes("the repository root")) {
    failures.push(
      'Assert 27 FAIL [docs/mcp]: "the repository root" wording is missing',
    );
  }
}

// ── Assert 28: public ledger counts and limits on home, /ledger and docs ─────

{
  const ledgerEntries = readFileSync(
    join(process.cwd(), "public", "ledger", "entries.ndjson"),
    "utf8",
  )
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  let version1 = 0;
  let version2 = 0;
  for (const entry of ledgerEntries) {
    const version = entry.sig_version == null ? 1 : Number(entry.sig_version);
    if (Number.isFinite(version) && version >= 2) version2 += 1;
    else version1 += 1;
  }
  for (const [route, html] of [
    ["home", homepageHtml],
    ["ledger", ledgerHtml],
    ["docs/public-ledger", pages["public-ledger"]],
  ]) {
    const text = getText(parseHtml(html)).replace(/\s+/g, " ").toLowerCase();
    for (const phrase of [
      `${ledgerEntries.length} entries`,
      `${version1} version 1 entries`,
      `${version2} version 2 entries`,
      "cannot be fully checked from the public copy because some signed fields are removed",
      ...(route === "home"
        ? []
        : ["checks the ledger of the repository you run it in", "does not check the downloaded bundle"]),
    ]) {
      if (!text.includes(phrase)) {
        failures.push(`Assert 28 FAIL [${route}]: public ledger copy is missing "${phrase}"`);
      }
    }
  }
}

// ── Assert 29: /docs/public-ledger qualifies default signing and the snapshot limits ──

{
  const text = getText(parseHtml(pages["public-ledger"])).replace(/\s+/g, " ").toLowerCase();
  for (const phrase of [
    "editorial snapshot",
    "signed with ed25519 by default",
    "if signing fails and signing is not required",
    "recorded without a signature",
    "signed version 1 entries",
    "entry without a signature is not verified",
    "cannot be fully checked from the public copy because some signed fields are removed",
    "does not check the downloaded bundle",
  ]) {
    if (!text.includes(phrase)) {
      failures.push(`Assert 29 FAIL [docs/public-ledger]: required statement "${phrase}" missing`);
    }
  }
  for (const oldClaim of [
    "every entry carries",
    "every entry is signed",
    "every ledger entry is ed25519-signed",
    "each ledger entry is ed25519-signed",
  ]) {
    if (text.includes(oldClaim)) {
      failures.push(`Assert 29 FAIL [docs/public-ledger]: unqualified signing claim "${oldClaim}" returned`);
    }
  }
}

// ── Results ───────────────────────────────────────────────────────────────────

if (failures.length > 0) {
  console.error("\ncheck-docs-truth: FAILED\n");
  failures.forEach((f) => console.error(" ", f));
  process.exit(1);
} else {
  console.log("check-docs-truth: all assertions passed ✓");
}
