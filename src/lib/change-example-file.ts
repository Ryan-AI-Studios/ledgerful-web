import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * SHA-256 of the published verify-executed.json bytes. The page passes this
 * digest to the pure builder so a changed or mismatched file fails the build.
 */
export function readVerifyExecutedSha256(root = process.cwd()): string {
  const bytes = readFileSync(path.join(root, "public", "evidence", "verify-executed.json"));
  return createHash("sha256").update(bytes).digest("hex");
}
