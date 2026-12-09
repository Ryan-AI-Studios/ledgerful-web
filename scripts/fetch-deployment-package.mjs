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
import { outcomeCode, writeFailureReceipt } from "./lib/smoke-receipt.mjs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { collectInventory, inventoryDigest } from "./lib/deployment-manifest.mjs";

const TRUSTED_WORKFLOW_SUFFIX = ".github/workflows/deploy-prebuilt.yml@refs/heads/main";

export class PackageEvidenceError extends Error {
  constructor(message, exitCode = 1, { code, offendingPath } = {}) {
    super(message);
    this.exitCode = exitCode;
    this.code = code;
    this.offendingPath = offendingPath;
  }
}

export function validateManifest(manifest, expected) {
  if (!manifest || typeof manifest !== "object") {
    throw new PackageEvidenceError("deployment manifest is missing", 1,
      { code: "provenance-field-missing" });
  }
  if (manifest.schema_version !== 1) {
    throw new PackageEvidenceError(
      `unsupported deployment manifest schema ${manifest.schema_version}`, 1,
      { code: "provenance-field-missing" });
  }
  // A missing field is a provenance failure, not a mismatch.
  for (const field of [
    "deployment_id", "source_sha", "target", "workflow_ref", "workflow_run_id",
    "archive_sha256", "inventory_sha256", "file_count",
  ]) {
    if (manifest[field] === undefined || manifest[field] === null || manifest[field] === "") {
      throw new PackageEvidenceError(`manifest field ${field} is missing`, 1,
        { code: "provenance-field-missing", offendingPath: field });
    }
  }
  // A different deployment is a different artifact, whatever the SHA says.
  if (manifest.deployment_id !== expected.deploymentId) {
    throw new PackageEvidenceError(
      `manifest deployment ${manifest.deployment_id} != resolved ${expected.deploymentId}`, 1,
      { code: "deployment-id-mismatch" });
  }
  if (manifest.source_sha !== expected.sha) {
    throw new PackageEvidenceError(
      `manifest source ${manifest.source_sha} != deployment ${expected.sha}`, 1,
      { code: "source-sha-mismatch" });
  }
  if (manifest.target !== expected.environment.toLowerCase()) {
    throw new PackageEvidenceError(
      `manifest target ${manifest.target} != deployment environment ${expected.environment}`, 1,
      { code: "deployment-target-mismatch" });
  }
  const workflowPrefix = expected.workflowRef.replace(/@refs\/heads\/main$/, "@refs/heads/");
  if (!String(manifest.workflow_ref ?? "").startsWith(workflowPrefix)) {
    throw new PackageEvidenceError(
      `manifest workflow ${manifest.workflow_ref} is not ${expected.workflowRef}`, 1,
      { code: "untrusted-artifact-producer" });
  }
  if (expected.requireMain && manifest.workflow_ref !== expected.workflowRef) {
    throw new PackageEvidenceError(
      `Production manifest workflow ${manifest.workflow_ref} is not ${expected.workflowRef}`, 1,
      { code: "untrusted-artifact-producer" });
  }
  if (!/^[0-9]+$/.test(String(manifest.workflow_run_id ?? ""))) {
    throw new PackageEvidenceError(
      `manifest workflow run ${manifest.workflow_run_id} is not numeric`, 1,
      { code: "provenance-field-missing" });
  }
  if (!/^[a-f0-9]{64}$/.test(String(manifest.archive_sha256 ?? ""))) {
    throw new PackageEvidenceError(
      `manifest archive digest ${manifest.archive_sha256} is not sha256`, 1,
      { code: "provenance-field-missing" });
  }
  if (!/^[a-f0-9]{64}$/.test(String(manifest.inventory_sha256 ?? ""))) {
    throw new PackageEvidenceError(
      `manifest inventory digest ${manifest.inventory_sha256} is not sha256`, 1,
      { code: "provenance-field-missing" });
  }
  if (!Number.isSafeInteger(manifest.file_count) || manifest.file_count <= 0) {
    throw new PackageEvidenceError(
      `manifest file count ${manifest.file_count} is invalid`, 1,
      { code: "provenance-field-missing" });
  }
  return manifest;
}

