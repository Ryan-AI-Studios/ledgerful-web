import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  ManifestError,
  buildDeploymentManifest,
  canonicalInventory,
  collectInventory,
  inventoryDigest,
} from "../scripts/lib/deployment-manifest.mjs";

const NUL = "\u0000";

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), "deployment-manifest-"));
  writeFileSync(path.join(root, "a.txt"), "alpha\n");
  mkdirSync(path.join(root, "dir"));
  writeFileSync(path.join(root, "dir", "b.bin"), Buffer.from([0, 1, 2, 3]));
  return root;
}

const A_SHA = "b6a98d9ce9a2d9149288fa3df42d377c3e42737afdcdaf714e33c0a100b51060";
const B_SHA = "054edec1d0211f624fed0cbca9d4f9400b0e491c43742af2c5b0abebf0c990d8";
const EXPECTED_DIGEST = "004d56f449c1cecb7d0df82fd8a70adf55638caa6aa828be4e32019169ed2c01";

test("inventory is canonical, sorted by raw path bytes, and stable", () => {
  const root = fixture();
  try {
    const entries = collectInventory(root);
    assert.deepEqual(
      entries.map((entry) => entry.path),
      ["a.txt", "dir/b.bin"],
    );
    assert.equal(entries[0].sha256, A_SHA);
    assert.equal(entries[0].size, 6);
    assert.equal(entries[1].sha256, B_SHA);
    assert.equal(entries[1].size, 4);

    const canonical = `f${NUL}6${NUL}${A_SHA}${NUL}a.txt\nf${NUL}4${NUL}${B_SHA}${NUL}dir/b.bin\n`;
    assert.equal(canonicalInventory(entries), canonical);

    // Fixed constant: the format is part of the contract, not an implementation
    // detail, so a change here must be deliberate.
    assert.equal(inventoryDigest(entries), EXPECTED_DIGEST);

    // Independent recomputation of the same definition.
    assert.equal(
      inventoryDigest(entries),
      createHash("sha256").update(canonical).digest("hex"),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("manifest carries the section 3.1 fields and validates its inputs", () => {
  const root = fixture();
  try {
    const entries = collectInventory(root);
    const manifest = buildDeploymentManifest({
      deploymentId: "dpl_abc123",
      sourceSha: "a".repeat(40),
      archiveSha256: "b".repeat(64),
      entries,
      workflowRef: "Ryan-AI-Studios/ledgerful-web/.github/workflows/deploy-prebuilt.yml@refs/heads/main",
      workflowRunId: 1234567890,
      target: "preview",
    });

    assert.deepEqual(Object.keys(manifest).sort(), [
      "archive_sha256",
      "deployment_id",
      "file_count",
      "inventory_sha256",
      "schema_version",
      "source_sha",
      "target",
      "workflow_ref",
      "workflow_run_id",
    ]);
    assert.equal(manifest.file_count, 2);
    assert.equal(manifest.inventory_sha256, EXPECTED_DIGEST);
    assert.equal(manifest.workflow_run_id, "1234567890");

    const base = {
      deploymentId: "dpl_abc123",
      sourceSha: "a".repeat(40),
      archiveSha256: "b".repeat(64),
      entries,
      workflowRef: "o/r/.github/workflows/w.yml@refs/heads/main",
      workflowRunId: 1,
      target: "preview",
    };
    for (const [field, value] of [
      ["deploymentId", "abc123"],
      ["sourceSha", "A".repeat(40)],
      ["archiveSha256", "b".repeat(63)],
      ["workflowRef", "main"],
      ["workflowRunId", "run"],
      ["target", "staging"],
    ]) {
      assert.throws(() => buildDeploymentManifest({ ...base, [field]: value }), ManifestError, field);
    }
    assert.throws(() => buildDeploymentManifest({ ...base, entries: [] }), ManifestError);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("symlinks and hardlinks are refused", () => {
  const root = fixture();
  let linked = false;
  try {
    try {
      symlinkSync("a.txt", path.join(root, "link.txt"));
      linked = true;
    } catch {
      // Creating a symlink needs a privilege this host may not grant; the
      // hardlink case below still exercises the refusal path.
    }
    if (linked) {
      assert.throws(() => collectInventory(root), /symlink in artifact/);
      rmSync(path.join(root, "link.txt"));
    }

    linkSync(path.join(root, "dir", "b.bin"), path.join(root, "b-hard.bin"));
    assert.throws(() => collectInventory(root), /hardlinked file in artifact/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
