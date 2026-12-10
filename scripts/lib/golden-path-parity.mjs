import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "parse5";

// Immutable engine source: docs/golden-path.md at 2f2f52162fe528e09eaf94e9f4cefa9da9482875.
// Refresh procedure and Git blob identity are recorded in docs/golden-path-vendor.md.
const VENDOR = "vendor/ledgerful/golden-path.md";
const VENDOR_SHA256 = "0df8c4792846450b9223ced407972f858fc0dcabd141854a8cb8a0669e997198";
const VENDOR_GIT_BLOB = "3598680fbcda0314c7fd3b08b321e3815fda4247";

function normalizeNewlines(value) {
  if (typeof value !== "string") throw new Error("Golden path input must be text");
  const normalized = value.replaceAll("\r\n", "\n");
  if (normalized.includes("\r")) throw new Error("Golden path contains a bare carriage return");
  return normalized;
}

function oneSection(text, title, fence) {
  const heading = `${title}\n`;
  const start = text.indexOf(heading);
  if (start < 0 || text.indexOf(heading, start + heading.length) !== -1) {
    throw new Error(`Golden path guide must contain exactly one ${title} section`);
  }
  const rest = text.slice(start + heading.length);
  const next = rest.search(/^#{2,3} /m);
  const section = next < 0 ? rest : rest.slice(0, next);
  const fences = [...section.matchAll(/^```([^\n]*)\n([\s\S]*?)^```\s*$/gm)];
  if (fences.length !== 1 || fences[0][1] !== fence) {
    throw new Error(`Golden path guide ${title} must contain one ${fence} block`);
  }
  return fences[0][2];
}

function lines(value, label, comments = false) {
  const raw = normalizeNewlines(value).split("\n");
  if (raw.at(-1) === "") raw.pop();
  const result = comments ? raw.filter((line) => line !== "" && !line.startsWith("#")) : raw;
  if (result.length !== 4 || result.some((line) => !line || line.trim() !== line)) {
    throw new Error(`${label}: expected exactly four whole command lines`);
  }
  return result;
}

function same(actual, expected, label) {
  if (actual.length !== expected.length || actual.some((line, i) => line !== expected[i])) {
    throw new Error(`${label}: commands differ from the pinned canonical sequence`);
  }
}

function children(node) {
  return node.childNodes ?? [];
}
function attr(node, name) {
  return (node.attrs ?? []).find((item) => item.name === name)?.value;
}
function hiddenNode(node) {
  return attr(node, "hidden") !== undefined ||
    (attr(node, "aria-hidden") ?? "").toLowerCase() === "true" ||
    attr(node, "inert") !== undefined ||
    /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|content-visibility\s*:\s*hidden)\b/i.test(attr(node, "style") ?? "");
}
function walk(node, visit, hidden = false) {
  const unavailable = hidden || hiddenNode(node);
  visit(node, unavailable);
  for (const child of children(node)) walk(child, visit, unavailable);
}
function renderedBlocks(html) {
  const document = parse(html);
  const labels = ["Golden path PowerShell commands", "Golden path Bash commands"];
  const found = [];
  walk(document, (node, hidden) => {
    const label = attr(node, "aria-label");
    if (!labels.includes(label)) return;
    if (hidden) throw new Error(`Rendered ${label} is hidden`);
    const preNodes = [];
    walk(node, (child, childHidden) => {
      if (child.tagName === "pre") preNodes.push({ node: child, hidden: childHidden });
    });
    if (preNodes.length !== 1 || preNodes[0].hidden) throw new Error(`Rendered ${label} requires one visible pre`);
    const codes = children(preNodes[0].node).filter((child) => child.tagName === "code");
    if (codes.length !== 1 || hiddenNode(codes[0])) {
      throw new Error(`Rendered ${label} requires one visible pre/code`);
    }
    const extras = children(preNodes[0].node).filter((child) => child !== codes[0]);
    if (extras.some((child) => child.nodeName !== "#text" || child.value.trim() !== "")) {
      throw new Error(`Rendered ${label} contains content outside its code block`);
    }
    const commandText = children(codes[0]);
    if (commandText.some((child) => child.nodeName !== "#text")) {
      throw new Error(`Rendered ${label} requires plain command text`);
    }
    found.push({ label, text: commandText.map((child) => child.value).join("") });
  });
  if (found.length !== 2 || found.some((block, i) => block.label !== labels[i])) {
    throw new Error("Rendered golden path requires one PowerShell block followed by one Bash block");
  }
  return found;
}

// This pure layer is exported for deterministic negative fixtures. The normal
// production entry point below checks the raw vendor pin before calling it.
export function assertGoldenPathContents({ guide, html, canonical, bash, powershell }) {
  const text = normalizeNewlines(guide);
  const source = lines(oneSection(text, "## Canonical path (already-installed → VALID + openable bundle)", "text"), "Guide canonical", true);
  const sourcePowershell = lines(oneSection(text, "### PowerShell (copy-paste)", "powershell"), "Guide PowerShell");
  const sourceBash = lines(oneSection(text, "### Bash (copy-paste)", "bash"), "Guide Bash");
  if (!Array.isArray(canonical) || canonical.length !== 4 || canonical.some((line) => typeof line !== "string")) {
    throw new Error("Web canonical must contain four command strings");
  }
  same(canonical.map(normalizeNewlines), source, "Web canonical");

  // These exact transformations are the reviewed shell boundary, not shell
  // execution or an assumption that two separately copied blocks are correct.
  const canonicalShape = [
    "ledgerful demo --keep --output ./ledgerful-demo",
    "cd ./ledgerful-demo",
    "ledgerful verify --signatures --chain",
    "ledgerful verify --signatures --against-export ./ledgerful-DEMO-evidence.zip",
  ];
  same(source, canonicalShape, "Guide canonical shape");
  const allowedPowershell = [
    "ledgerful demo --keep --output .\\ledgerful-demo",
    "Set-Location .\\ledgerful-demo",
    source[2],
    "ledgerful verify --signatures --against-export .\\ledgerful-DEMO-evidence.zip",
  ];
  same(sourcePowershell, allowedPowershell, "Guide PowerShell adaptation");
  same(sourceBash, source, "Guide Bash adaptation");
  same(lines(powershell, "Web PowerShell"), allowedPowershell, "Web PowerShell");
  same(lines(bash, "Web Bash"), source, "Web Bash");
  const blocks = renderedBlocks(html);
  same(lines(blocks[0].text, "Rendered PowerShell"), allowedPowershell, "Rendered PowerShell");
  same(lines(blocks[1].text, "Rendered Bash"), source, "Rendered Bash");
}

export async function verifyGoldenPathParity({ root, html, canonical, bash, powershell }) {
  const raw = await readFile(path.join(root, VENDOR));
  const sha256 = createHash("sha256").update(raw).digest("hex");
  const gitBlob = createHash("sha1").update(`blob ${raw.length}\0`).update(raw).digest("hex");
  if (sha256 !== VENDOR_SHA256 || gitBlob !== VENDOR_GIT_BLOB) {
    throw new Error("Golden path vendored guide does not match its raw source pin");
  }
  let guide;
  try {
    guide = new TextDecoder("utf-8", { fatal: true }).decode(raw);
  } catch {
    throw new Error("Golden path vendored guide is not valid UTF-8");
  }
  assertGoldenPathContents({ guide, html, canonical, bash, powershell });
}
