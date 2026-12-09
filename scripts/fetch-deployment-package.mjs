#!/usr/bin/env node
// Fetch the exact prebuilt package that produced a Vercel deployment.
//
// The deploy workflow (`deploy-prebuilt.yml`) uploads an artifact named
// `deployment-manifest-<dpl_...>` containing `deployment-manifest.json` and
// `build-raw/site.tgz`, and attests both. This script:
//   1. resolves the Vercel deployment id from the immutable origin (the smoke
//      only knows the GitHub deployment id);
//   2. finds that artifact by exact name and downloads it;
//   3. verifies the manifest against the resolved deployment tuple;
//   4. verifies the archive digest and both attestations;
//   5. extracts the archive, recomputes the inventory, and requires the
//      manifest's digest and file count;
//   6. exports DEPLOYMENT_PACKAGE_DIR=<extract>/.vercel/output.
//
// No rebuild of the deployed revision happens here or in the workflow: the
// deployed package is the evidence.
//
// Inputs: GH_TOKEN, GITHUB_REPOSITORY, DEPLOYMENT_SHA, DEPLOYMENT_ENVIRONMENT,
//         DEPLOYMENT_IMMUTABLE_ORIGIN, VERCEL_DEPLOYMENT_READ_TOKEN,
//         VERCEL_ORG_ID, VERCEL_PROJECT_ID (optional but checked when set).
// Exit: 0 verified, 1 verification failure, 2 invalid input/configuration.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { collectInventory, inventoryDigest } from "./lib/deployment-manifest.mjs";

const TRUSTED_WORKFLOW_SUFFIX = ".github/workflows/deploy-prebuilt.yml@refs/heads/main";

export class PackageEvidenceError extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.exitCode = exitCode;
  }
}

export function validateManifest(manifest, expected) {
  if (!manifest || typeof manifest !== "object") {
    throw new PackageEvidenceError("deployment manifest is missing");
  }
  if (manifest.schema_version !== 1) {
    throw new PackageEvidenceError(`unsupported deployment manifest schema ${manifest.schema_version}`);
  }
  if (manifest.deployment_id !== expected.deploymentId) {
    throw new PackageEvidenceError(
      `manifest deployment ${manifest.deployment_id} != resolved ${expected.deploymentId}`);
  }
  if (manifest.source_sha !== expected.sha) {
    throw new PackageEvidenceError(`manifest source ${manifest.source_sha} != deployment ${expected.sha}`);
  }
  if (manifest.target !== expected.environment.toLowerCase()) {
    throw new PackageEvidenceError(
      `manifest target ${manifest.target} != deployment environment ${expected.environment}`);
  }
  const workflowPrefix = expected.workflowRef.replace(/@refs\/heads\/main$/, "@refs/heads/");
  if (!String(manifest.workflow_ref ?? "").startsWith(workflowPrefix)) {
    throw new PackageEvidenceError(
      `manifest workflow ${manifest.workflow_ref} is not ${expected.workflowRef}`);
  }
  if (expected.requireMain && manifest.workflow_ref !== expected.workflowRef) {
    throw new PackageEvidenceError(
      `Production manifest workflow ${manifest.workflow_ref} is not ${expected.workflowRef}`);
  }
  if (!/^[0-9]+$/.test(String(manifest.workflow_run_id ?? ""))) {
    throw new PackageEvidenceError(`manifest workflow run ${manifest.workflow_run_id} is not numeric`);
  }
  if (!/^[a-f0-9]{64}$/.test(String(manifest.archive_sha256 ?? ""))) {
    throw new PackageEvidenceError(`manifest archive digest ${manifest.archive_sha256} is not sha256`);
  }
  if (!/^[a-f0-9]{64}$/.test(String(manifest.inventory_sha256 ?? ""))) {
    throw new PackageEvidenceError(`manifest inventory digest ${manifest.inventory_sha256} is not sha256`);
  }
  if (!Number.isSafeInteger(manifest.file_count) || manifest.file_count <= 0) {
    throw new PackageEvidenceError(`manifest file count ${manifest.file_count} is invalid`);
  }
  return manifest;
}

