// Failure receipts for the deployment smoke (0612 section 6).
//
// Every preregistered failure case records `browserRun: false` and its own
// outcome code, so a case can be asserted from a file instead of a log line.

import { appendFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

export function failureReceipt(error, phase) {
  return {
    outcome: "failed",
    phase,
    code: error?.code ?? `${phase}-failed`,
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
