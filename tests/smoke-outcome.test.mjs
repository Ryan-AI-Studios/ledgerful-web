// Preregistered failure cases for the deployment smoke (0612 section 6).
//
// Each case is exercised once against the code path that produces it and must
// report its own outcome code with `browserRun: false`. A case that cannot be
// produced on this host is skipped and must stay recorded as unverified.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  requireArchiveDigest,
  requireArtifactMembers,
  requireInventory,
  requireSafeArchiveEntries,
  validateManifest,
  verifyAttestation,
} from "../scripts/fetch-deployment-package.mjs";
import { collectInventory } from "../scripts/lib/deployment-manifest.mjs";
import { runDeploymentSmoke } from "../scripts/lib/deployment-execution.mjs";
import { failureReceipt } from "../scripts/lib/smoke-receipt.mjs";

const sha = "a".repeat(40);
const otherSha = "d".repeat(40);
const workflowRef =
  "Ryan-AI-Studios/ledgerful-web/.github/workflows/deploy-prebuilt.yml@refs/heads/main";

function manifest(overrides = {}) {
  return {
    schema_version: 1,
    deployment_id: "dpl_abc123",
    source_sha: sha,
    target: "preview",
    workflow_ref: workflowRef,
    workflow_run_id: "48325699878",
    archive_sha256: "b".repeat(64),
    inventory_sha256: "c".repeat(64),
    file_count: 2,
    ...overrides,
  };
}

const expected = { deploymentId: "dpl_abc123", sha, environment: "Preview", workflowRef };

function outcome(fn) {
  try {
    fn();
  } catch (error) {
    return { code: error.code, offendingPath: error.offendingPath, message: error.message };
  }
  throw new Error("expected the case to throw");
}

test("case 4/5/9: manifest identity and provenance codes", () => {
  assert.deepEqual(validateManifest(manifest(), expected), manifest());

  assert.equal(outcome(() => validateManifest(undefined, expected)).code, "provenance-field-missing");
  assert.equal(
    outcome(() => validateManifest(manifest({ deployment_id: "dpl_other" }), expected)).code,
    "deployment-id-mismatch",
  );
  assert.equal(
    outcome(() => validateManifest(manifest({ source_sha: otherSha }), expected)).code,
    "source-sha-mismatch",
  );
  assert.equal(
    outcome(() => validateManifest(manifest({ inventory_sha256: undefined }), expected)).code,
    "provenance-field-missing",
  );
  assert.equal(
    outcome(() => validateManifest(manifest({ file_count: 0 }), expected)).code,
    "provenance-field-missing",
  );
  assert.equal(
    outcome(() => validateManifest(
      manifest({ workflow_ref: "someone/else/.github/workflows/deploy.yml@refs/heads/main" }),
      expected,
    )).code,
    "untrusted-artifact-producer",
  );
});

test("case 2/3: archive digest and recomputed inventory codes", () => {
  const good = manifest();
  assert.doesNotThrow(() => requireArchiveDigest(good.archive_sha256, good));
  assert.equal(
    outcome(() => requireArchiveDigest("e".repeat(64), good)).code,
    "package-digest-mismatch",
  );

  const inventory = [
    { type: "f", size: 1, sha256: "1".repeat(64), path: "a.txt" },
    { type: "f", size: 2, sha256: "2".repeat(64), path: "b.txt" },
  ];
  // A matching count still fails on the digest.
  const digestOnly = manifest({ file_count: 2, inventory_sha256: "e".repeat(64) });
  assert.equal(outcome(() => requireInventory(inventory, digestOnly)).code, "package-inventory-mismatch");
  assert.equal(
    outcome(() => requireInventory(inventory, manifest({ file_count: 3 }))).code,
    "package-inventory-mismatch",
  );
});

test("case 10: an extra artifact member is an untrusted producer", () => {
  assert.doesNotThrow(() => requireArtifactMembers([
    "deployment-manifest.json", "build-raw/site.tgz", "build-raw/",
  ]));
  const extra = outcome(() => requireArtifactMembers([
    "deployment-manifest.json", "build-raw/site.tgz", "deployment-manifest.json.bak",
  ]));
  assert.equal(extra.code, "untrusted-artifact-producer");
  assert.equal(extra.offendingPath, "deployment-manifest.json.bak");
});

