import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import {
  platformEnvironment, resolveReviewedLocalPreview, runCommand, runDeploymentSmoke,
} from "./lib/deployment-execution.mjs";
import { requireReviewedPreview } from "./lib/deployment-target.mjs";

const [expectedSha, deploymentId, statusId, ...extra] = process.argv.slice(2);
if (!expectedSha || !deploymentId || !statusId || extra.length) {
  throw new Error("Usage: node scripts/check-reviewed-preview.mjs <reviewed-sha> <deployment-id> <status-id>");
}

const env = process.env;
const platform = platformEnvironment(env);
const checkout = process.cwd();
const git = (...args) => execFileSync("git", args, {
  cwd: checkout, env: platform, encoding: "utf8",
}).trim();
const root = path.resolve(git("rev-parse", "--show-toplevel"));
if (root !== checkout || git("status", "--porcelain", "--untracked-files=all")) {
  throw new Error("Run from the root of a clean checkout of the reviewed revision");
}
const target = await resolveReviewedLocalPreview({
  expectedSha, checkedOutSha: git("rev-parse", "HEAD"), deploymentId, statusId, env,
});

const isolated = await mkdtemp(path.join(tmpdir(), "ledgerful-reviewed-preview-"));
const source = path.join(isolated, "source");
const archive = path.join(isolated, "reviewed.tar");
await mkdir(source);
git("archive", "--format=tar", `--output=${archive}`, target.sha);
runCommand("tar", ["-xf", archive, "-C", source], checkout, platform);
console.log(`Reviewed Preview verification workspace: ${source}`);

const build = { ...platform, CI: "1", VERCEL_ENV: "preview",
  VERCEL_GIT_COMMIT_SHA: target.sha, NEXT_PUBLIC_ALLOW_INDEXING: "true" };
if (env.ENABLE_SOC2_MAPPING === "true") build.ENABLE_SOC2_MAPPING = "true";
for (const args of [["ci"], ["run", "build"]]) {
  if (process.platform === "win32") {
    runCommand("cmd.exe", ["/d", "/c", "npm", ...args], source, build);
  } else {
    runCommand("npm", args, source, build);
  }
}
runCommand(process.execPath, ["node_modules/@playwright/test/cli.js", "install", "chromium"], source, build);

await requireReviewedPreview(target.sha, env.GH_TOKEN);
const smoke = { ...env, CI: "1" };
if (env.DEPLOYMENT_PACKAGE_DIR) smoke.DEPLOYMENT_PACKAGE_DIR = path.resolve(checkout, env.DEPLOYMENT_PACKAGE_DIR);
await runDeploymentSmoke({ target, env: smoke, cwd: source, transport: "local-reviewed-preview" });
