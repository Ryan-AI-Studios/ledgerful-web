// Write a shell-safe subset of the environment Vercel pulls.
//
// `vercel pull` writes `.vercel/.env.<target>.local` in dotenv format with the
// project's real values. Sourcing that file directly would evaluate `$(...)`,
// backticks and `$VAR` inside double-quoted values - a value containing shell
// syntax would execute on the runner - and `set -a` would export every pulled
// secret into the checks' environment.
//
// This writes only the keys the post-build checks need, as POSIX single-quoted
// assignments, so nothing is expanded when the file is sourced. It also refuses
// to proceed unless the pulled environment actually belongs to the requested
// target: a preview environment misconfigured with VERCEL_ENV=production and
// indexing allowed would otherwise certify an indexable preview artifact.
//
// Usage: node scripts/write-vercel-check-env.mjs <preview|production> [output]
// Exit: 0 written, 2 invalid target or missing/ mismatched pulled env.

import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";

const TARGETS = new Set(["preview", "production"]);

const target = process.argv[2];
const output = process.argv[3] ?? ".env.filtered";
if (!target || !TARGETS.has(target)) {
  console.error(`write-vercel-check-env: target must be one of ${[...TARGETS].join(", ")}, got ${JSON.stringify(target ?? "")}`);
  process.exit(2);
}

const source = `.vercel/.env.${target}.local`;
let text;
try {
  text = readFileSync(source, "utf8");
} catch (error) {
  console.error(`write-vercel-check-env: cannot read ${source}: ${error.message}`);
  process.exit(2);
}

function unescapeDouble(value) {
  return value.replace(/\\(["\\n])/g, (_match, escaped) => (escaped === "n" ? "\n" : escaped));
}

// Index of the closing quote, honouring backslash escapes (so `"abc\\"` closes
// at the end rather than at the escaped backslash).
function findClosingDoubleQuote(value) {
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === "\\") {
      index += 1;
      continue;
    }
    if (value[index] === '"') return index;
  }
  return -1;
}

// Minimal dotenv reader: skips comments, honours `export `, strips inline
// comments on unquoted values. A quoted value that does not close on its own
// line is refused rather than stitched together - Vercel writes single-line
// values, and a "multiline" value that swallowed the following keys is exactly
// how a foreign key could leak into this file. Trailing junk after the closing
// quote is refused too, rather than silently discarded.
function parseDotenv(body) {
  const entries = new Map();
  for (const rawLine of body.split(/\r?\n/)) {
    let line = rawLine.trimStart();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("export ")) line = line.slice("export ".length);
    const equals = line.indexOf("=");
    if (equals === -1) throw new Error("line without an assignment cannot be parsed");
    const key = line.slice(0, equals).trim();
    const rest = line.slice(equals + 1).trim();
    if (rest.startsWith("`")) throw new Error(`backtick-quoted value for ${key} is not supported`);

    if (entries.has(key)) throw new Error(`duplicate key ${key}`);

    if (rest.startsWith('"') || rest.startsWith("'")) {
      const quote = rest[0];
      const inner = rest.slice(1);
      const close = quote === '"' ? findClosingDoubleQuote(inner) : inner.indexOf("'");
      if (close === -1) {
        throw new Error(`value for ${key} is unterminated or spans lines`);
      }
      const trailing = inner.slice(close + 1).trim();
      if (trailing !== "" && !trailing.startsWith("#")) {
        throw new Error(`value for ${key} has trailing content after the closing quote`);
      }
      const raw = inner.slice(0, close);
      entries.set(key, quote === '"' ? unescapeDouble(raw) : raw);
      continue;
    }

    if (rest.startsWith("#")) {
      entries.set(key, "");
      continue;
    }
    const comment = rest.search(/\s#/);
    const value = comment === -1 ? rest : rest.slice(0, comment);
    entries.set(key, value.trim());
  }
  return entries;
}
let parsed;
try {
  parsed = parseDotenv(text);
} catch (error) {
  console.error(`write-vercel-check-env: cannot parse ${source}: ${error.message}`);
  process.exit(2);
}

if (parsed.get("VERCEL_ENV") !== target) {
  console.error(
    `write-vercel-check-env: ${source} declares VERCEL_ENV=${JSON.stringify(parsed.get("VERCEL_ENV") ?? null)}; refusing to certify a ${target} artifact`,
  );
  process.exit(2);
}

// Only public values and the deployment environment; never secrets.
const WANTED = /^(NEXT_PUBLIC_[A-Z0-9_]+|VERCEL_ENV)$/;
const quote = (value) => `'${value.replaceAll("'", "'\\''")}'`;

const lines = [];
for (const [key, value] of parsed) {
  if (!WANTED.test(key)) continue;
  lines.push(`${key}=${quote(value)}`);
}

writeFileSync(output, `${lines.join("\n")}\n`, "utf8");
console.log(`write-vercel-check-env: wrote ${lines.length} value(s) from ${source} to ${output}`);
