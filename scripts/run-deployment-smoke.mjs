import process from "node:process";
import { publicOrigin } from "./lib/deployment-target.mjs";
import { runDeploymentSmoke } from "./lib/deployment-execution.mjs";
import { outcomeCode, writeFailureReceipt } from "./lib/smoke-receipt.mjs";

const env = process.env;
const target = {
  sha: env.DEPLOYMENT_SHA,
  environment: env.DEPLOYMENT_ENVIRONMENT,
  expect_indexing: env.EXPECT_INDEXING,
  deployment_id: env.DEPLOYMENT_ID,
  status_id: env.DEPLOYMENT_STATUS_ID,
  target: env.PLAYWRIGHT_BASE_URL === publicOrigin ? "public-alias" : "immutable",
  base_url: env.PLAYWRIGHT_BASE_URL,
  immutable_origin: env.DEPLOYMENT_IMMUTABLE_ORIGIN,
};
await runDeploymentSmoke({
  target, env, cwd: process.cwd(), transport: env.GITHUB_EVENT_NAME ?? "local-runtime",
}).catch(async (error) => {
  // smokeEnvironment throws before the smoke receipt exists; a later failure
  // already wrote output/deploy-smoke/run-*/deployment-smoke.json.
  const receipt = error?.receiptWritten
    ? { code: outcomeCode(error, "smoke-check-failed") }
    : await writeFailureReceipt(error, "runtime");
  console.error(`Deployment smoke failed [${receipt.code}]: ${error.message}`);
  process.exitCode = 1;
});
