import { appendFile, readFile } from "node:fs/promises";
import process from "node:process";
import {
  deploymentRequest,
  githubGet,
  verifyDeployment,
} from "./lib/deployment-target.mjs";

const { GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_OUTPUT, GH_TOKEN } = process.env;
if (!GITHUB_EVENT_NAME || !GITHUB_EVENT_PATH || !GITHUB_OUTPUT || !GH_TOKEN) {
  throw new Error("The resolver requires the Actions event, workflow token and output file");
}

const event = JSON.parse(await readFile(GITHUB_EVENT_PATH, "utf8"));
const request = deploymentRequest(GITHUB_EVENT_NAME, event);
const path = `deployments/${request.deploymentId}`;
const [deployment, status] = await Promise.all([
  githubGet(path, GH_TOKEN),
  githubGet(`${path}/statuses/${request.statusId}`, GH_TOKEN),
]);
const target = verifyDeployment(request, deployment, status);

await appendFile(
  GITHUB_OUTPUT,
  Object.entries(target).map(([key, value]) => `${key}=${value}\n`).join(""),
);
console.log(JSON.stringify(target));
