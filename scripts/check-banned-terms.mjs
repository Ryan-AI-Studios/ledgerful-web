// check-banned-terms.mjs
//
// Deterministic banned-term gate for Track 0052-MarketingContentPipeline.
// Scans customer-facing Markdown/TSX/TS assets against a combined banned-term
// list (Claims Register D10 + 0027 positioning terms + AI-tell fixed strings),
// exits non-zero on any hit, and names the file + line + term.
//
// Disclaimer exception: a clause (split by line, ". ", "; ", or ", ") that
// contains a negation/disclaimer phrase ("not ", "do not ", "does not ",
// "never", "are not ", "is not ", "we are not", "no claim", "not a ") is
// skipped. Affirmative clauses mixed with negated clauses on the same line are
// still caught.
//
// The 0668 plain-wording regression terms are instead matched over normalised
// whole-file text so line wraps, JSX {" "} joins and string concatenation
// (" + ") cannot hide them. The internal label "honesty fence" is never
// exempted by the negation rule.

import { readdir, readFile } from "node:fs/promises";
import { resolve, relative } from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_ROOTS = [
  "src/app",
  "src/components",
  "src/lib/content",
];

const PUBLIC_EVIDENCE_ROOT = "public";

// Combined banned-term list. Sources:
// 1. Claims Register D10 terms: tamper-proof, immutable, blockchain-grade
// 2. 0027 positioning terms (scripts/lib/positioning-terms.mjs)
// 3. AI-tell fixed strings from humanize-marketing-copy skill blacklist.md
//    Tier 1 classics + promotional inflation + corporate abstraction
// Substrings that are allowed even when they contain a banned term. These
// are web platform API names or engine track names, not marketing copy.
const API_CONTEXT_ALLOWLIST = Object.freeze([
  { pattern: /window\.crypto/gi },
  { pattern: /crypto\.subtle/gi },
  { pattern: /E1-CRYPTO/g },
  // Exact product stdout from `ledgerful demo` (track 0070).
  { pattern: /CRYPTO VALID/g },
  // Exact product CLI phrase from `ledgerful doctor` sig-pin finding (0168 exhibit).
  { pattern: /crypto-valid signatures/gi },
  // Engine module path citation (0072 honesty / proveClaims).
  { pattern: /crypto\.rs/g },
]);

const BANNED_TERMS = Object.freeze([
  // D10 terms from Claims Register
  { term: "tamper-proof", pattern: /\btamper-proof\b/i },
  { term: "immutable", pattern: /\bimmutable\b/i },
  { term: "blockchain-grade", pattern: /\bblockchain-grade\b/i },

  // 0027 positioning terms
  { term: "blockchain", pattern: /\bblockchain\b/i },
  { term: "web3", pattern: /\bweb3\b/i },
  { term: "smart contract", pattern: /\bsmart\s+contract\b/i },
  { term: "wallet", pattern: /\bwallet\b/i },
  { term: "NFT", pattern: /\bNFT\b/i },
  { term: "on-chain", pattern: /\bon-chain\b/i },
  { term: "tokenomics", pattern: /\btokenomics\b/i },
  // "crypto" is allowed when it is part of a web platform API context
  // (window.crypto, crypto.subtle) or an engine track name (E1-CRYPTO).
  { term: "crypto", pattern: /\bcrypto\b/i },

  // AI-tell fixed strings — Tier 1 classics
  { term: "delve", pattern: /\bdelve\b/i },
  { term: "tapestry", pattern: /\btapestry\b/i },
  { term: "testament", pattern: /\btestament\b/i },
  { term: "underscore", pattern: /\bunderscore\b/i },
  { term: "pivotal", pattern: /\bpivotal\b/i },
  { term: "multifaceted", pattern: /\bmultifaceted\b/i },
  { term: "intricate", pattern: /\bintricate\b/i },
  { term: "plethora", pattern: /\bplethora\b/i },
  { term: "myriad", pattern: /\bmyriad\b/i },
  { term: "realm", pattern: /\brealm\b/i },
  { term: "palpable", pattern: /\bpalpable\b/i },
  { term: "camaraderie", pattern: /\bcamaraderie\b/i },
  { term: "vibrant", pattern: /\bvibrant\b/i },
  { term: "nestled", pattern: /\bnestled\b/i },
  { term: "boasts", pattern: /\bboasts\b/i },
  { term: "thriving", pattern: /\bthriving\b/i },
  { term: "captivate", pattern: /\bcaptivate\b/i },
  { term: "groundbreaking", pattern: /\bgroundbreaking\b/i },
  { term: "indelible", pattern: /\bindelible\b/i },

  // AI-tell fixed strings — promotional inflation
  { term: "elevate", pattern: /\belevate\b/i },
  { term: "unlock", pattern: /\bunlock\b/i },
  { term: "empower", pattern: /\bempower\b/i },
  { term: "unleash", pattern: /\bunleash\b/i },
  { term: "embark", pattern: /\bembark\b/i },
  { term: "seamless", pattern: /\bseamless\b/i },
  { term: "seamlessly", pattern: /\bseamlessly\b/i },
  { term: "robust", pattern: /\brobust\b/i },
  { term: "leverage", pattern: /\bleverage\b/i },
  { term: "paradigm", pattern: /\bparadigm\b/i },
  { term: "synergy", pattern: /\bsynergy\b/i },
  { term: "streamline", pattern: /\bstreamline\b/i },
  { term: "holistic", pattern: /\bholistic\b/i },
  { term: "harness", pattern: /\bharness\b/i },
  { term: "utilize", pattern: /\butilize\b/i },

  // AI-tell fixed strings — corporate abstraction
  { term: "showcase", pattern: /\bshowcase\b/i },
  { term: "endeavor", pattern: /\bendeavor\b/i },
  { term: "facilitate", pattern: /\bfacilitate\b/i },
  { term: "ascertain", pattern: /\bascertain\b/i },

  // 0048 compliance-claim terms (affirmative form; disclaimer exemption handles negated uses)
  { term: "compliant", pattern: /\bcompliant\b/i },
  { term: "certified", pattern: /\bcertified\b/i },
  { term: "audited", pattern: /\baudited\b/i },
  { term: "compliance attestation", pattern: /\bcompliance attestation\b/i },
]);

