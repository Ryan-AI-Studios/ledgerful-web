// Make the pulled environment usable for the indexing policy.
//
// `vercel pull` does not decrypt environment variables marked sensitive: it writes
// the literal `[SENSITIVE]` into `.vercel/.env.<target>.local`.
// `NEXT_PUBLIC_ALLOW_INDEXING` is such a variable, so a CI-hosted prebuilt
// Production build saw `[SENSITIVE]`, `isIndexingAllowed` returned false, and the
// artifact baked `Disallow: /` (2026-12-10, build 48476021654 refused by the new
// context gate before it could ship).
//
// A public `NEXT_PUBLIC_*` flag cannot usefully be secret: its value ships in the
// client bundle. For a Production build from `main`, the indexing intent is the
// recorded launch decision (conductor 0027-WebLaunchGate: public canonical
// Production pages indexable), so the placeholder is replaced with the intent
// value. A readable pulled value is left exactly as the project has it; a missing
// key is added and reported. The source is printed for the workflow to record in
// `buildContext`, so the deploy record shows where the value came from.
//
// Ambiguous input is refused rather than guessed: duplicate keys, an unparsable
// line, or a placeholder in an unexpected form stops the build with a message.
//
// Usage: node scripts/normalize-pulled-indexing-env.mjs <preview|production>
// Output: one `source=<placeholder|absent|readable|unchanged>` line on stdout.
// Exit: 0 handled, 2 invalid target or missing file, 3 ambiguous input.

import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";

const KEY = "NEXT_PUBLIC_ALLOW_INDEXING";
const PLACEHOLDER = "[SENSITIVE]";
const TARGETS = new Set(["preview", "production"]);

const target = process.argv[2];
if (!target || !TARGETS.has(target)) {
  console.error(`normalize-pulled-indexing-env: target must be one of ${[...TARGETS].join(", ")}, got ${JSON.stringify(target ?? "")}`);
  process.exit(2);
}

const file = `.vercel/.env.${target}.local`;
let text;
try {
  text = readFileSync(file, "utf8");
} catch (error) {
  console.error(`normalize-pulled-indexing-env: cannot read ${file}: ${error.message}`);
  process.exit(2);
}

// Production is the only target whose policy is "indexable"; Preview must stay
// noindex, so its placeholder already resolves to the right behaviour.
if (target !== "production") {
  console.error(`normalize-pulled-indexing-env: ${target} stays noindex; nothing to do`);
  console.log("source=unchanged");
  process.exit(0);
}

// `.env` lines can carry a BOM, `export `, indentation and inline comments; the
// sibling writer (`write-vercel-check-env.mjs`) accepts all of them, so a match
// that only understands the canonical form would append a duplicate key.
function normalized(line) {
  return line.replace(/^\uFEFF/, "").replace(/^\s*export\s+/, "").trimStart();
}

function assignmentValue(line) {
  const match = normalized(line).match(new RegExp(`^${KEY}\\s*=\\s*(.*)$`));
  if (!match) return null;
  const raw = match[1].trim();
  if (raw.startsWith('"') || raw.startsWith("'")) {
    const quote = raw[0];
    const close = raw.indexOf(quote, 1);
    if (close === -1) return { value: raw, malformed: true };
    const trailing = raw.slice(close + 1).trim();
    return { value: raw.slice(1, close), malformed: trailing !== "" && !trailing.startsWith("#") };
  }
  return { value: raw.replace(/\s+#.*$/, "").trim(), malformed: false };
}

const lines = text.split(/\r?\n/);
const occurrences = [];
for (const [index, line] of lines.entries()) {
  if (assignmentValue(line) !== null) occurrences.push(index);
}

if (occurrences.length > 1) {
  console.error(`normalize-pulled-indexing-env: ${file} declares ${KEY} more than once; refusing to guess`);
  process.exit(3);
}

let source;
if (occurrences.length === 0) {
  const base = text === "" || text.endsWith("\n") ? text : `${text}\n`;
  writeFileSync(file, `${base}${KEY}="true"\n`);
  source = "absent";
  console.error(`normalize-pulled-indexing-env: ${KEY} was absent from ${file}; added the Production intent value "true"`);
} else {
  const index = occurrences[0];
  const parsed = assignmentValue(lines[index]);
  if (parsed.malformed) {
    console.error(`normalize-pulled-indexing-env: ${KEY} has an unexpected form in ${file}; refusing to guess`);
    process.exit(3);
  }
  if (parsed.value === PLACEHOLDER) {
    lines[index] = `${KEY}="true"`;
    writeFileSync(file, lines.join("\n"));
    source = "placeholder";
    console.error(`normalize-pulled-indexing-env: replaced the ${JSON.stringify(PLACEHOLDER)} placeholder for ${KEY} with the Production intent value "true"`);
  } else {
    source = "readable";
    console.error(`normalize-pulled-indexing-env: ${KEY} is a readable pulled value; left unchanged`);
  }
}

console.log(`source=${source}`);
