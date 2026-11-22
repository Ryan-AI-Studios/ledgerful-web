import { execFileSync } from "node:child_process";
import process from "node:process";
import { githubGet, isReviewedPreview } from "./lib/deployment-target.mjs";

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
  const prefix = `commits/${DEPLOYMENT_SHA}`;
  const [pulls, checks] = await Promise.all([
    githubGet(`${prefix}/pulls?per_page=100`, GH_TOKEN),
    githubGet(`${prefix}/status?per_page=100`, GH_TOKEN),
  ]);
  if (!isReviewedPreview(DEPLOYMENT_SHA, pulls, checks)) {
    throw new Error("Protected Preview smoke requires the reviewed SHA of an open same-repository PR");
  }
} else {
  throw new Error("Unsupported deployment environment");
}
