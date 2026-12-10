// Preregistered failure cases for the deployment smoke (0612 section 6).
//
// Each case is exercised once against the code path that produces it and must
// report its own outcome code with `browserRun: false`. A case that cannot be
// produced on this host is skipped and must stay recorded as unverified.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  extractArchive,
  extractArtifactZip,
  pythonExecutable,
  requireArchiveDigest,
  requireInventory,
  selectArtifact,
  validateManifest,
  verifyAttestation,
} from "../scripts/fetch-deployment-package.mjs";
import { collectInventory } from "../scripts/lib/deployment-manifest.mjs";
import { browserRan, runDeploymentSmoke } from "../scripts/lib/deployment-execution.mjs";
import { failureReceipt, outcomeCode } from "../scripts/lib/smoke-receipt.mjs";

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

const cleanup = (t, directory) => t.after(() => rm(directory, { recursive: true, force: true }));

test("case 4/5/9: manifest identity and provenance codes", () => {
  assert.deepEqual(validateManifest(manifest(), expected), manifest());

  assert.equal(outcome(() => validateManifest(undefined, expected)).code, "provenance-field-missing");
  const missing = outcome(() => validateManifest(manifest({ inventory_sha256: undefined }), expected));
  assert.equal(missing.code, "provenance-field-missing");
  assert.equal(missing.offendingPath, "inventory_sha256");
  assert.equal(
    outcome(() => validateManifest(manifest({ deployment_id: "dpl_other" }), expected)).code,
    "deployment-id-mismatch",
  );
  assert.equal(
    outcome(() => validateManifest(manifest({ source_sha: otherSha }), expected)).code,
    "source-sha-mismatch",
  );
  assert.equal(
    outcome(() => validateManifest(manifest({ target: "production" }), expected)).code,
    "deployment-target-mismatch",
  );
  assert.equal(
    outcome(() => validateManifest(
      manifest({ workflow_ref: "someone/else/.github/workflows/deploy.yml@refs/heads/main" }),
      expected,
    )).code,
    "untrusted-artifact-producer",
  );
  assert.equal(
    outcome(() => validateManifest(manifest({ file_count: 0 }), expected)).code,
    "provenance-field-missing",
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
  const digestOnly = manifest({ file_count: 2, inventory_sha256: "e".repeat(64) });
  assert.equal(outcome(() => requireInventory(inventory, digestOnly)).code, "package-inventory-mismatch");
  assert.equal(
    outcome(() => requireInventory(inventory, manifest({ file_count: 3 }))).code,
    "package-inventory-mismatch",
  );
});

test("case 1/10: artifact selection separates missing from competing evidence", () => {
  assert.equal(outcome(() => selectArtifact([])).code, "package-evidence-missing");
  const one = { id: 1, expired: false, workflow_run: { id: 7 } };
  assert.equal(selectArtifact([one]).id, 1);
  assert.equal(outcome(() => selectArtifact([one, { ...one, id: 2 }])).code, "untrusted-artifact-producer");
  assert.equal(
    outcome(() => selectArtifact([{ ...one, workflow_run: { id: 8 } }], 7)).code,
    "untrusted-artifact-producer",
  );
});

test("case 11: the one-parser extractor refuses links, traversal and duplicates", async (t) => {
  const python = spawnSync(pythonExecutable(), ["--version"], { encoding: "utf8" });
  if (python.error || python.status !== 0) {
    t.skip("python is unavailable on this host");
    return;
  }
  const work = await mkdtemp(path.join(tmpdir(), "smoke-archive-"));
  cleanup(t, work);

  const build = async (name, body) => {
    const archive = path.join(work, `${name}.tgz`);
    const script = `
import io, sys, tarfile
path = sys.argv[1]
with tarfile.open(path, "w:gz") as tf:
${body.split("\n").map((line) => `    ${line}`).join("\n")}
`;
    const result = spawnSync(pythonExecutable(), ["-c", script, archive], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return archive;
  };

  const good = await build("good", [
    "data = b\"ok\"",
    "info = tarfile.TarInfo(\"dir/a.txt\")",
    "info.size = len(data)",
    "tf.addfile(info, io.BytesIO(data))",
  ].join("\n"));
  const out = path.join(work, "good-out");
  assert.doesNotThrow(() => extractArchive(good, out));
  assert.equal((await collectInventory(out)).length, 1);

  const symlink = await build("link", [
    "info = tarfile.TarInfo(\"link\")",
    "info.type = tarfile.SYMTYPE",
    "info.linkname = \"/etc/passwd\"",
    "tf.addfile(info)",
  ].join("\n"));
  const link = outcome(() => extractArchive(symlink, path.join(work, "link-out")));
  assert.equal(link.code, "archive-entry-rejected");
  assert.match(link.message, /plain file or directory/);

  const traversal = await build("escape", [
    "data = b\"x\"",
    "info = tarfile.TarInfo(\"../escape.txt\")",
    "info.size = len(data)",
    "tf.addfile(info, io.BytesIO(data))",
  ].join("\n"));
  const escape = outcome(() => extractArchive(traversal, path.join(work, "escape-out")));
  assert.equal(escape.code, "archive-entry-rejected");
  assert.equal(escape.offendingPath, "../escape.txt");

  const reverse = await build("reverse", [
    "data = b\"x\"",
    "for name in (\"a/b\", \"a\"):",
    "    info = tarfile.TarInfo(name)",
    "    info.size = len(data)",
    "    tf.addfile(info, io.BytesIO(data))",
  ].join("\n"));
  const reverseCase = outcome(() => extractArchive(reverse, path.join(work, "reverse-out")));
  assert.equal(reverseCase.code, "archive-entry-rejected");
  assert.equal(reverseCase.offendingPath, "a");

  const fileFirst = await build("file-first", [
    "data = b\"x\"",
    "for name in (\"a\", \"a/b\"):",
    "    info = tarfile.TarInfo(name)",
    "    info.size = len(data)",
    "    tf.addfile(info, io.BytesIO(data))",
  ].join("\n"));
  const fileFirstCase = outcome(() => extractArchive(fileFirst, path.join(work, "file-first-out")));
  assert.equal(fileFirstCase.code, "archive-entry-rejected");
  assert.equal(fileFirstCase.offendingPath, "a/b");

  // A valid tar cut right after its last member's data, still inside a gzip
  // wrapper: the end-of-archive marker is missing, not merely unreadable.
  const full = await build("full", [
    "data = b\"x\"",
    "info = tarfile.TarInfo(\"a.txt\")",
    "info.size = len(data)",
    "tf.addfile(info, io.BytesIO(data))",
  ].join("\n"));
  const tarPath = path.join(work, "full.tar");
  const gunzip = spawnSync(pythonExecutable(), ["-c",
    "import gzip,sys; open(sys.argv[2],'wb').write(gzip.open(sys.argv[1],'rb').read()[:1024])",
    full, tarPath,
  ], { encoding: "utf8" });
  assert.equal(gunzip.status, 0, gunzip.stderr);
  const truncated = path.join(work, "truncated.tgz");
  const gzip = spawnSync(pythonExecutable(), ["-c",
    "import gzip,sys; gzip.open(sys.argv[2],'wb').write(open(sys.argv[1],'rb').read())",
    tarPath, truncated,
  ], { encoding: "utf8" });
  assert.equal(gzip.status, 0, gzip.stderr);
  const truncatedCase = outcome(() => extractArchive(truncated, path.join(work, "truncated-out")));
  assert.equal(truncatedCase.code, undefined, "missing end-of-archive is not a member verdict");

  const windowsName = await build("windows-name", [
    "data = b\"x\"",
    "info = tarfile.TarInfo(\"C:evil.txt\")",
    "info.size = len(data)",
    "tf.addfile(info, io.BytesIO(data))",
  ].join("\n"));
  if (process.platform === "win32") {
    const windowsCase = outcome(() => extractArchive(windowsName, path.join(work, "windows-out")));
    assert.equal(windowsCase.code, "archive-entry-rejected");
    assert.equal(windowsCase.offendingPath, "C:evil.txt");
  } else {
    // On POSIX the same bytes are an ordinary file name and must extract.
    assert.doesNotThrow(() => extractArchive(windowsName, path.join(work, "windows-out")));
  }

  const duplicate = await build("duplicate", [
    "data = b\"x\"",
    "for name in (\"a.txt\", \"./a.txt\"):",
    "    info = tarfile.TarInfo(name)",
    "    info.size = len(data)",
    "    tf.addfile(info, io.BytesIO(data))",
  ].join("\n"));
  const dup = outcome(() => extractArchive(duplicate, path.join(work, "dup-out")));
  assert.equal(dup.code, "archive-entry-rejected");
  assert.match(dup.message, /duplicate member/);
});

test("case 11: a missing interpreter is an evidence failure, not an archive verdict", async (t) => {
  const work = await mkdtemp(path.join(tmpdir(), "smoke-interpreter-"));
  cleanup(t, work);

  const missing = outcome(() => extractArchive("archive.tgz", path.join(work, "out"), () => {
    throw Object.assign(new Error("spawn python ENOENT"), { code: "ENOENT" });
  }));
  assert.equal(missing.code, undefined);
  assert.match(missing.message, /archive extraction failed/);

  const hostFailure = outcome(() => extractArchive("archive.tgz", path.join(work, "out3"), () => {
    throw Object.assign(new Error("disk full"), {
      status: 4,
      stderr: JSON.stringify({
        code: "package-evidence-failed", offendingPath: null, failure: "archive could not be extracted",
      }),
    });
  }));
  assert.equal(hostFailure.code, undefined, "a host failure is not an archive verdict");

  const rejected = outcome(() => extractArchive("archive.tgz", path.join(work, "out2"), () => {
    throw Object.assign(new Error("rejected"), {
      status: 3,
      stderr: JSON.stringify({
        code: "archive-entry-rejected", offendingPath: "../escape", failure: "traversing member path",
      }),
    });
  }));
  assert.equal(rejected.code, "archive-entry-rejected");
  assert.equal(rejected.offendingPath, "../escape");
});

function reportWith(results, stats) {
  return JSON.stringify({
    stats: stats ?? {
      expected: results.filter((r) => r.status === "passed").length,
      unexpected: results.filter((r) => r.status === "failed").length,
      flaky: 0,
    },
    suites: [{ specs: [{ tests: results.map((result) => ({ results: [result] })) }] }],
  });
}

test("browserRun follows the Playwright report, not the spawn", async (t) => {
  const work = await mkdtemp(path.join(tmpdir(), "smoke-report-"));
  cleanup(t, work);
  const report = path.join(work, "report.json");

  assert.equal(await browserRan(report), false);
  await writeFile(report, reportWith([{ status: "skipped" }]));
  assert.equal(await browserRan(report), false);
  await writeFile(report, reportWith([{
    status: "failed",
    errors: [{ message: "Error: browserType.launch: Executable doesn't exist at chromium" }],
  }]));
  assert.equal(await browserRan(report), false, "a launch failure is not a browser run");
  await writeFile(report, reportWith([{ status: "skipped" }], { expected: 1, unexpected: 0, flaky: 0 }));
  assert.equal(await browserRan(report), false, "a skipped test is not a browser run");
  await writeFile(report, reportWith(
    [{ status: "skipped" }, { status: "failed", errors: [{ message: "expect(received).toBe" }] }],
    { expected: 1, unexpected: 1, flaky: 0 },
  ));
  assert.equal(await browserRan(report), true, "one executed test is a browser run");
  await writeFile(report, reportWith([{ status: "failed", errors: [{ message: "expect(received).toBe" }] }]));
  assert.equal(await browserRan(report), true, "a failed assertion means the browser ran");
  await writeFile(report, reportWith([{ status: "passed", errors: [] }]));
  assert.equal(await browserRan(report), true);
  await writeFile(report, "not json");
  assert.equal(await browserRan(report), false);
});

test("case 1/10/11: the artifact zip parser enforces the member set and entry type", async (t) => {
  const python = spawnSync(pythonExecutable(), ["--version"], { encoding: "utf8" });
  if (python.error || python.status !== 0) {
    t.skip("python is unavailable on this host");
    return;
  }
  const work = await mkdtemp(path.join(tmpdir(), "smoke-zip-"));
  cleanup(t, work);

  const build = (name, body) => {
    const zip = path.join(work, name);
    const result = spawnSync(pythonExecutable(), ["-c", body, zip], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return zip;
  };
  const script = (entries) => [
    "import sys, zipfile",
    "z = zipfile.ZipFile(sys.argv[1], 'w')",
    ...entries,
    "z.close()",
  ].join("\n");
  const regular = (name, data) => [
    `info = zipfile.ZipInfo(${JSON.stringify(name)})`,
    "info.create_system = 3",
    "info.external_attr = (0o100644 << 16)",
    `z.writestr(info, ${data})`,
  ];

  const good = build("good.zip", script([
    ...regular("deployment-manifest.json", "b'{}'"),
    ...regular("build-raw/site.tgz", "b'x'"),
  ]));
  const goodOut = path.join(work, "good-out");
  assert.doesNotThrow(() => extractArtifactZip(good, goodOut));
  assert.equal((await readFile(path.join(goodOut, "deployment-manifest.json"), "utf8")), "{}");

  // archiver-style: permission bits without a file-type nibble.
  const archiver = build("archiver.zip", script([
    "for name, data in (('deployment-manifest.json', b'{}'), ('build-raw/site.tgz', b'x')):",
    "    info = zipfile.ZipInfo(name)",
    "    info.create_system = 3",
    "    info.external_attr = (0o644 << 16)",
    "    z.writestr(info, data)",
  ]));
  assert.doesNotThrow(() => extractArtifactZip(archiver, path.join(work, "archiver-out")));

  const symlink = build("link.zip", script([
    "info = zipfile.ZipInfo('deployment-manifest.json')",
    "info.create_system = 3",
    "info.external_attr = (0o120777 << 16)",
    "z.writestr(info, '/etc/passwd')",
    ...regular("build-raw/site.tgz", "b'x'"),
  ]));
  const linkCase = outcome(() => extractArtifactZip(symlink, path.join(work, "link-out")));
  assert.equal(linkCase.code, "archive-entry-rejected");
  assert.equal(linkCase.offendingPath, "deployment-manifest.json");
  assert.match(linkCase.message, /not a regular file or directory/);

  const extra = build("extra.zip", script([
    ...regular("deployment-manifest.json", "b'{}'"),
    ...regular("build-raw/site.tgz", "b'x'"),
    ...regular("extra.json", "b'x'"),
  ]));
  const extraCase = outcome(() => extractArtifactZip(extra, path.join(work, "extra-out")));
  assert.equal(extraCase.code, "archive-entry-rejected");
  assert.equal(extraCase.offendingPath, "extra.json");

  const missing = build("missing.zip", script([...regular("deployment-manifest.json", "b'{}'")]));
  const missingCase = outcome(() => extractArtifactZip(missing, path.join(work, "missing-out")));
  assert.equal(missingCase.code, "package-evidence-missing");
  assert.equal(missingCase.offendingPath, "build-raw/site.tgz");

  const traversal = build("traversal.zip", script([
    ...regular("../escape", "b'x'"),
    ...regular("deployment-manifest.json", "b'{}'"),
    ...regular("build-raw/site.tgz", "b'x'"),
  ]));
  const traversalCase = outcome(() => extractArtifactZip(traversal, path.join(work, "escape-out")));
  assert.equal(traversalCase.code, "archive-entry-rejected");
  assert.equal(traversalCase.offendingPath, "../escape");

  const broken = path.join(work, "broken.zip");
  await writeFile(broken, "not a zip");
  const brokenCase = outcome(() => extractArtifactZip(broken, path.join(work, "broken-out")));
  assert.equal(brokenCase.code, undefined, "an unreadable artifact is not a member verdict");

  // A crafted archive whose reported name (a 0x7075 Unicode Path alias) hides a
  // traversal name is refused on the disagreement, not on the alias.
  const aliased = build("aliased.zip", [
    "import struct, sys, zipfile, zlib",
    "z = zipfile.ZipFile(sys.argv[1], 'w')",
    "z.writestr('../evil', b'x')",
    "z.writestr('build-raw/site.tgz', b'x')",
    "z.close()",
    "raw = bytearray(open(sys.argv[1], 'rb').read())",
    "index = raw.find(b'PK\\x01\\x02')",
    "name_len = struct.unpack_from('<H', raw, index + 28)[0]",
    "extra_len = struct.unpack_from('<H', raw, index + 30)[0]",
    "name = bytes(raw[index + 46:index + 46 + name_len])",
    "payload = struct.pack('<BI', 1, zlib.crc32(name) & 0xFFFFFFFF) + b'deployment-manifest.json'",
    "extra = struct.pack('<HH', 0x7075, len(payload)) + payload",
    "start = index + 46 + name_len",
    "raw[start:start + extra_len] = extra",
    "struct.pack_into('<H', raw, index + 30, len(extra))",
    "eocd = raw.rfind(b'PK\\x05\\x06')",
    "size = struct.unpack_from('<I', raw, eocd + 12)[0]",
    "struct.pack_into('<I', raw, eocd + 12, size + len(extra) - extra_len)",
    "open(sys.argv[1], 'wb').write(bytes(raw))",
  ].join("\n"));
  const aliasCase = outcome(() => extractArtifactZip(aliased, path.join(work, "alias-out")));
  assert.equal(aliasCase.code, "archive-entry-rejected");
  assert.equal(aliasCase.offendingPath, "../evil");
  assert.match(aliasCase.message, /disagrees/);

  // An encrypted member cannot be read, so the artifact is unreadable rather
  // than a member verdict.
  const encrypted = build("encrypted.zip", [
    "import struct, sys, zipfile",
    "z = zipfile.ZipFile(sys.argv[1], 'w')",
    "z.writestr('deployment-manifest.json', b'{}')",
    "z.writestr('build-raw/site.tgz', b'x')",
    "z.close()",
    "raw = bytearray(open(sys.argv[1], 'rb').read())",
    "struct.pack_into('<H', raw, 6, struct.unpack_from('<H', raw, 6)[0] | 0x1)",
    "index = raw.find(b'PK\\x01\\x02')",
    "struct.pack_into('<H', raw, index + 8, struct.unpack_from('<H', raw, index + 8)[0] | 0x1)",
    "open(sys.argv[1], 'wb').write(bytes(raw))",
  ].join("\n"));
  const encryptedCase = outcome(() => extractArtifactZip(encrypted, path.join(work, "enc-out")));
  assert.equal(encryptedCase.code, undefined, "an unreadable member is not a member verdict");
  assert.match(encryptedCase.message, /could not be extracted:.*encrypted/);
});

test("case 7a/7b: a symlinked root and a symlink inside the tree are refused", async (t) => {
  const work = await mkdtemp(path.join(tmpdir(), "smoke-outcome-"));
  cleanup(t, work);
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

test("a receipt never promotes a Node system error code to an outcome code", () => {
  const systemError = Object.assign(new Error("missing file"), { code: "ENOENT" });
  assert.equal(outcomeCode(systemError, "package-evidence-failed"), "package-evidence-failed");
  const domainError = Object.assign(new Error("missing artifact"), { code: "package-evidence-missing" });
  assert.equal(outcomeCode(domainError, "package-evidence-failed"), "package-evidence-missing");

  const receipt = failureReceipt(domainError, "package-evidence");
  assert.equal(receipt.outcome, "failed");
  assert.equal(receipt.phase, "package-evidence");
  assert.equal(receipt.code, "package-evidence-missing");
  assert.equal(receipt.browserRun, false);
});

test("a successful smoke that executed no browser test fails", async (t) => {
  const origin = "https://ledgerful-8hcb0waf2-ryan-bourgoin-s-projects.vercel.app";
  const target = {
    sha, environment: "Preview", expect_indexing: "false",
    deployment_id: "4242", status_id: "4343", target: "immutable",
    base_url: origin, immutable_origin: origin,
  };
  const cwd = await mkdtemp(path.join(tmpdir(), "smoke-skip-"));
  cleanup(t, cwd);

  await assert.rejects(() => runDeploymentSmoke({
    target, env: {}, cwd, transport: "test",
    run: (_command, _args, _cwd, child) => {
      if (child.DEPLOYMENT_RECEIPT) return writeFile(child.DEPLOYMENT_RECEIPT, JSON.stringify({ styleMode: "legacy" }));
      if (child.PLAYWRIGHT_JSON_OUTPUT_NAME) {
        return writeFile(child.PLAYWRIGHT_JSON_OUTPUT_NAME, JSON.stringify({
          stats: { expected: 0, unexpected: 0, flaky: 0 },
          suites: [{ specs: [{ tests: [{ results: [{ status: "skipped" }] }] }] }],
        }));
      }
    },
  }), /no executed browser test/);

  const [directory] = await readdir(path.join(cwd, "output", "deploy-smoke"));
  const receipt = JSON.parse(await readFile(
    path.join(cwd, "output", "deploy-smoke", directory, "deployment-smoke.json"), "utf8",
  ));
  assert.equal(receipt.outcome, "failed");
  assert.equal(receipt.code, "smoke-check-failed");
  assert.equal(receipt.browserRun, false);
});

test("a failed smoke receipt names the phase and does not claim a browser run", async (t) => {
  const origin = "https://ledgerful-8hcb0waf2-ryan-bourgoin-s-projects.vercel.app";
  const target = {
    sha, environment: "Preview", expect_indexing: "false",
    deployment_id: "4242", status_id: "4343", target: "immutable",
    base_url: origin, immutable_origin: origin,
  };
  const cwd = await mkdtemp(path.join(tmpdir(), "smoke-run-"));
  cleanup(t, cwd);

  await assert.rejects(() => runDeploymentSmoke({
    target, env: {}, cwd, transport: "test",
    run: () => { throw new Error("document check failed"); },
  }), /document check failed/);

  const [directory] = await readdir(path.join(cwd, "output", "deploy-smoke"));
  const receipt = JSON.parse(await readFile(
    path.join(cwd, "output", "deploy-smoke", directory, "deployment-smoke.json"), "utf8",
  ));
  assert.equal(receipt.outcome, "failed");
  assert.equal(receipt.code, "smoke-check-failed");
  assert.equal(receipt.browserRun, false);
  assert.equal(receipt.access, "anonymous");
});
