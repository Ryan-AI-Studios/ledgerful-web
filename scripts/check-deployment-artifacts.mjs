import process from "node:process";
import { requireArtifact } from "./lib/deployment-artifact-routes.mjs";
import { verifyDeploymentArtifacts } from "./lib/deployment-artifacts.mjs";

function parseArgs(args) {
  const [flag, expectedSha, packageFlag, packageDir] = args;
  requireArtifact(flag === "--sha" && /^[a-f0-9]{40}$/.test(expectedSha ?? "") &&
    (args.length === 2 || (args.length === 4 && packageFlag === "--package" && packageDir)),
  "Usage: node scripts/check-deployment-artifacts.mjs --sha <40-character git SHA> [--package <output directory>]");
  return { expectedSha, packageDir };
}

try {
  const { expectedSha, packageDir } = parseArgs(process.argv.slice(2));
  const result = await verifyDeploymentArtifacts(expectedSha, packageDir);
  console.log(JSON.stringify({ expectedSha, ...result }));
} catch (error) {
  console.error(`Deployment artifact check failed: ${error.message}`);
  process.exitCode = 1;
}
