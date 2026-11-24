import { readFile } from "node:fs/promises";
import process from "node:process";
import { parse } from "parse5";
import { readBuildHtmlInventory } from "./lib/deployment-artifacts.mjs";
import { findPositioningViolations } from "./lib/positioning-terms.mjs";

const expectedBuildId = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GITHUB_SHA ?? "ledgerful-local-build";
const allHtml = await readBuildHtmlInventory(expectedBuildId);

// The public ledger detail pages render signed historical content.
const ledgerDetail = /^\/ledger\/[0-9a-f-]{36}$/i;

function renderedText(html) {
  const document = parse(html);
  const text = [];
  const stack = [document];

  while (stack.length > 0) {
    const node = stack.pop();
    if (node.nodeName === "#text") text.push(node.value);
    if (
      node.childNodes &&
      node.tagName !== "script" &&
      node.tagName !== "style"
    ) {
      stack.push(...node.childNodes);
    }
  }

  return text.reverse().join("\n");
}

const scanned = [];
let skippedLedgerEntries = 0;

for (const [route, file] of allHtml) {
  if (ledgerDetail.test(route)) {
    skippedLedgerEntries += 1;
    continue;
  }
  scanned.push({
    path: file.replaceAll("\\", "/"),
    content: renderedText(await readFile(file, "utf8")),
  });
}

const violations = findPositioningViolations(scanned);

if (violations.length > 0) {
  console.error("Rendered positioning vocabulary check failed:");
  for (const violation of violations) {
    console.error(
      `- ${violation.path}:${violation.line} [${violation.term}] ${violation.excerpt}`,
    );
  }
  process.exit(1);
}

console.log(
  `Rendered positioning vocabulary check passed (${scanned.length} pages` +
    (skippedLedgerEntries > 0
      ? `; skipped ${skippedLedgerEntries} public-ledger entry pages with real signed content`
      : "") +
    `).`,
);
