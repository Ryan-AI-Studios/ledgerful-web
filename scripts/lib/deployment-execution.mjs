import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import {
  deploymentRequest, immutableOrigin, publicOrigin, repository, requireReviewedPreview, resolveDeployment,
} from "./deployment-target.mjs";
import { readAliasAssignment, readPreviewDeployment, requireSameAssignment } from "./vercel-deployment.mjs";

// Each subprocess gets only the platform settings and inputs it needs.
const platformVariables = new Set([
  "PATH", "PATHEXT", "COMSPEC", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR",
  "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "CI", "PLAYWRIGHT_BROWSERS_PATH",
]);

export function platformEnvironment(env) {
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => platformVariables.has(name.toUpperCase())),
  );
}

export async function resolveReviewedLocalPreview({
  expectedSha, checkedOutSha, deploymentId, statusId, env, fetchImpl = fetch,
}) {
  if (env.GITHUB_ACTIONS === "true") throw new Error("The reviewed Preview fallback runs only in an operator's local checkout");
  if (!/^[0-9a-f]{40}$/.test(expectedSha ?? "") || checkedOutSha !== expectedSha) {
    throw new Error("The local checkout must match the exact reviewed Preview SHA");
  }
  if (!env.GH_TOKEN || !env.VERCEL_DEPLOYMENT_READ_TOKEN || !env.VERCEL_AUTOMATION_BYPASS_SECRET) {
    throw new Error("The reviewed Preview fallback requires approved GitHub and Vercel access");
  }
  const request = deploymentRequest("workflow_dispatch", {
    repository: { full_name: repository, fork: false },
    inputs: { deployment_id: deploymentId, status_id: statusId, target: "immutable" },
  });
  const resolved = await resolveDeployment(request, env.GH_TOKEN, fetchImpl);
  if (resolved.sha !== expectedSha || resolved.environment !== "Preview") {
    throw new Error("The deployment tuple must identify a successful Preview of the exact reviewed SHA");
  }
  await requireReviewedPreview(expectedSha, env.GH_TOKEN, fetchImpl);
  return resolved;
}

export function smokeEnvironment(target, env) {
  const origin = immutableOrigin(target.immutable_origin);
  const alias = target.target === "public-alias";
  const production = target.environment === "Production";
  if (!(target.target === "immutable" || alias) ||
      !(production || target.environment === "Preview") ||
      (alias && !production) || target.base_url !== (alias ? publicOrigin : origin) ||
      target.expect_indexing !== String(production) ||
      !/^[0-9a-f]{40}$/.test(target.sha ?? "") ||
      !/^[1-9][0-9]*$/.test(target.deployment_id ?? "") ||
      !/^[1-9][0-9]*$/.test(target.status_id ?? "")) {
    throw new Error("Expected a resolved deployment tuple for smoke execution");
  }

  const child = {
    ...platformEnvironment(env),
    PLAYWRIGHT_BASE_URL: target.base_url,
    EXPECT_INDEXING: target.expect_indexing,
    DEPLOYMENT_SHA: target.sha,
    DEPLOYMENT_ID: target.deployment_id,
    DEPLOYMENT_STATUS_ID: target.status_id,
    DEPLOYMENT_IMMUTABLE_ORIGIN: origin,
  };
  for (const key of ["ENABLE_SOC2_MAPPING", "DEPLOYMENT_PACKAGE_DIR", "GITHUB_RUN_ID"]) {
    if (env[key] !== undefined) child[key] = env[key];
  }
  if (!alias && env.VERCEL_AUTOMATION_BYPASS_SECRET) {
    child.VERCEL_AUTOMATION_BYPASS_SECRET = env.VERCEL_AUTOMATION_BYPASS_SECRET;
  }
  return child;
}

export function runCommand(command, args, cwd, env) {
  const result = spawnSync(command, args, { cwd, env, stdio: "inherit" });
  if (result.error || result.status !== 0) {
    throw new Error(`${command} ${args[0] ?? ""} failed (${result.status ?? result.error?.code ?? "signal"})`);
  }
}

export async function runDeploymentSmoke({
  target, env, cwd, transport, fetchImpl = fetch, run = runCommand,
}) {
  const child = smokeEnvironment(target, env);
  const alias = target.target === "public-alias";
  const localPreview = transport === "local-reviewed-preview";
  if (localPreview && (alias || target.environment !== "Preview")) {
    throw new Error("The reviewed local runner requires an immutable Preview");
  }
  const output = path.join(cwd, "output", "deploy-smoke");
  await mkdir(output, { recursive: true });
  const directory = await mkdtemp(path.join(output, "run-"));
  const httpPath = path.join(directory, "deployed-documents.json");
  const receiptPath = path.join(directory, "deployment-smoke.json");
  const receipt = {
    target, transport, workflowRunId: child.GITHUB_RUN_ID,
    eventDispatchEquivalence: "unverified",
    outcome: "failed",
  };
  const aliasAssignment = () => readAliasAssignment(
    target.immutable_origin, env.VERCEL_DEPLOYMENT_READ_TOKEN, fetchImpl,
  );
  const previewDeployment = () => readPreviewDeployment(
    target.immutable_origin, target.sha, env.VERCEL_DEPLOYMENT_READ_TOKEN, fetchImpl,
  );

  try {
    if (alias) receipt.aliasBefore = await aliasAssignment();
    if (localPreview) receipt.previewBefore = await previewDeployment();
    try {
      await run(process.execPath, ["scripts/check-subresource-integrity.mjs"], cwd, child);
      await run(process.execPath, ["scripts/check-deployed-documents.mjs"], cwd, { ...child, DEPLOYMENT_RECEIPT: httpPath });
      receipt.documentsSha256 = createHash("sha256").update(await readFile(httpPath)).digest("hex");
      await run(process.execPath, [
        "node_modules/@playwright/test/cli.js", "test", "tests/e2e/public-site.spec.ts",
        "--grep", "loads without runtime",
      ], cwd, child);
    } finally {
      if (alias) {
        receipt.aliasAfter = await aliasAssignment();
        requireSameAssignment(receipt.aliasBefore, receipt.aliasAfter);
      }
      if (localPreview) {
        receipt.previewAfter = await previewDeployment();
        if (receipt.previewBefore.deploymentId !== receipt.previewAfter.deploymentId) {
          throw new Error("Vercel Preview identity changed during the smoke");
        }
      }
    }
    receipt.outcome = "passed";
  } catch (error) {
    receipt.failure = error instanceof Error ? error.message : "Deployment checks failed";
    throw error;
  } finally {
    await writeFile(receiptPath, JSON.stringify(receipt, null, 2) + "\n");
    console.log(`Deployment smoke receipt: ${receiptPath}`);
  }
  return receipt;
}