export function sha256Bytes(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new PackageEvidenceError(`${name} is required`, 2);
  return value;
}

function ghJson(args) {
  const out = execFileSync("gh", args, {
    env: { ...process.env, GH_TOKEN: process.env.GH_TOKEN },
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  return JSON.parse(out);
}

export async function resolveVercelDeploymentId({ origin, token, teamId, projectId, sha, fetchImpl = fetch }) {
  const host = new URL(origin).host;
  const url = new URL(`https://api.vercel.com/v13/deployments/${host}`);
  if (teamId) url.searchParams.set("teamId", teamId);
  const response = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new PackageEvidenceError(`Vercel deployment lookup failed with HTTP ${response.status}`);
  }
  const deployment = await response.json();
  if (!/^dpl_[A-Za-z0-9]+$/.test(deployment.id ?? "")) {
    throw new PackageEvidenceError(`Vercel returned an unexpected deployment id ${deployment.id}`);
  }
  if (deployment.url !== host) {
    throw new PackageEvidenceError(`Vercel deployment url ${deployment.url} != ${host}`);
  }
  if (typeof projectId !== "string" || projectId.length === 0) {
    throw new PackageEvidenceError("The Vercel project id is required", 2);
  }
  if (deployment.projectId !== projectId) {
    throw new PackageEvidenceError(`Vercel deployment project ${deployment.projectId} != ${projectId}`);
  }
  if (deployment.readyState !== "READY") {
    throw new PackageEvidenceError(`Vercel deployment ${deployment.id} is ${deployment.readyState}, not READY`);
  }

  if (String(deployment.meta?.githubCommitSha ?? "").toLowerCase() !== sha) {
    throw new PackageEvidenceError(`Vercel deployment commit ${deployment.meta?.githubCommitSha} != ${sha}`);
  }
  return deployment.id;
}

export function selectArtifact(artifacts, expectedRunId) {
  const usable = artifacts.filter((artifact) => artifact?.expired === false);
  if (usable.length !== 1) {
    throw new PackageEvidenceError(
      `expected exactly one unexpired deployment artifact, found ${usable.length}`);
  }
  const artifact = usable[0];
  if (expectedRunId !== undefined && String(artifact.workflow_run?.id) !== String(expectedRunId)) {
    throw new PackageEvidenceError(
      `artifact run ${artifact.workflow_run?.id} != manifest run ${expectedRunId}`);
  }
  return artifact;
}

async function main() {
  const repo = requireEnv("GITHUB_REPOSITORY");
  const sha = requireEnv("DEPLOYMENT_SHA");
  const environment = requireEnv("DEPLOYMENT_ENVIRONMENT");
  const origin = requireEnv("DEPLOYMENT_IMMUTABLE_ORIGIN");
  requireEnv("GH_TOKEN");
  const workspace = process.env.GITHUB_WORKSPACE ?? process.cwd();

  if (!/^[a-f0-9]{40}$/.test(sha)) throw new PackageEvidenceError("DEPLOYMENT_SHA is not a full SHA", 2);

  // The Vercel API is always consulted; a supplied id must match what the
  // origin resolves to, so a mismatched pair cannot be smuggled in.
  const knownId = process.env.VERCEL_DEPLOYMENT_ID;
  if (knownId && !/^dpl_[A-Za-z0-9]+$/.test(knownId)) {
    throw new PackageEvidenceError(`VERCEL_DEPLOYMENT_ID ${knownId} is not a deployment id`, 2);
  }
  const vercelToken = requireEnv("VERCEL_DEPLOYMENT_READ_TOKEN");
  const deploymentId = await resolveVercelDeploymentId({
    origin,
    token: vercelToken,
    teamId: process.env.VERCEL_ORG_ID,
    projectId: process.env.VERCEL_PROJECT_ID,
    sha,
  });
  if (knownId && knownId !== deploymentId) {
    throw new PackageEvidenceError(
      `VERCEL_DEPLOYMENT_ID ${knownId} != resolved ${deploymentId}`);
  }

  const artifactName = `deployment-manifest-${deploymentId}`;
  const listing = ghJson(["api", `repos/${repo}/actions/artifacts?name=${artifactName}&per_page=100`]);
  const artifact = selectArtifact(listing.artifacts ?? []);

  const work = await mkdtemp(path.join(tmpdir(), "deployment-package-"));
  const zipPath = path.join(work, "artifact.zip");
  const zip = execFileSync("gh", ["api", `repos/${repo}/actions/artifacts/${artifact.id}/zip`], {
    env: { ...process.env, GH_TOKEN: process.env.GH_TOKEN },
    maxBuffer: 512 * 1024 * 1024,
  });
  await writeFile(zipPath, zip);

  const members = execFileSync("unzip", ["-Z1", zipPath], { encoding: "utf8" })
    .split(/\r?\n/)
    .filter(Boolean);
  const expectedMembers = new Set(["deployment-manifest.json", "build-raw/site.tgz"]);
  for (const member of members) {
    if (member.endsWith("/")) continue;
    if (!expectedMembers.has(member)) {
      throw new PackageEvidenceError(`unexpected artifact member ${member}`);
    }
  }
  const unpacked = path.join(work, "artifact");
  await mkdir(unpacked, { recursive: true });
  execFileSync("unzip", ["-q", zipPath, "-d", unpacked]);

  const manifestPath = path.join(unpacked, "deployment-manifest.json");
  const archivePath = path.join(unpacked, "build-raw", "site.tgz");
  const manifest = validateManifest(JSON.parse(await readFile(manifestPath, "utf8")), {
    deploymentId,
    sha,
    environment,
    workflowRef: `${repo}/${TRUSTED_WORKFLOW_SUFFIX}`,
    requireMain: environment === "Production",
  });
  selectArtifact(listing.artifacts ?? [], manifest.workflow_run_id);

  const archiveSha = sha256Bytes(await readFile(archivePath));
  if (archiveSha !== manifest.archive_sha256) {
    throw new PackageEvidenceError(
      `archive sha256 ${archiveSha} != manifest ${manifest.archive_sha256}`);
  }

  for (const subject of [archivePath, manifestPath]) {
    execFileSync("gh", [
      "attestation", "verify", subject,
      "--repo", repo,
      "--cert-identity", `https://github.com/${manifest.workflow_ref}`,
      "--deny-self-hosted-runners",
    ], { env: { ...process.env, GH_TOKEN: process.env.GH_TOKEN }, stdio: "pipe" });
  }

  const extractRoot = path.join(work, "extract");
  await mkdir(extractRoot, { recursive: true });
  execFileSync("tar", ["-xzf", archivePath, "-C", extractRoot]);

  const inventory = collectInventory(extractRoot);
  if (inventory.length !== manifest.file_count) {
    throw new PackageEvidenceError(
      `extracted file count ${inventory.length} != manifest ${manifest.file_count}`);
  }
  if (inventoryDigest(inventory) !== manifest.inventory_sha256) {
    throw new PackageEvidenceError("extracted inventory digest != manifest inventory_sha256");
  }

  const packageDir = path.join(extractRoot, ".vercel", "output");
  const packageStat = await readFile(path.join(packageDir, "config.json")).catch(() => undefined);
  if (!packageStat) {
    throw new PackageEvidenceError("extracted package has no .vercel/output/config.json");
  }

  const ghaEnv = process.env.GITHUB_ENV;
  if (ghaEnv) {
    await writeFile(ghaEnv, `DEPLOYMENT_PACKAGE_DIR=${packageDir}\n`, { flag: "a" });
  } else {
    console.log(`DEPLOYMENT_PACKAGE_DIR=${packageDir}`);
  }
  console.log(JSON.stringify({
    deployment_id: deploymentId,
    source_sha: sha,
    archive_sha256: archiveSha,
    inventory_sha256: manifest.inventory_sha256,
    file_count: inventory.length,
    package_dir: packageDir,
    workspace,
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`Deployment package evidence failed: ${error.message}`);
    process.exitCode = error instanceof PackageEvidenceError ? error.exitCode : 1;
  });
}
