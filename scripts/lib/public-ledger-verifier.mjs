import { statSync } from "node:fs";
import { join } from "node:path";

export const publicLedgerVerifierFiles = ["verifier.html", "verifier.css", "verifier.js"];

export function assertPublicLedgerVerifier(directory) {
  for (const file of publicLedgerVerifierFiles) {
    if (!statSync(join(directory, file), { throwIfNoEntry: false })?.isFile()) {
      throw new Error(`The offline verifier requires ${join(directory, file)}`);
    }
  }
}
