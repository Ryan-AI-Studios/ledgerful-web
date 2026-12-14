import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import {
  requireReviewedPreviewWorkflow, resolveReviewedPreviewSource,
} from "./lib/reviewed-preview-source.mjs";
import {
  reviewedPreviewArtifactName, resolveReviewedPreviewArtifact,
} from "./lib/reviewed-preview-artifact.mjs";

async function main(env) {
  const workflow = requireReviewedPreviewWorkflow(env);
  const trustedHead = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  if (trustedHead !== workflow.sha || !env.GITHUB_OUTPUT) {
    throw new Error("The workflow checkout differs from the trusted dispatch commit");
  }
  const source = await resolveReviewedPreviewSource({
    pull: env.PREVIEW_PULL,
    sha: env.PREVIEW_SOURCE_SHA,
    token: env.GH_TOKEN,
  });
  const artifactName = reviewedPreviewArtifactName(workflow, source);
  if (process.argv[2] === "admit") {
    appendFileSync(env.GITHUB_OUTPUT, [
      `source_sha=${source.sha}`,
      `review_status_id=${source.reviewStatusId}`,
      `artifact_name=${artifactName}`,
      "",
    ].join("\n"));
    console.log(JSON.stringify({ workflow, source, artifactName }));
    return;
  }
  if (process.argv[2] === "verify-artifact") {
    if (String(source.reviewStatusId) !== env.PREVIEW_REVIEW_STATUS_ID) {
      throw new Error("The authorized review changed during the Preview build");
    }
    const artifact = await resolveReviewedPreviewArtifact({
      workflow, source, artifactId: env.PREVIEW_ARTIFACT_ID, token: env.GH_TOKEN,
    });
    appendFileSync(env.GITHUB_OUTPUT, [
      `artifact_id=${artifact.id}`,
      `artifact_sha256=${artifact.sha256}`,
      `artifact_bytes=${artifact.bytes}`,
      `producer_job_id=${artifact.producerJobId}`,
      `source_pull=${source.pull}`,
      `source_ref=${source.ref}`,
      `review_status_id=${source.reviewStatusId}`,
      "",
    ].join("\n"));
    console.log(JSON.stringify({ workflow, source, artifact }));
    return;
  }
  throw new Error("Expected admit or verify-artifact");
}

main(process.env).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
