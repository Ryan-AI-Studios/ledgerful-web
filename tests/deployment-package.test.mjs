import assert from "node:assert/strict";
import test from "node:test";
import {
  PackageEvidenceError,
  resolveVercelDeploymentId,
  selectArtifact,
  sha256Bytes,
  validateManifest,
} from "../scripts/fetch-deployment-package.mjs";

const sha = "a".repeat(40);
const host = "ledgerful-abc123-ryan-bourgoin-s-projects.vercel.app";
const origin = `https://${host}`;
const manifest = {
  schema_version: 1,
  deployment_id: "dpl_abc",
  source_sha: sha,
  archive_sha256: "b".repeat(64),
  inventory_sha256: "c".repeat(64),
  file_count: 3,
  workflow_ref:
    "Ryan-AI-Studios/ledgerful-web/.github/workflows/deploy-prebuilt.yml@refs/heads/main",
  workflow_run_id: "123",
  target: "preview",
};
const expected = { deploymentId: "dpl_abc", sha, environment: "Preview", workflowRef: manifest.workflow_ref };

test("accepts a deployment-bound manifest and refuses every mismatched field", () => {
  assert.equal(validateManifest({ ...manifest }, expected).deployment_id, "dpl_abc");
  for (const [field, value] of [
    ["deployment_id", "dpl_other"],
    ["source_sha", "d".repeat(40)],
    ["target", "production"],
    ["workflow_ref", "evil/repo/.github/workflows/deploy-prebuilt.yml@refs/heads/main"],
    ["workflow_run_id", "abc"],
    ["archive_sha256", "short"],
    ["inventory_sha256", "short"],
    ["file_count", 0],
    ["schema_version", 2],
  ]) {
    assert.throws(
      () => validateManifest({ ...manifest, [field]: value }, expected),
      PackageEvidenceError,
      `${field} should be refused`,
    );
  }
  assert.throws(() => validateManifest(null, expected), PackageEvidenceError);
});

test("resolves the Vercel deployment id from the immutable origin and checks identity", async () => {
  const good = async (url, options) => {
    assert.equal(new URL(url).origin, "https://api.vercel.com");
    assert.equal(new URL(url).pathname, `/v13/deployments/${host}`);
    assert.equal(new URL(url).searchParams.get("teamId"), "team_1");
    assert.equal(options.headers.Authorization, "Bearer provider-token");
    return Response.json({ id: "dpl_abc", url: host, projectId: "prj_1", readyState: "READY", target: null, meta: { githubCommitSha: sha } });
  };
  assert.equal(await resolveVercelDeploymentId({
    origin, token: "provider-token", teamId: "team_1", projectId: "prj_1", sha, fetchImpl: good,
  }), "dpl_abc");

  for (const [body, code] of [
    [{ id: "bad", url: host, projectId: "prj_1", readyState: "READY", target: null, meta: { githubCommitSha: sha } }, "deployment-id-mismatch"],
    [{ id: "dpl_abc", url: "other.vercel.app", projectId: "prj_1", readyState: "READY", target: null, meta: { githubCommitSha: sha } }, "deployment-id-mismatch"],
    [{ id: "dpl_abc", url: host, projectId: "prj_other", readyState: "READY", target: null, meta: { githubCommitSha: sha } }, "deployment-id-mismatch"],
    [{ id: "dpl_abc", url: host, projectId: "prj_1", readyState: "READY", target: null, meta: { githubCommitSha: "e".repeat(40) } }, "source-sha-mismatch"],
  ]) {
    await assert.rejects(() => resolveVercelDeploymentId({
      origin, token: "t", teamId: "team_1", projectId: "prj_1", sha,
      fetchImpl: async () => Response.json(body),
    }), (error) => {
      assert.equal(error.code, code);
      return true;
    });
  }
  await assert.rejects(() => resolveVercelDeploymentId({
    origin, token: "t", teamId: "team_1", projectId: "prj_1", sha,
    fetchImpl: async () => new Response("no", { status: 403 }),
  }), PackageEvidenceError);
});

test("requires exactly one unexpired artifact from the manifest's run", () => {
  const artifact = { id: 1, expired: false, workflow_run: { id: 123 } };
  assert.equal(selectArtifact([artifact], "123").id, 1);
  assert.throws(() => selectArtifact([], "123"), PackageEvidenceError);
  assert.throws(() => selectArtifact([artifact, { ...artifact, id: 2 }], "123"), PackageEvidenceError);
  assert.throws(() => selectArtifact([{ ...artifact, expired: true }], "123"), PackageEvidenceError);
  assert.throws(
    () => selectArtifact([{ ...artifact, workflow_run: { id: 456 } }], "123"),
    PackageEvidenceError,
  );
});

test("hashes bytes as lowercase sha256", () => {
  assert.equal(sha256Bytes(Buffer.from("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});
