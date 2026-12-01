// Write a shell-safe subset of the environment Vercel pulls.
//
// `vercel pull` writes `.vercel/.env.<target>.local` in dotenv format with the
// project's real values. Sourcing that file directly would evaluate `$(...)`,
// backticks and `$VAR` inside double-quoted values - a value containing shell
// syntax would execute on the runner - and `set -a` would export every pulled
// secret into the checks' environment.
//
// This writes only the keys the post-build checks actually need, as POSIX
// single-quoted assignments, so nothing in the file is expanded when sourced.
//
// Usage: node scripts/write-vercel-check-env.mjs <preview|production> [output]
// Exit: 0 written, 2 the pulled env file is missing.

import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";

const target = process.argv[2];
const output = process.argv[3] ?? ".env.filtered";
if (!target) {
  console.error("write-vercel-check-env: a target (preview|production) is required");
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

// Only public values and the deployment environment; never secrets.
const WANTED = /^(NEXT_PUBLIC_[A-Z0-9_]+|VERCEL_ENV)$/;

const quote = (value) => `'${value.replaceAll("'", "'\\''")}'`;

const lines = [];
for (const raw of text.split(/\r?\n/)) {
  const line = raw.trim();
  if (!line || line.startsWith("#")) continue;
  const eq = line.indexOf("=");
  if (eq === -1) continue;
  const key = line.slice(0, eq).trim();
  if (!WANTED.test(key)) continue;
  let value = line.slice(eq + 1).trim();
  if (value.length >= 2 && (value.startsWith('"') && value.endsWith('"') || value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1);
  }
  lines.push(`${key}=${quote(value)}`);
}

writeFileSync(output, `${lines.join("\n")}\n`, "utf8");
console.log(`write-vercel-check-env: wrote ${lines.length} public value(s) from ${source} to ${output}`);