// 0668 plain-wording regressions: old wrong claims and internal labels must not
// return. These are scanned over the whole file after normalisation.
export const WHOLE_FILE_BANNED_TERMS = Object.freeze([
  {
    term: "bypass-proof",
    pattern: /\bbypass\s*[- ]\s*proof\b/i,
    allowNegatedClause: true,
  },
  {
    term: "honesty fence",
    pattern: /\bhonest(?:y)?\s*[- ]\s*fence\b/i,
    allowNegatedClause: false,
  },
  {
    term: "Every ledger entry is Ed25519-signed",
    pattern: /\b(?:every|each)\s+ledger\s+entry\s+is\s+ed25519\s*[- ]\s*signed\b/i,
    allowNegatedClause: true,
  },
  {
    term: "Every entry carries a real Ed25519 signature",
    pattern: /\b(?:every|each)\s+entry\s+carries\s+a\s+real\s+ed25519\s+signature\b/i,
    allowNegatedClause: true,
  },
]);

const includedExtensions = /\.(?:[cm]?[jt]sx?|mdx?|json|txt)$/i;

const NEGATION_MARKERS = Object.freeze([
  "not ",
  "do not ",
  "does not ",
  "never",
  "are not ",
  "is not ",
  "we are not",
  "no claim",
  "not a ",
]);

function isNegatedClause(clause) {
  const lower = clause.toLowerCase();
  return NEGATION_MARKERS.some((marker) => lower.includes(marker));
}

/**
 * Blank out fenced code blocks (including the fence lines) while preserving
 * every character offset and newline, so line numbers stay stable.
 */
function scrubFencedCode(content) {
  const lines = content.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let inCodeFence = false;
  return lines
    .map((line) => {
      const hasNewline = line.endsWith("\n");
      const body = hasNewline ? line.slice(0, -1) : line;
      if (body.trim().startsWith("```")) {
        inCodeFence = !inCodeFence;
        return " ".repeat(body.length) + (hasNewline ? "\n" : "");
      }
      if (inCodeFence) {
        return " ".repeat(body.length) + (hasNewline ? "\n" : "");
      }
      return line;
    })
    .join("");
}

function buildLineMap(content) {
  const lines = new Array(content.length);
  let line = 1;
  for (let i = 0; i < content.length; i++) {
    lines[i] = line;
    if (content[i] === "\n") line++;
  }
  return lines;
}

function replaceWithLineMap(source, regex, replacementForMatch) {
  const { text, lines } = source;
  const outChars = [];
  const outLines = [];
  let last = 0;
  for (const match of text.matchAll(regex)) {
    const start = match.index;
    for (let i = last; i < start; i++) {
      outChars.push(text[i]);
      outLines.push(lines[i]);
    }
    const replacement = replacementForMatch(match);
    const line = lines[start] ?? lines[start - 1] ?? 1;
    for (let i = 0; i < replacement.length; i++) {
      outChars.push(replacement[i]);
      outLines.push(line);
    }
    last = start + match[0].length;
  }
  for (let i = last; i < text.length; i++) {
    outChars.push(text[i]);
    outLines.push(lines[i]);
  }
  return { text: outChars.join(""), lines: outLines };
}

/**
 * Normalise whole-file text so line wraps, JSX {" "} joins and JS string
 * concatenation (" + ") cannot split a regression phrase.
 */