export function requireArtifactMembers(members) {
  const required = new Set(["deployment-manifest.json", "build-raw/site.tgz"]);
  const seen = new Set();
  for (const member of members) {
    const directory = member.endsWith("/");
    const key = member.replace(/\/+$/, "");
    if (directory && key !== "build-raw") {
      throw new PackageEvidenceError(`unexpected artifact directory ${member}`, 1,
        { code: "untrusted-artifact-producer", offendingPath: member });
    }
    if (!directory && !required.has(member)) {
      throw new PackageEvidenceError(`unexpected artifact member ${member}`, 1,
        { code: "untrusted-artifact-producer", offendingPath: member });
    }
    if (member.startsWith("/") || member.includes("\\") || key.split("/").includes("..")) {
      throw new PackageEvidenceError(`unsafe artifact member ${member}`, 1,
        { code: "untrusted-artifact-producer", offendingPath: member });
    }
    if (seen.has(key)) {
      throw new PackageEvidenceError(`duplicate artifact member ${member}`, 1,
        { code: "untrusted-artifact-producer", offendingPath: member });
    }
    seen.add(key);
  }
  for (const name of required) {
    if (!seen.has(name)) {
      throw new PackageEvidenceError(`archive is missing ${name}`, 1,
        { code: "package-evidence-missing", offendingPath: name });
    }
  }
}

// `unzip -Z1` lists names only, so a crafted artifact could still name a
// symlink that Info-ZIP would materialize before the inventory walk. The long
// listing carries the entry type; only a regular file or a directory passes.
export function requireRegularZipEntries(listing) {
  for (const line of String(listing ?? "").split(/\r?\n/)) {
    const match = /^([-dlbcps?])[rwxStTs-]{9}\s/.exec(line);
    if (!match) continue;
    if (match[1] === "-" || match[1] === "d") continue;
    const member = line.trim().split(/\s+/).at(-1);
    throw new PackageEvidenceError(
      `archive member ${member} is not a regular file or directory`, 1,
      { code: "archive-entry-rejected", offendingPath: member });
  }
}

export function pythonExecutable(env = process.env) {
  return env.PYTHON ?? (process.platform === "win32" ? "python" : "python3");
}