test("case 11: archive entries that are not regular files or directories are rejected", () => {
  assert.doesNotThrow(() => requireSafeArchiveEntries(
    "-rw-r--r-- 0/0 10 2026-12-09 15:00 file.txt\ndrwxr-xr-x 0/0 0 2026-12-09 15:00 dir/",
    ["file.txt", "dir/"],
  ));
  for (const [verbose, names] of [
    ["lrwxrwxrwx 0/0 0 2026-12-09 15:00 link -> /etc/passwd", ["link"]],
    ["hrw-r--r-- 0/0 0 2026-12-09 15:00 hard.txt link to file.txt", ["hard.txt"]],
    ["-rw-r--r-- 0/0 10 2026-12-09 15:00 ../escape.txt", ["../escape.txt"]],
    ["-rw-r--r-- 0/0 10 2026-12-09 15:00 /abs.txt", ["/abs.txt"]],
  ]) {
    const result = outcome(() => requireSafeArchiveEntries(verbose, names));
    assert.equal(result.code, "archive-entry-rejected", verbose);
    assert.ok(result.offendingPath, verbose);
  }
  // Duplicate and traversal entries are caught before tar writes them.
  for (const verbose of [
    ["-rw-r--r-- 0/0 10 dup.txt", "-rw-r--r-- 0/0 10 dup.txt"].join("\n"),
    ["-rw-r--r-- 0/0 10 ../up", "-rw-r--r-- 0/0 10 ../up"].join("\n"),
  ]) {
    const names = verbose.split("\n").map((line) => line.split(" ").at(-1));
    const result = outcome(() => requireSafeArchiveEntries(verbose, names));
    assert.equal(result.code, "archive-entry-rejected", verbose);
    assert.ok(result.offendingPath, verbose);
  }
  assert.equal(
    outcome(() => requireSafeArchiveEntries("-rw-r--r-- 0/0 1 2026-12-09 15:00 a", [])).code,
    "archive-entry-rejected",
  );
});

test("case 7a/7b/11: a symlinked root and a symlink inside the tree are refused", async (t) => {
  const work = await mkdtemp(path.join(tmpdir(), "smoke-outcome-"));
  const root = path.join(work, "real");
  await mkdir(root, { recursive: true });
  await writeFile(path.join(root, "a.txt"), "a");

  try {
    await symlink(root, path.join(work, "link"), "junction");
  } catch (error) {
    t.skip(`symlinks unavailable: ${error.code}`);
    return;
  }

  const rootCase = outcome(() => collectInventory(path.join(work, "link")));
  assert.equal(rootCase.code, "package-symlink-refused");
  assert.equal(rootCase.offendingPath, path.join(work, "link"));

  // A file symlink needs elevation on Windows; a junction does not, and lstat
  // still reports it as a link.
  await mkdir(path.join(root, "target-dir"));
  await symlink(path.join(root, "target-dir"), path.join(root, "linked-dir"), "junction");
  const inside = outcome(() => collectInventory(root));
  assert.equal(inside.code, "package-symlink-refused");
  assert.equal(inside.offendingPath, "linked-dir");
});

test("case 9: an unverifiable attestation is reported, not ignored", () => {
  const bad = manifest({ workflow_ref: "someone/else/.github/workflows/x.yml@refs/heads/main" });
  const result = outcome(() => verifyAttestation("site.tgz", bad, "Ryan-AI-Studios/ledgerful-web",
    () => {
      throw new Error("no matching attestation");
    }));
  assert.equal(result.code, "attestation-unverified");
  assert.equal(result.offendingPath, "site.tgz");
  assert.match(result.message, /no matching attestation/);
  assert.doesNotThrow(() => verifyAttestation("site.tgz", bad, "Ryan-AI-Studios/ledgerful-web", () => {}));
});

test("every failure receipt records browserRun false and its code", () => {
  const receipt = failureReceipt(
    Object.assign(new Error("boom"), { code: "package-evidence-missing" }), "package-evidence",
  );
  assert.deepEqual(receipt, {
    outcome: "failed",
    phase: "package-evidence",
    code: "package-evidence-missing",
    failure: "boom",
    browserRun: false,
  });
});

test("a failed smoke receipt names the phase and does not claim a browser run", async () => {
  const origin = "https://ledgerful-8hcb0waf2-ryan-bourgoin-s-projects.vercel.app";
  const target = {
    sha, environment: "Preview", expect_indexing: "false",
    deployment_id: "4242", status_id: "4343", target: "immutable",
    base_url: origin, immutable_origin: origin,
  };
  const cwd = await mkdtemp(path.join(tmpdir(), "smoke-run-"));

  await assert.rejects(() => runDeploymentSmoke({
    target, env: {}, cwd, transport: "test",
    run: () => { throw new Error("document check failed"); },
  }), /document check failed/);

  const directory = (await readdir(path.join(cwd, "output", "deploy-smoke"), { withFileTypes: true }))[0];
  const receipt = JSON.parse(await readFile(
    path.join(cwd, "output", "deploy-smoke", directory.name, "deployment-smoke.json"), "utf8",
  ));
  assert.equal(receipt.outcome, "failed");
  assert.equal(receipt.code, "smoke-check-failed");
  assert.equal(receipt.browserRun, false);
  assert.equal(receipt.access, "anonymous");
});
