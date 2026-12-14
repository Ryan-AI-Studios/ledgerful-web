import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import {
  ManifestError,
  buildDeploymentManifest,
  canonicalInventory,
  collectInventory,
  inventoryDigest,
  sha256File,
} from "../scripts/lib/deployment-manifest.mjs";

const NUL = "\u0000";
const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(here, "..", "scripts", "write-deployment-manifest.mjs");

function temp(prefix) {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

function basicFixture() {
  const root = temp("deployment-manifest-");
  writeFileSync(path.join(root, "a.txt"), "alpha\n");
  mkdirSync(path.join(root, "dir"));
  writeFileSync(path.join(root, "dir", "b.bin"), Buffer.from([0, 1, 2, 3]));
  return root;
}

const A_SHA = "b6a98d9ce9a2d9149288fa3df42d377c3e42737afdcdaf714e33c0a100b51060";
const B_SHA = "054edec1d0211f624fed0cbca9d4f9400b0e491c43742af2c5b0abebf0c990d8";
const EXPECTED_DIGEST = "004d56f449c1cecb7d0df82fd8a70adf55638caa6aa828be4e32019169ed2c01";

test("file digests cover multiple reads and ignore bytes outside the final chunk", (t) => {
  const root = temp("deployment-manifest-file-digest-");
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "content.bin");
  for (const data of [Buffer.alloc(600_003, 0x5a), Buffer.from("short"), Buffer.alloc(0)]) {
    writeFileSync(file, data);
    assert.equal(sha256File(file), createHash("sha256").update(data).digest("hex"));
  }
});

test("inventory is canonical, sorted by raw path bytes, and stable", () => {
  const root = basicFixture();
  try {
    const entries = collectInventory(root);
    assert.deepEqual(entries.map((entry) => entry.path), ["a.txt", "dir/b.bin"]);
    assert.equal(entries[0].sha256, A_SHA);
    assert.equal(entries[0].size, 6);
    assert.equal(entries[1].sha256, B_SHA);
    assert.equal(entries[1].size, 4);

    const canonical = `f${NUL}6${NUL}${A_SHA}${NUL}a.txt\nf${NUL}4${NUL}${B_SHA}${NUL}dir/b.bin\n`;
    assert.equal(canonicalInventory(entries), canonical);
    assert.equal(inventoryDigest(entries), EXPECTED_DIGEST);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("ordering is raw UTF-8 bytes, not locale, case-folded or UTF-16 order", () => {
  const root = temp("deployment-manifest-sort-");
  try {
    // Byte order: 'B' (0x42) < 'a' (0x61); 'a-b' (0x2d) < 'a_b' (0x5f);
    // U+E000 (ee 80 80) < U+10000 (f0 90 80 80), while UTF-16 puts U+10000
    // first because its first surrogate (d800) sorts before e000.
    for (const name of ["a.txt", "B.txt", "a-b", "a_b", "\ue000", "\u{10000}"]) {
      writeFileSync(path.join(root, name), name);
    }
    const paths = collectInventory(root).map((entry) => entry.path);
    assert.deepEqual(paths, ["B.txt", "a-b", "a.txt", "a_b", "\ue000", "\u{10000}"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("canonicalInventory sorts a copy instead of trusting the caller", () => {
  const ordered = [
    { type: "f", size: 1, sha256: "a".repeat(64), path: "a" },
    { type: "f", size: 1, sha256: "b".repeat(64), path: "b" },
  ];
  const reversed = [ordered[1], ordered[0]];
  assert.equal(canonicalInventory(reversed), canonicalInventory(ordered));
  assert.equal(inventoryDigest(reversed), inventoryDigest(ordered));
});

test("manifest carries the section 3.1 fields and validates its inputs", () => {
  const root = basicFixture();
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
      ["workflowRef", "@"],
      ["workflowRef", 42],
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

test("a symlinked artifact root is refused", (t) => {
  const parent = temp("deployment-manifest-rootlink-");
  const real = path.join(parent, "real");
  mkdirSync(real);
  writeFileSync(path.join(real, "a.txt"), "a");
  const link = path.join(parent, "link");
  try {
    try {
      symlinkSync(real, link, "dir");
    } catch (error) {
      if (error.code === "EPERM" || error.code === "EACCES") {
        t.skip(`symlinks unavailable: ${error.code}`);
        return;
      }
      throw error;
    }
    assert.throws(() => collectInventory(link), /artifact root is a symlink/);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test("a symlink inside the artifact is refused", (t) => {
  const root = basicFixture();
  try {
    try {
      symlinkSync("a.txt", path.join(root, "link.txt"));
    } catch (error) {
      if (error.code === "EPERM" || error.code === "EACCES") {
        t.skip(`symlinks unavailable: ${error.code}`);
        return;
      }
      throw error;
    }
    assert.throws(() => collectInventory(root), /symlink in artifact/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a hardlinked file is refused", (t) => {
  const root = basicFixture();
  try {
    try {
      linkSync(path.join(root, "dir", "b.bin"), path.join(root, "b-hard.bin"));
    } catch (error) {
      if (error.code === "EPERM" || error.code === "EACCES") {
        t.skip(`hardlinks unavailable: ${error.code}`);
        return;
      }
      throw error;
    }
    assert.throws(() => collectInventory(root), /hardlinked file in artifact/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the CLI writes the manifest a verifier can read", () => {
  const root = basicFixture();
  const out = path.join(root, "manifest.json");
  try {
    const result = spawnSync(
      process.execPath,
      [
        cli,
        out,
        "--root", root,
        "--deployment-id", "dpl_abc123",
        "--source-sha", "a".repeat(40),
        "--archive-sha256", "b".repeat(64),
        "--workflow-ref", "o/r/.github/workflows/w.yml@refs/heads/main",
        "--workflow-run-id", "7",
        "--target", "preview",
      ],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stderr);
    const manifest = JSON.parse(readFileSync(out, "utf8"));
    assert.equal(manifest.deployment_id, "dpl_abc123");
    assert.equal(manifest.file_count, 2);
    assert.equal(manifest.inventory_sha256, EXPECTED_DIGEST);
    assert.equal(manifest.workflow_run_id, "7");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