function normaliseForWholeFileScan(content) {
  const scrubbed = scrubFencedCode(content);
  let source = { text: scrubbed, lines: buildLineMap(scrubbed) };
  // JSX literal joins such as {" "} become a single space.
  source = replaceWithLineMap(
    source,
    /\{\s*(["'`])\s*\1\s*\}/g,
    () => " ",
  );
  // Adjacent JS string literals joined with + become one run of text.
  source = replaceWithLineMap(
    source,
    /(["'`])\s*\+\s*(["'`])/g,
    () => "",
  );
  // Any whitespace run (including newlines and indentation) becomes one space.
  source = replaceWithLineMap(source, /\s+/g, () => " ");
  return source;
}

function checkWholeFileBannedTerms(content) {
  const { text, lines } = normaliseForWholeFileScan(content);
  const clauseSeparator = /(?:\.\s+|;\s+|,\s+)/g;
  const clauses = [];
  let last = 0;
  let separator;
  while ((separator = clauseSeparator.exec(text)) !== null) {
    clauses.push({ start: last, text: text.slice(last, separator.index) });
    last = separator.index + separator[0].length;
  }
  clauses.push({ start: last, text: text.slice(last) });

  const violations = [];
  for (const clause of clauses) {
    const clauseText = clause.text;
    if (!clauseText.trim()) continue;
    const negated = isNegatedClause(clauseText);
    for (const { term, pattern, allowNegatedClause } of WHOLE_FILE_BANNED_TERMS) {
      if (negated && allowNegatedClause) continue;
      pattern.lastIndex = 0;
      const match = pattern.exec(clauseText);
      if (!match) continue;
      const matchIndex = clause.start + match.index;
      violations.push({
        line: lines[matchIndex] ?? 1,
        term,
        excerpt: clauseText.trim(),
      });
    }
  }
  return violations;
}

function checkBannedTermsInLineText(text) {
  const violations = [];
  const clauses = text.split(/\r?\n|\.\s+|;\s+|,\s+/);

  for (const clause of clauses) {
    if (isNegatedClause(clause)) continue;
    for (const { term, pattern } of BANNED_TERMS) {
      pattern.lastIndex = 0;
      if (!pattern.test(clause)) continue;
      // Allow the term when it appears only as part of a web platform API
      // context (window.crypto, crypto.subtle) or as an engine track name.
      let scrubbed = clause;
      for (const allowed of API_CONTEXT_ALLOWLIST) {
        scrubbed = scrubbed.replace(allowed.pattern, "__allowed__");
      }
      pattern.lastIndex = 0;
      if (pattern.test(scrubbed)) {
        violations.push({ term, clause: clause.trim() });
      }
    }
  }

  return violations;
}

/**
 * Pure check over one file's text. Ordinary banned terms keep the existing
 * line-by-clause negation rule; the 0668 regression entries are matched over
 * normalised whole-file text.
 */
export function checkBannedTermsInText(content) {
  const violations = [];
  const scrubbed = scrubFencedCode(content);
  const lines = scrubbed.split(/\r?\n/);
  lines.forEach((line, index) => {
    const lineViolations = checkBannedTermsInLineText(line);
    for (const violation of lineViolations) {
      violations.push({
        line: index + 1,
        term: violation.term,
        excerpt: violation.clause,
      });
    }
  });
  violations.push(...checkWholeFileBannedTerms(content));
  violations.sort((a, b) => a.line - b.line);
  return violations;
}

async function collectFiles(directory, extensions) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return [];
  }

  const files = [];
  for (const entry of entries) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(path, extensions)));
    } else if (entry.isFile() && extensions.test(entry.name)) {
      files.push({
        path: relative(process.cwd(), path).replaceAll("\\", "/"),
        content: await readFile(path, "utf8"),
      });
    }
  }
  return files;
}

async function collectPublicEvidenceFiles(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return [];
  }

  const files = [];
  for (const entry of entries) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectPublicEvidenceFiles(path)));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
      files.push({
        path: relative(process.cwd(), path).replaceAll("\\", "/"),
        content: await readFile(path, "utf8"),
      });
    }
  }
  return files;
}

async function main() {
  const defaultFiles = (
    await Promise.all(
      DEFAULT_ROOTS.map((root) => collectFiles(resolve(root), includedExtensions)),
    )
  ).flat();

  const publicFiles = await collectPublicEvidenceFiles(resolve(PUBLIC_EVIDENCE_ROOT));
  const files = [...defaultFiles, ...publicFiles];

  const violations = [];

  for (const file of files) {
    for (const violation of checkBannedTermsInText(file.content)) {
      violations.push({
        path: file.path,
        line: violation.line,
        term: violation.term,
        excerpt: violation.excerpt,
      });
    }
  }

  if (violations.length > 0) {
    console.error("Banned-term check failed:");
    for (const violation of violations) {
      console.error(
        `  ${violation.path}:${violation.line} [${violation.term}] ${violation.excerpt}`,
      );
    }
    process.exit(1);
  }

  console.log(`Banned-term check passed (${files.length} files scanned).`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  await main();
}