export function extractArchive(archivePath, extractRoot, exec = execFileSync) {
  try {
    exec(pythonExecutable(), [
      path.join(path.dirname(fileURLToPath(import.meta.url)), "extract-deployment-archive.py"),
      archivePath,
      extractRoot,
    ], { stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    const detail = String(error?.stderr ?? "").trim();
    let parsed = {};
    try {
      parsed = JSON.parse(detail.split(/\r?\n/).at(-1));
    } catch {}
    // Exit 3 plus the parser's own code is a rejection; a missing interpreter
    // or a traceback is an evidence failure, not an archive verdict.
    const rejected = error?.status === 3 && parsed.code === "archive-entry-rejected";
    throw new PackageEvidenceError(
      parsed.failure ?? `archive extraction failed: ${detail || error.message}`, 1,
      rejected
        ? { code: "archive-entry-rejected", offendingPath: parsed.offendingPath ?? undefined }
        : undefined);
  }
}

export function verifyAttestation(subject, manifest, repo, exec = execFileSync) {
  try {
    exec("gh", [
      "attestation", "verify", subject,
      "--repo", repo,
      "--cert-identity", `https://github.com/${manifest.workflow_ref}`,
      "--deny-self-hosted-runners",
    ], { env: { ...process.env, GH_TOKEN: process.env.GH_TOKEN }, stdio: "pipe" });
  } catch (error) {
    throw new PackageEvidenceError(
      `attestation unverified for ${path.basename(subject)}: ${error.message}`, 1,
      { code: "attestation-unverified", offendingPath: path.basename(subject) });
  }
}

export function requireArchiveDigest(archiveSha, manifest) {
  if (archiveSha !== manifest.archive_sha256) {
    throw new PackageEvidenceError(
      `archive sha256 ${archiveSha} != manifest ${manifest.archive_sha256}`, 1,
      { code: "package-digest-mismatch" });
  }
}

export function requireInventory(inventory, manifest) {
  if (inventory.length !== manifest.file_count) {
    throw new PackageEvidenceError(
      `extracted file count ${inventory.length} != manifest ${manifest.file_count}`, 1,
      { code: "package-inventory-mismatch" });
  }
  if (inventoryDigest(inventory) !== manifest.inventory_sha256) {
    throw new PackageEvidenceError("extracted inventory digest != manifest inventory_sha256", 1,
      { code: "package-inventory-mismatch" });
  }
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
    throw new PackageEvidenceError(
      `Vercel returned an unexpected deployment id ${deployment.id}`, 1,
      { code: "deployment-id-mismatch" });
  }
  if (deployment.url !== host) {
    throw new PackageEvidenceError(
      `Vercel deployment url ${deployment.url} != ${host}`, 1,
      { code: "deployment-id-mismatch" });
  }
  if (typeof projectId !== "string" || projectId.length === 0) {
    throw new PackageEvidenceError("The Vercel project id is required", 2);
  }
  if (deployment.projectId !== projectId) {
    throw new PackageEvidenceError(
      `Vercel deployment project ${deployment.projectId} != ${projectId}`, 1,
      { code: "deployment-id-mismatch" });
  }
  if (deployment.readyState !== "READY") {
    throw new PackageEvidenceError(`Vercel deployment ${deployment.id} is ${deployment.readyState}, not READY`);
  }

  if (String(deployment.meta?.githubCommitSha ?? "").toLowerCase() !== sha) {
    throw new PackageEvidenceError(
      `Vercel deployment commit ${deployment.meta?.githubCommitSha} != ${sha}`, 1,
      { code: "source-sha-mismatch" });
  }
  return deployment.id;
}

export function selectArtifact(artifacts, expectedRunId) {
  const usable = artifacts.filter((artifact) => artifact?.expired === false);
  if (usable.length === 0) {
    throw new PackageEvidenceError("deployment artifact is missing", 1,
      { code: "package-evidence-missing" });
  }
  if (usable.length > 1) {
    throw new PackageEvidenceError(
      `${usable.length} unexpired deployment artifacts compete for one deployment`, 1,
      { code: "untrusted-artifact-producer" });
  }
  const artifact = usable[0];
  if (expectedRunId !== undefined && String(artifact.workflow_run?.id) !== String(expectedRunId)) {
    throw new PackageEvidenceError(
      `artifact run ${artifact.workflow_run?.id} != manifest run ${expectedRunId}`, 1,
      { code: "untrusted-artifact-producer" });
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
      `VERCEL_DEPLOYMENT_ID ${knownId} != resolved ${deploymentId}`, 1,
      { code: "deployment-id-mismatch" });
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

  requireArtifactMembers(
    execFileSync("unzip", ["-Z1", zipPath], { encoding: "utf8" }).split(/\r?\n/).filter(Boolean),
  );
  requireRegularZipEntries(
    execFileSync("unzip", ["-Z", "-l", zipPath], {
      encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
    }),
  );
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
  requireArchiveDigest(archiveSha, manifest);

  for (const subject of [archivePath, manifestPath]) verifyAttestation(subject, manifest, repo);

  // Validate and extract from one parser: a separate tar listing check would
  // reintroduce the name-precedence differential the deploy side avoids.
  const extractRoot = path.join(work, "extract");
  await mkdir(extractRoot, { recursive: true });
  extractArchive(archivePath, extractRoot);

  let inventory;
  try {
    inventory = collectInventory(extractRoot);
  } catch (error) {
    throw new PackageEvidenceError(error.message, 1, {
      code: outcomeCode(error, "package-evidence-failed"),
      offendingPath: error?.offendingPath,
    });
  }
  requireInventory(inventory, manifest);

  const packageDir = path.join(extractRoot, ".vercel", "output");
  const packageStat = await readFile(path.join(packageDir, "config.json")).catch(() => undefined);
  if (!packageStat) {
    throw new PackageEvidenceError("extracted package has no .vercel/output/config.json", 1,
      { code: "package-layout-invalid", offendingPath: ".vercel/output/config.json" });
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

function invokedDirectly() {
  if (!process.argv[1]) return false;
  const self = realpathSync(fileURLToPath(import.meta.url));
  const entry = realpathSync(process.argv[1]);
  return process.platform === "win32"
    ? self.toLowerCase() === entry.toLowerCase()
    : self === entry;
}

if (invokedDirectly()) {
  main().catch(async (error) => {
    const receipt = await writeFailureReceipt(error, "package-evidence");
    console.error(`Deployment package evidence failed [${receipt.code}]: ${receipt.failure}`);
    process.exitCode = error instanceof PackageEvidenceError ? error.exitCode : 1;
  });
}
