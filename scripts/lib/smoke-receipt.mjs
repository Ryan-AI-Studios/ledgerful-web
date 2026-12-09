// Failure receipts for the deployment smoke (0612 section 6).
//
// Every preregistered failure case records `browserRun: false` and its own
// outcome code, so a case can be asserted from a file instead of a log line.

import { appendFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

// A Node system error also carries `.code` (ENOENT, EACCES, ETIMEDOUT). Only a
// code this repository defines may become an outcome code.
export const SMOKE_CODES = new Set([
  "archive-entry-rejected",
  "attestation-unverified",
  "deployment-id-mismatch",
  "deployment-target-mismatch",
  "package-digest-mismatch",
  "package-evidence-missing",
  "package-inventory-mismatch",
  "package-layout-invalid",
  "package-symlink-refused",
  "package-uninventoried-function-entry",
  "provenance-field-missing",
  "source-sha-mismatch",
  "superseded",
  "untrusted-artifact-producer",
]);

export function outcomeCode(error, fallback) {
  const code = error?.code;
  return typeof code === "string" && SMOKE_CODES.has(code) ? code : fallback;
}

export function failureReceipt(error, phase) {
  return {
    outcome: "failed",
    phase,
    code: outcomeCode(error, `${phase}-failed`),
    failure: error instanceof Error ? error.message : String(error),
    ...(error?.offendingPath !== undefined ? { offendingPath: error.offendingPath } : {}),
    browserRun: false,
  };
}

export async function writeFailureReceipt(error, phase, env = process.env) {
  const receipt = failureReceipt(error, phase);
  const directory = path.join(env.GITHUB_WORKSPACE ?? process.cwd(), "output", "deploy-smoke");
  try {
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, `${phase}.json`), JSON.stringify(receipt, null, 2) + "\n");
  } catch {
    // A receipt must never mask the failure it describes.
  }
  if (env.GITHUB_STEP_SUMMARY) {
    try {
      await appendFile(env.GITHUB_STEP_SUMMARY,
        `deployment smoke ${phase}: ${receipt.code}${receipt.offendingPath ? ` (${receipt.offendingPath})` : ""}\n`);
    } catch {}
  }
  return receipt;
}
