import { execFileSync } from "node:child_process";
import process from "node:process";
import { requireReviewedPrebuilt } from "./lib/deployment-target.mjs";
import { writeFailureReceipt } from "./lib/smoke-receipt.mjs";

async function main() {
  const { DEPLOYMENT_SHA, DEPLOYMENT_ENVIRONMENT, GH_TOKEN } = process.env;
  if (!/^[0-9a-f]{40}$/.test(DEPLOYMENT_SHA ?? "") || !GH_TOKEN) {
    throw new Error("The trusted source check requires the resolved deployment SHA and workflow token");
  }

  if (DEPLOYMENT_ENVIRONMENT === "Production") {
    // This program runs from the protected main checkout before candidate code is loaded.
    const mainHistory = execFileSync("git", ["rev-list", "--first-parent", "HEAD"], { encoding: "utf8" });
    if (!mainHistory.split(/\r?\n/).includes(DEPLOYMENT_SHA)) {
      throw new Error("Production deploy smoke requires an exact protected-main revision");
    }
  } else if (DEPLOYMENT_ENVIRONMENT === "Preview") {
    // A Preview is smoked only when its source is a reviewed PR head or a
    // commit on protected main. The result is explicitly agent-run evidence.
    await requireReviewedPrebuilt(DEPLOYMENT_SHA, GH_TOKEN);
  } else {
    throw new Error("Unsupported deployment environment");
  }
}

main().catch(async (error) => {
  const receipt = await writeFailureReceipt(error, "source");
  console.error(`Deployment source check failed [${receipt.code}]: ${receipt.failure}`);
  process.exitCode = 1;
});
