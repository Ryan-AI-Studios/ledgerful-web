// Deploy-side deployment manifest (0612 section 3.1).
//
// The manifest is keyed by the `dpl_...` the deploy returned and binds the
// frozen archive to that deployment. `inventory_sha256` is computed over a
// canonical inventory so the same tree always produces the same digest:
//
//   <type>\0<size>\0<sha256>\0<posix_path>\n      (one line per file)
//
// entries sorted by the raw bytes of `posix_path`, `type` is "f" for a regular
// file. `file_count` is the number of entries, counted from the same list.
//
// This is deliberately narrower than the build-time `inventory.tsv`: that file
// is `sha256  path`, while the manifest needs the type/size/hash/path tuple so
// a verifier can compare the extracted tree without re-deriving the format.

import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

const SHA256_HEX = /^[0-9a-f]{64}$/;
const COMMIT_HEX = /^[0-9a-f]{40}$/;
const DEPLOYMENT_ID = /^dpl_[A-Za-z0-9]+$/;
const TARGETS = new Set(["preview", "production"]);

export class ManifestError extends Error {}

export function sha256File(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function toPosix(relative) {
  return relative.split(path.sep).join("/");
}

// Walk `root` and return regular files as { type, size, sha256, path }.
// Rejects anything that would make the inventory ambiguous: symlinks,
// hardlinks, and paths that are absolute or escape the root.
export function collectInventory(root) {
  const rootReal = realpathSync(root);
  const entries = [];
  const seen = new Set();

  const walk = (dir, prefix) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      const rel = prefix ? `${prefix}/${name}` : name;
      const stat = lstatSync(full, { bigint: false });
      if (stat.isSymbolicLink()) {
        throw new ManifestError(`symlink in artifact: ${rel}`);
      }
      if (stat.isDirectory()) {
        walk(full, rel);
        continue;
      }
      if (!stat.isFile()) {
        throw new ManifestError(`unsupported entry type in artifact: ${rel}`);
      }
      if (stat.nlink > 1) {
        throw new ManifestError(`hardlinked file in artifact: ${rel}`);
      }
      if (rel.startsWith("/") || rel.split("/").includes("..")) {
        throw new ManifestError(`unsafe path in artifact: ${rel}`);
      }
      if (seen.has(rel)) {
        throw new ManifestError(`duplicate entry in artifact: ${rel}`);
      }
      seen.add(rel);
      entries.push({
        type: "f",
        size: stat.size,
        sha256: sha256File(full),
        path: toPosix(rel),
      });
    }
  };

  walk(rootReal, "");
  entries.sort((a, b) => (Buffer.compare(Buffer.from(a.path), Buffer.from(b.path))));
  return entries;
}

export function canonicalInventory(entries) {
  return entries
    .map((entry) => `${entry.type}\0${entry.size}\0${entry.sha256}\0${entry.path}\n`)
    .join("");
}

export function inventoryDigest(entries) {
  return createHash("sha256").update(canonicalInventory(entries)).digest("hex");
}

export function buildDeploymentManifest({
  deploymentId,
  sourceSha,
  archiveSha256,
  entries,
  workflowRef,
  workflowRunId,
  target,
}) {
  if (!DEPLOYMENT_ID.test(deploymentId ?? "")) {
    throw new ManifestError(`deployment id must be dpl_..., got ${JSON.stringify(deploymentId ?? "")}`);
  }
  if (!COMMIT_HEX.test(sourceSha ?? "")) {
    throw new ManifestError(`source sha must be 40 lowercase hex, got ${JSON.stringify(sourceSha ?? "")}`);
  }
  if (!SHA256_HEX.test(archiveSha256 ?? "")) {
    throw new ManifestError(`archive sha256 must be 64 lowercase hex, got ${JSON.stringify(archiveSha256 ?? "")}`);
  }
  if (!workflowRef || !workflowRef.includes("@")) {
    throw new ManifestError(`workflow ref must be owner/repo/.github/workflows/x.yml@ref, got ${JSON.stringify(workflowRef ?? "")}`);
  }
  if (!/^[0-9]+$/.test(String(workflowRunId ?? ""))) {
    throw new ManifestError(`workflow run id must be numeric, got ${JSON.stringify(workflowRunId ?? "")}`);
  }
  if (!TARGETS.has(target)) {
    throw new ManifestError(`target must be preview or production, got ${JSON.stringify(target ?? "")}`);
  }
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new ManifestError("inventory must not be empty");
  }

  return {
    schema_version: 1,
    deployment_id: deploymentId,
    source_sha: sourceSha,
    archive_sha256: archiveSha256,
    inventory_sha256: inventoryDigest(entries),
    file_count: entries.length,
    workflow_ref: workflowRef,
    workflow_run_id: String(workflowRunId),
    target,
  };
}
