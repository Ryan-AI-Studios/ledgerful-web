// Make the pulled environment usable for the indexing policy.
//
// `vercel pull` does not decrypt environment variables that are marked
// sensitive: it writes the literal `[SENSITIVE]` into `.vercel/.env.<target>.local`.
// `NEXT_PUBLIC_ALLOW_INDEXING` is such a variable, so a CI-hosted prebuilt
// Production build saw `[SENSITIVE]`, `isIndexingAllowed` returned false, and the
// artifact baked `Disallow: /` (2026-12-10, build 48476021654 refused by the
// new context gate before it could ship).
//
// A public `NEXT_PUBLIC_*` flag cannot usefully be secret: its value ships in the
// client bundle anyway. For a Production build from `main`, the indexing intent
// is the recorded launch decision (conductor 0027-WebLaunchGate: public canonical
// Production pages indexable), so this replaces the unusable placeholder with the
// intent value. It never touches a real pulled value: a non-placeholder setting
// is left exactly as the project has it, and a genuine `false` still fails the
// context gate instead of being overridden.
//
// Usage: node scripts/normalize-pulled-indexing-env.mjs <preview|production>
// Exit: 0 unchanged or normalized, 2 invalid target or missing file.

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
  console.log(`normalize-pulled-indexing-env: ${target} stays noindex; nothing to do`);
  process.exit(0);
}

const lines = text.split(/\r?\n/);
let replaced = 0;
let present = false;
const rewritten = lines.map((line) => {
  const match = line.match(new RegExp(`^${KEY}\\s*=\\s*(.*)$`));
  if (!match) return line;
  present = true;
  const raw = match[1].trim();
  const unquoted = raw.replace(/^"([\s\S]*)"$/, "$1").replace(/^'([\s\S]*)'$/, "$1");
  if (unquoted !== PLACEHOLDER) return line;
  replaced += 1;
  return `${KEY}="true"`;
});

if (!present) {
  rewritten.push(`${KEY}="true"`);
  console.log(`normalize-pulled-indexing-env: ${KEY} was absent from ${file}; added the Production intent value "true"`);
} else if (replaced > 0) {
  console.log(`normalize-pulled-indexing-env: replaced the ${JSON.stringify(PLACEHOLDER)} placeholder for ${KEY} with the Production intent value "true"`);
} else {
  console.log(`normalize-pulled-indexing-env: ${KEY} is a readable pulled value; left unchanged`);
}

const output = rewritten.join("\n");
if (output !== text) writeFileSync(file, output);
