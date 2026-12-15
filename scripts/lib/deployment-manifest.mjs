// Deploy-side deployment manifest (0612 sections 3.1 and 3.2).
//
// The manifest is keyed by the `dpl_...` the deploy returned and binds the
// frozen archive to that deployment. `inventory_sha256` is computed over a
// canonical inventory so the same tree always produces the same digest:
//
//   <type>\0<size>\0<sha256>\0<posix_path>\n      (one line per entry)
//
// entries are sorted by the raw bytes of `posix_path`, `type` is "f" for a
// regular file. `file_count` is the number of entries, counted from the same
// list.
//
// The verifier in 3.2 rejects symlinks, hardlinks, duplicate entries, absolute
// paths and `..` traversal at extraction, so this module refuses to describe
// such a tree at all. Refusing before the deploy is deliberate: an artifact
// that cannot be verified must not be published.

import { createHash } from "node:crypto";
import { closeSync, lstatSync, openSync, readSync, readdirSync, realpathSync } from "node:fs";
import path from "node:path";

const SHA256_HEX = /^[0-9a-f]{64}$/;
const COMMIT_HEX = /^[0-9a-f]{40}$/;
const DEPLOYMENT_ID = /^dpl_[A-Za-z0-9]+$/;
const WORKFLOW_REF = /^[^/\s]+\/[^/\s]+\/\.github\/workflows\/[^/\s]+\.ya?ml@.+$/;
const UNSAFE_NAME = /[\u0000-\u001f\u007f\\]/;
const TARGETS = new Set(["preview", "production"]);
const hashBuffer = Buffer.alloc(256 * 1024);

export class ManifestError extends Error {
  constructor(message, { code, offendingPath } = {}) {
    super(message);
    this.code = code;
    this.offendingPath = offendingPath;
  }
}

export function sha256File(file) {
  const digest = createHash("sha256");
  const descriptor = openSync(file, "r");
  try {
    let bytesRead;
    do {
      bytesRead = readSync(descriptor, hashBuffer, 0, hashBuffer.length, null);
      if (bytesRead > 0) digest.update(hashBuffer.subarray(0, bytesRead));
    } while (bytesRead > 0);
  } finally {
    closeSync(descriptor);
  }
  return digest.digest("hex");
}

function toPosix(relative) {
  return relative.split(path.sep).join("/");
}

function byRawPath(a, b) {
  return Buffer.compare(Buffer.from(a.path), Buffer.from(b.path));
}

// Walk `root` and return regular files as { type, size, sha256, path }.
// Rejects anything that would make the inventory ambiguous or that 3.2 refuses
// at extraction: a symlinked root, symlinks, hardlinks, and names carrying
// control characters or a backslash.
export function collectInventory(root) {
  const rootStat = lstatSync(root);
  if (rootStat.isSymbolicLink()) {
    throw new ManifestError(`artifact root is a symlink: ${root}`,
      { code: "package-symlink-refused", offendingPath: root });
  }
  if (!rootStat.isDirectory()) {
    throw new ManifestError(`artifact root is not a directory: ${root}`,
      { code: "package-layout-invalid", offendingPath: root });
  }
  const rootReal = realpathSync(root);
  const entries = [];
  const seen = new Set();

  const walk = (dir, prefix) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      const rel = prefix ? `${prefix}/${name}` : name;
      if (UNSAFE_NAME.test(name)) {
        throw new ManifestError(`unsafe name in artifact: ${JSON.stringify(rel)}`,
          { code: "archive-entry-rejected", offendingPath: rel });
      }
      const stat = lstatSync(full);
      if (stat.isSymbolicLink()) {
        throw new ManifestError(`symlink in artifact: ${rel}`,
          { code: "package-symlink-refused", offendingPath: rel });
      }
      if (stat.isDirectory()) {
        walk(full, rel);
        continue;
      }
      if (!stat.isFile()) {
        throw new ManifestError(`unsupported entry type in artifact: ${rel}`,
          { code: "archive-entry-rejected", offendingPath: rel });
      }
      if (stat.nlink > 1) {
        throw new ManifestError(`hardlinked file in artifact: ${rel}`,
          { code: "archive-entry-rejected", offendingPath: rel });
      }
      if (rel.startsWith("/") || rel.split("/").includes("..")) {
        throw new ManifestError(`unsafe path in artifact: ${rel}`,
          { code: "archive-entry-rejected", offendingPath: rel });
      }
      if (seen.has(rel)) {
        throw new ManifestError(`duplicate entry in artifact: ${rel}`,
          { code: "archive-entry-rejected", offendingPath: rel });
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
  entries.sort(byRawPath);
  return entries;
}

// Canonical bytes for a set of entries. Sorts a copy so a caller cannot get a
// non-canonical digest by passing an unsorted list.
export function canonicalInventory(entries) {
  return [...entries]
    .sort(byRawPath)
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
  if (typeof deploymentId !== "string" || !DEPLOYMENT_ID.test(deploymentId)) {
    throw new ManifestError(`deployment id must be dpl_..., got ${JSON.stringify(deploymentId ?? "")}`);
  }
  if (typeof sourceSha !== "string" || !COMMIT_HEX.test(sourceSha)) {
    throw new ManifestError(`source sha must be 40 lowercase hex, got ${JSON.stringify(sourceSha ?? "")}`);
  }
  if (typeof archiveSha256 !== "string" || !SHA256_HEX.test(archiveSha256)) {
    throw new ManifestError(`archive sha256 must be 64 lowercase hex, got ${JSON.stringify(archiveSha256 ?? "")}`);
  }
  if (typeof workflowRef !== "string" || !WORKFLOW_REF.test(workflowRef)) {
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
