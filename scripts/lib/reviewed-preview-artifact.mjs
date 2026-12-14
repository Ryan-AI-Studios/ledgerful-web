import { githubGet, repository, repositoryApi } from './deployment-target.mjs';
import { reviewedPreviewRepositoryId, reviewedPreviewWorkflowPath } from './reviewed-preview-source.mjs';

// The ZIP holds a single member with a 1 GiB ceiling, plus bounded ZIP framing.
const MAX_ARTIFACT_BYTES = 2 ** 30 + 2 ** 20;
const SHA = /^[0-9a-f]{40}$/;
const DIGEST = /^sha256:([0-9a-f]{64})$/;
const DECIMAL = /^[1-9][0-9]*$/;
const UTC_SECOND = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const PRODUCER = 'Build reviewed candidate';

function canonicalNumber(value, label) {
  if (typeof value !== 'string' || !DECIMAL.test(value)) throw new Error(`Invalid ${label}`);
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number <= 0 || String(number) !== value) throw new Error(`Invalid ${label}`);
  return number;
}
function positiveNumber(value, label) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) throw new Error(`Invalid ${label}`);
  return value;
}
function instant(value) {
  if (typeof value !== 'string' || !UTC_SECOND.test(value)) throw new Error('Invalid provider timestamp');
  const time = Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== value.replace('Z', '.000Z')) {
    throw new Error('Invalid provider timestamp');
  }
  return time;
}
function validate(workflow, source) {
  if (!workflow || typeof workflow !== 'object' || workflow.path !== reviewedPreviewWorkflowPath ||
      workflow.ref !== 'refs/heads/main' || typeof workflow.sha !== 'string' || workflow.sha.length !== 40 || !SHA.test(workflow.sha)) {
    throw new Error('Invalid reviewed Preview workflow identity');
  }
  canonicalNumber(workflow.runId, 'workflow run ID');
  canonicalNumber(workflow.attempt, 'workflow attempt');
  if (!source || typeof source !== 'object' || typeof source.sha !== 'string' || source.sha.length !== 40 || !SHA.test(source.sha)) {
    throw new Error('Invalid reviewed Preview source');
  }
  positiveNumber(source.pull, 'pull request number');
  positiveNumber(source.reviewStatusId, 'review status ID');
  if (typeof source.ref !== 'string' || /[\x00-\x20\x7f]/.test(source.ref) || !/^refs\/heads\/[A-Za-z0-9_][A-Za-z0-9._/-]*$/.test(source.ref) ||
      source.ref === 'refs/heads/HEAD' || source.ref.endsWith('/') || source.ref.endsWith('.') ||
      source.ref.includes('..') || source.ref.includes('//') ||
      source.ref.slice('refs/heads/'.length).split('/').some((part) => !part || part.startsWith('.') || part.endsWith('.lock'))) {
    throw new Error('Invalid reviewed Preview source ref');
  }
}

export function reviewedPreviewArtifactName(workflow, source) {
  validate(workflow, source);
  return `reviewed-preview-${source.sha}-r${workflow.runId}-${workflow.attempt}`;
}

export async function resolveReviewedPreviewArtifact({ workflow, source, artifactId, token, fetchImpl = fetch }) {
  const name = reviewedPreviewArtifactName(workflow, source);
  const artifactNumber = canonicalNumber(artifactId, 'artifact ID');
  const runNumber = canonicalNumber(workflow.runId, 'workflow run ID');
  const attemptNumber = canonicalNumber(workflow.attempt, 'workflow attempt');
  const [latest, run, listing, artifact] = await Promise.all([
    githubGet(`actions/runs/${workflow.runId}`, token, fetchImpl),
    githubGet(`actions/runs/${workflow.runId}/attempts/${workflow.attempt}`, token, fetchImpl),
    githubGet(`actions/runs/${workflow.runId}/attempts/${workflow.attempt}/jobs?per_page=100`, token, fetchImpl),
    githubGet(`actions/artifacts/${artifactId}`, token, fetchImpl),
  ]);
  const validRun = (value) => value && value.id === runNumber && value.run_attempt === attemptNumber &&
    value.event === 'workflow_dispatch' && value.path === reviewedPreviewWorkflowPath &&
    value.head_branch === 'main' && value.head_sha === workflow.sha &&
    value.repository?.id === reviewedPreviewRepositoryId && value.head_repository?.id === reviewedPreviewRepositoryId &&
    value.repository?.full_name === repository && value.head_repository?.full_name === repository &&
    ((value.status === 'in_progress' && value.conclusion === null) ||
     (value.status === 'completed' && value.conclusion === 'success'));
  if (!validRun(latest) || !validRun(run)) {
    throw new Error('Workflow attempt does not match the protected-main dispatch');
  }
  if (!listing || !Array.isArray(listing.jobs) || !Number.isSafeInteger(listing.total_count) ||
      listing.total_count !== listing.jobs.length) throw new Error('Incomplete workflow jobs');
  const candidates = listing.jobs.filter((job) => job?.name === PRODUCER);
  if (candidates.length !== 1) throw new Error('Expected one producer job');
  const job = candidates[0];
  const producerJobId = positiveNumber(job.id, 'producer job ID');
  if (job.run_id !== runNumber || job.run_attempt !== attemptNumber || job.head_sha !== workflow.sha ||
      job.status !== 'completed' || job.conclusion !== 'success') throw new Error('Producer job did not succeed on this attempt');
  const started = instant(job.started_at);
  const finished = instant(job.completed_at);
  if (finished < started) throw new Error('Producer job times are inverted');
  const artifactUrl = `${repositoryApi}/actions/artifacts/${artifactId}`;
  if (!artifact || artifact.id !== artifactNumber || artifact.name !== name || artifact.expired !== false ||
      artifact.url !== artifactUrl || artifact.archive_download_url !== `${artifactUrl}/zip` ||
      typeof artifact.digest !== 'string' || artifact.digest.length !== 71 || !DIGEST.test(artifact.digest) ||
      !Number.isSafeInteger(artifact.size_in_bytes) || artifact.size_in_bytes <= 0 || artifact.size_in_bytes > MAX_ARTIFACT_BYTES ||
      artifact.workflow_run?.id !== runNumber || artifact.workflow_run.repository_id !== reviewedPreviewRepositoryId ||
      artifact.workflow_run.head_repository_id !== reviewedPreviewRepositoryId ||
      artifact.workflow_run.head_branch !== 'main' || artifact.workflow_run.head_sha !== workflow.sha) {
    throw new Error('Artifact coordinates do not match this workflow run');
  }
  const created = instant(artifact.created_at);
  if (created < started || created > finished) throw new Error('Artifact creation is outside the producer job');
  // A retry may have started while the attempt/job/artifact records were read.
  const finalRun = await githubGet(`actions/runs/${workflow.runId}`, token, fetchImpl);
  if (!validRun(finalRun)) throw new Error('Workflow attempt changed during artifact admission');
  return { id: artifactId, sha256: artifact.digest.slice('sha256:'.length),
    bytes: artifact.size_in_bytes, producerJobId };
}
