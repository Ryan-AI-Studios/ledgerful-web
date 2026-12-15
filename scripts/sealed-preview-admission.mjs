// Resolve these helpers from the caller-verified control checkout.
import { githubGet, repository, repositoryApi } from './lib/deployment-target.mjs';
import { reviewedPreviewArtifactName } from './lib/reviewed-preview-artifact.mjs';
import { reviewedPreviewRepositoryId, reviewedPreviewWorkflowPath } from './lib/reviewed-preview-source.mjs';

// Two members, site.tgz and reviewed-preview-seal.json; outer ZIP bound only.
// A separate exact-member, bounded ZIP parser and digest check remain mandatory.
export const MAX_SEALED_ZIP_BYTES = 2 ** 30 + 2 ** 20;
export const SEALED_MEMBERS = Object.freeze(['site.tgz', 'reviewed-preview-seal.json']);
const DECIMAL = /^[1-9][0-9]*$/;
const DIGEST = /^sha256:[0-9a-f]{64}$/;
const UTC = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;

function number(value, label) {
  if (typeof value !== 'string' || !DECIMAL.test(value)) throw Error(`Invalid ${label}`);
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0 || String(n) !== value) throw Error(`Invalid ${label}`);
  return n;
}
function instant(value) {
  if (typeof value !== 'string' || !UTC.test(value)) throw Error('Invalid provider time');
  const n = Date.parse(value);
  if (!Number.isFinite(n) || new Date(n).toISOString() !== value.replace('Z', '.000Z')) throw Error('Invalid provider time');
  return n;
}
function complete(listing, field) {
  if (!listing || !Array.isArray(listing[field]) || !Number.isSafeInteger(listing.total_count) ||
      listing.total_count < 0 || listing.total_count !== listing[field].length || listing.total_count > 100) {
    throw Error(`Incomplete ${field} listing`);
  }
  return listing[field];
}

// workflow, source and artifactId are independently trusted expected inputs.
// This does NOT establish ZIP bytes, review, attestations, or signer claims.
export async function admitSealedPreview({ workflow, source, artifactId, token, fetchImpl = fetch }) {
  // Snapshot the caller-owned identities before validation and before any await.
  const pinnedWorkflow = workflow && { path: workflow.path, ref: workflow.ref, sha: workflow.sha,
    runId: workflow.runId, attempt: workflow.attempt };
  const pinnedSource = source && { pull: source.pull, sha: source.sha, ref: source.ref,
    reviewStatusId: source.reviewStatusId };
  const name = `sealed-${reviewedPreviewArtifactName(pinnedWorkflow, pinnedSource)}`;
  const runId = number(pinnedWorkflow.runId, 'run ID');
  const attempt = number(pinnedWorkflow.attempt, 'attempt');
  const artifactNumber = number(artifactId, 'artifact ID');
  const validRun = r => r && r.id === runId && r.run_attempt === attempt && r.event === 'workflow_dispatch' &&
    r.path === reviewedPreviewWorkflowPath && r.head_branch === 'main' && r.head_sha === pinnedWorkflow.sha &&
    r.repository?.id === reviewedPreviewRepositoryId && r.head_repository?.id === reviewedPreviewRepositoryId &&
    r.repository?.full_name === repository && r.head_repository?.full_name === repository &&
    r.status === 'completed' && r.conclusion === 'success';
  const [latest, attemptRun, jobListing, artifactListing, artifact] = await Promise.all([
    githubGet(`actions/runs/${pinnedWorkflow.runId}`, token, fetchImpl),
    githubGet(`actions/runs/${pinnedWorkflow.runId}/attempts/${pinnedWorkflow.attempt}`, token, fetchImpl),
    githubGet(`actions/runs/${pinnedWorkflow.runId}/attempts/${pinnedWorkflow.attempt}/jobs?per_page=100`, token, fetchImpl),
    githubGet(`actions/runs/${pinnedWorkflow.runId}/artifacts?per_page=100`, token, fetchImpl),
    githubGet(`actions/artifacts/${artifactId}`, token, fetchImpl),
  ]);
  if (!validRun(latest) || !validRun(attemptRun)) throw Error('Run or attempt is not the pinned completed successful dispatch');
  const sealers = complete(jobListing, 'jobs').filter(j => j?.name === 'Verify reviewed candidate package');
  if (sealers.length !== 1) throw Error('Expected exactly one sealer job');
  const job = sealers[0];
  if (!Number.isSafeInteger(job.id) || job.id <= 0 || job.run_id !== runId || job.run_attempt !== attempt ||
      job.head_sha !== pinnedWorkflow.sha || job.status !== 'completed' || job.conclusion !== 'success') {
    throw Error('Sealer job is not a successful pinned attempt');
  }
  const start = instant(job.started_at), end = instant(job.completed_at);
  if (end < start) throw Error('Sealer job timestamps inverted');
  const candidates = complete(artifactListing, 'artifacts').filter(a => a?.name === name);
  if (candidates.length !== 1 || candidates[0].id !== artifactNumber) throw Error('Expected one exact sealed artifact');
  const artifactUrl = `${repositoryApi}/actions/artifacts/${artifactId}`;
  const validArtifact = a => a && a.id === artifactNumber && a.name === name && a.expired === false &&
    a.url === artifactUrl && a.archive_download_url === `${artifactUrl}/zip` &&
    typeof a.digest === 'string' && a.digest.length === 71 && DIGEST.test(a.digest) &&
    Number.isSafeInteger(a.size_in_bytes) && a.size_in_bytes > 0 && a.size_in_bytes <= MAX_SEALED_ZIP_BYTES &&
    a.workflow_run?.id === runId && a.workflow_run.repository_id === reviewedPreviewRepositoryId &&
    a.workflow_run.head_repository_id === reviewedPreviewRepositoryId &&
    a.workflow_run.head_branch === 'main' && a.workflow_run.head_sha === pinnedWorkflow.sha;
  if (!validArtifact(artifact) || !validArtifact(candidates[0]) ||
      artifact.digest !== candidates[0].digest || artifact.size_in_bytes !== candidates[0].size_in_bytes ||
      artifact.created_at !== candidates[0].created_at) throw Error('Artifact provider records differ');
  const created = instant(artifact.created_at);
  if (created < start || created > end) throw Error('Artifact creation is outside sealer job');
  const finalLatest = await githubGet(`actions/runs/${pinnedWorkflow.runId}`, token, fetchImpl);
  if (!validRun(finalLatest)) throw Error('Run attempt changed during admission');
  return { id: artifactId, name, sha256: artifact.digest.slice(7), bytes: artifact.size_in_bytes,
           sealerJobId: job.id, runId: pinnedWorkflow.runId, attempt: pinnedWorkflow.attempt };
}
