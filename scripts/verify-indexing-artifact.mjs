// CLI for scripts/lib/indexing-artifact.mjs.
//
// Usage:
//   node scripts/verify-indexing-artifact.mjs --target <preview|production> \
//     [--output .vercel/output] [--record indexing-policy.json] \
//     [--archive-sha256 <hex>] [--build-context build-context.json [--context-only]]
//     [--allow-indexing-source <placeholder|absent|readable|unchanged>]
//
//   --record          write the evidence document (target, intent, digests and
//                     the verdict) so it can be carried into deploy-record.json
//   --archive-sha256  bind the evidence to the frozen archive it describes
//   --build-context   also gate the environment this build really ran with
//                     against the target's intent, and record it. This is the
//                     guard that refuses an unset VERCEL_ENV instead of
//                     certifying the fail-safe noindex it produces.
//   --context-only    stop after the build-context gate (used before the build,
//                     when there is no artifact to inspect yet)
//
// Exit codes: 0 pass, 1 refusal (never deploy), 2 usage or missing input.

import { writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { buildContextVerdict, expectedIndexingPolicy } from "../src/lib/indexing-policy.mjs";
import { verifyIndexingArtifact } from "./lib/indexing-artifact.mjs";

function argument(name) {
  const index = process.argv.indexOf(name);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  if (value === undefined || value.startsWith("--")) {
    console.error(`indexing-artifact: ${name} requires a value`);
    process.exit(2);
  }
  return value;
}

const target = argument("--target");
if (!target) {
  console.error("indexing-artifact: --target is required");
  process.exit(2);
}

let expected;
try {
  expected = expectedIndexingPolicy(target);
} catch (error) {
  console.error(`indexing-artifact: ${error.message}`);
  process.exit(2);
}

const output = path.resolve(argument("--output") ?? ".vercel/output");
const record = argument("--record");
const archiveSha256 = argument("--archive-sha256");
const contextFile = argument("--build-context");
const allowIndexingSource = argument("--allow-indexing-source");
const contextOnly = process.argv.includes("--context-only");
const SOURCES = new Set(["placeholder", "absent", "readable", "unchanged"]);
if (allowIndexingSource !== undefined && !SOURCES.has(allowIndexingSource)) {
  console.error(`indexing-artifact: --allow-indexing-source must be one of ${[...SOURCES].join(", ")}, got ${JSON.stringify(allowIndexingSource)}`);
  process.exit(2);
}

if (archiveSha256 !== undefined && !/^[0-9a-f]{64}$/.test(archiveSha256)) {
  console.error(`indexing-artifact: --archive-sha256 must be 64 lowercase hex characters, got ${JSON.stringify(archiveSha256)}`);
  process.exit(2);
}

// Build-context gate first: it must fail before the artifact is judged, so an
// unset VERCEL_ENV can never be mistaken for an artifact defect that a later
// run might "fix" by rebuilding with the same wrong environment.
let context = null;
if (contextFile !== undefined) {
  const verdict = buildContextVerdict({
    target,
    vercelEnv: process.env.VERCEL_ENV,
    allowIndexing: process.env.NEXT_PUBLIC_ALLOW_INDEXING,
  });
  if (!verdict.ok) {
    console.error(`indexing-artifact: the build context cannot produce a correct ${target} artifact`);
    for (const failure of verdict.failures) console.error(`  ${failure}`);
    process.exit(1);
  }
  context = {
    target,
    vercelEnv: verdict.observed.vercelEnv,
    allowIndexing: verdict.observed.allowIndexing,
    indexingAllowed: verdict.observed.indexingAllowed,
    expectedIndexingAllowed: verdict.expected.allowed,
    commit: process.env.GITHUB_SHA ?? process.env.VERCEL_GIT_COMMIT_SHA ?? null,
    allowIndexingSource: allowIndexingSource ?? null,
  };
  writeFileSync(contextFile, `${JSON.stringify(context, null, 2)}\n`);
  console.log(
    `indexing-artifact: build context ok target=${target} VERCEL_ENV=${context.vercelEnv} indexing=${context.indexingAllowed}`,
  );
  // The pre-build invocation has no artifact yet; it only gates and records the
  // environment the build is about to run with.
  if (contextOnly) process.exit(0);
}

if (contextOnly) {
  console.error("indexing-artifact: --context-only requires --build-context");
  process.exit(2);
}

const result = await verifyIndexingArtifact({ output, target });

const evidence = {
  verdict: result.ok ? "pass" : "fail",
  target,
  expected,
  buildContext: context,
  artifact: {
    archiveSha256: archiveSha256 ?? null,
    ...result.evidence.artifact,
  },
  checkedAt: new Date().toISOString(),
  failures: result.failures,
};

if (record !== undefined) {
  writeFileSync(record, `${JSON.stringify(evidence, null, 2)}\n`);
}

if (!result.ok) {
  console.error(`indexing-artifact: refusing a ${target} artifact that does not match the indexing intent`);
  for (const failure of result.failures) console.error(`  ${failure}`);
  process.exit(1);
}

const pages = evidence.artifact.pages;
const sitemap = evidence.artifact.sitemap;
console.log(
  `indexing-artifact: OK target=${target} indexing=${expected.allowed ? "allowed" : "noindex"} pages=${pages.count} pages_sha256=${pages.sha256} sitemap_routes=${sitemap?.routes ?? 0}${archiveSha256 ? ` archive_sha256=${archiveSha256}` : ""}`,
);
