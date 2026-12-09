import { appendFile, readFile } from "node:fs/promises";
import process from "node:process";
import { writeFailureReceipt } from "./lib/smoke-receipt.mjs";
import {
  deploymentRequest,
  repository,
  requireReviewedPrebuilt,
  resolveDeployment,
  resolvePrebuiltDeployment,
} from "./lib/deployment-target.mjs";

async function main() {
  const { GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_OUTPUT, GH_TOKEN } = process.env;
  if (!GITHUB_EVENT_NAME || !GITHUB_EVENT_PATH || !GITHUB_OUTPUT || !GH_TOKEN) {
    throw new Error("The resolver requires the Actions event, workflow token and output file");
  }

  // Prebuilt (CLI) deployments have no Vercel-created GitHub deployment, so a
  // dispatch may name the Vercel deployment id and its immutable origin instead.
  const vercelDeploymentId = process.env.INPUT_VERCEL_DEPLOYMENT_ID?.trim();
  const immutableOriginInput = process.env.INPUT_IMMUTABLE_ORIGIN?.trim();
  const sourceSha = process.env.INPUT_SOURCE_SHA?.trim();
  let target;
  if (vercelDeploymentId || immutableOriginInput || sourceSha) {
    if (!vercelDeploymentId || !immutableOriginInput || !sourceSha) {
      throw new Error(
        "A prebuilt dispatch requires vercel_deployment_id, immutable_origin and source_sha together",
      );
    }
    // The workflow if: already restricts this to main; check it here too so the
    // script is not safe only because of its caller.
    const event = JSON.parse(await readFile(GITHUB_EVENT_PATH, "utf8"));
    if (GITHUB_EVENT_NAME !== "workflow_dispatch" ||
        event.repository?.full_name !== repository ||
        event.repository?.fork !== false ||
        (process.env.GITHUB_REPOSITORY !== undefined && process.env.GITHUB_REPOSITORY !== repository) ||
        event.ref !== "refs/heads/main") {
      throw new Error(
        `A prebuilt dispatch must be a workflow_dispatch on ${repository} from refs/heads/main`,
      );
    }
    target = await resolvePrebuiltDeployment({
      vercelDeploymentId,
      origin: immutableOriginInput,
      sha: sourceSha,
      environment: process.env.INPUT_DEPLOYMENT_ENVIRONMENT ?? "preview",
      target: process.env.INPUT_TARGET ?? "immutable",
      token: process.env.VERCEL_DEPLOYMENT_READ_TOKEN,
      teamId: process.env.VERCEL_ORG_ID,
      projectId: process.env.VERCEL_PROJECT_ID,
    });
    if (target.environment === "Preview") {
      await requireReviewedPrebuilt(sourceSha, GH_TOKEN);
    }
  } else {
    const event = JSON.parse(await readFile(GITHUB_EVENT_PATH, "utf8"));
    const request = deploymentRequest(GITHUB_EVENT_NAME, event);
    target = await resolveDeployment(request, GH_TOKEN);
  }

  await appendFile(
    GITHUB_OUTPUT,
    Object.entries(target).map(([key, value]) => `${key}=${value}\n`).join(""),
  );
  console.log(JSON.stringify(target));
}

main().catch(async (error) => {
  const receipt = await writeFailureReceipt(error, "resolve");
  console.error(`Deployment resolution failed [${receipt.code}]: ${receipt.failure}`);
  process.exitCode = 1;
});
