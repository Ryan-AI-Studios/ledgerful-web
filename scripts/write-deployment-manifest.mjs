// Write the deploy-side deployment manifest (0612 section 3.1).
//
// Usage:
//   node scripts/write-deployment-manifest.mjs <output.json> \
//     --root <extracted-artifact-dir> \
//     --deployment-id dpl_... \
//     --source-sha <40 hex> \
//     --archive-sha256 <64 hex> \
//     --workflow-ref <owner/repo/.github/workflows/x.yml@ref> \
//     --workflow-run-id <numeric> \
//     --target <preview|production>
//
// Exit: 0 written, 2 invalid arguments or an inventory that cannot be trusted.

import { writeFileSync } from "node:fs";
import process from "node:process";
import {
  ManifestError,
  buildDeploymentManifest,
  collectInventory,
} from "./lib/deployment-manifest.mjs";

const args = process.argv.slice(2);
const output = args.shift();
if (!output) {
  console.error("write-deployment-manifest: missing output path");
  process.exit(2);
}

const flags = new Map();
for (let i = 0; i < args.length; i += 2) {
  const key = args[i];
  const value = args[i + 1];
  if (!key?.startsWith("--") || value === undefined) {
    console.error(`write-deployment-manifest: bad argument pair ${JSON.stringify([key, value])}`);
    process.exit(2);
  }
  flags.set(key.slice(2), value);
}

const required = [
  "root",
  "deployment-id",
  "source-sha",
  "archive-sha256",
  "workflow-ref",
  "workflow-run-id",
  "target",
];
for (const key of required) {
  if (!flags.has(key)) {
    console.error(`write-deployment-manifest: missing --${key}`);
    process.exit(2);
  }
}

try {
  const entries = collectInventory(flags.get("root"));
  const manifest = buildDeploymentManifest({
    deploymentId: flags.get("deployment-id"),
    sourceSha: flags.get("source-sha"),
    archiveSha256: flags.get("archive-sha256"),
    entries,
    workflowRef: flags.get("workflow-ref"),
    workflowRunId: flags.get("workflow-run-id"),
    target: flags.get("target"),
  });
  writeFileSync(output, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(
    `deployment manifest: ${manifest.deployment_id} files=${manifest.file_count} inventory=${manifest.inventory_sha256}`,
  );
} catch (error) {
  if (error instanceof ManifestError) {
    console.error(`write-deployment-manifest: ${error.message}`);
    process.exit(2);
  }
  throw error;
}
