import { githubGet, isReviewedPreview, repository, repositoryApi } from './deployment-target.mjs';

export const reviewedPreviewWorkflowPath = '.github/workflows/vercel-preview-reviewed.yml';
export const reviewedPreviewRepositoryId = 1280786427;

const shaPattern = /^[0-9a-f]{40}$/;
const positiveDecimal = /^[1-9][0-9]*$/;

function decimal(value, label) {
  if (typeof value !== 'string' || !positiveDecimal.test(value)) {
    throw new Error(`Invalid ${label}`);
  }
  return value;
}

function safeId(value, label) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`Invalid ${label}`);
  }
  return value;
}

// Intentionally narrower than all valid Git refs: every returned character is
// safe as metadata even if a future caller accidentally formats it in a shell.
function branchRef(value) {
  if (typeof value !== 'string' || value === 'HEAD' || !/^[A-Za-z0-9_][A-Za-z0-9._/-]*$/.test(value) ||
      value.endsWith('/') || value.endsWith('.') || value.includes('..') || value.includes('//') ||
      value.split('/').some((part) => !part || part.startsWith('.') || part.endsWith('.lock'))) {
    throw new Error('Invalid pull request head ref');
  }
  return `refs/heads/${value}`;
}

export function requireReviewedPreviewWorkflow(env) {
  const ref = 'refs/heads/main';
  if (!env || typeof env !== 'object' ||
      env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || env.GITHUB_REPOSITORY !== repository ||
      env.GITHUB_REPOSITORY_ID !== String(reviewedPreviewRepositoryId) ||
      env.GITHUB_REF !== ref || env.GITHUB_REF_PROTECTED !== 'true' ||
      env.GITHUB_WORKFLOW_REF !== `${repository}/${reviewedPreviewWorkflowPath}@${ref}` ||
      typeof env.GITHUB_SHA !== 'string' || !shaPattern.test(env.GITHUB_SHA) ||
      env.GITHUB_WORKFLOW_SHA !== env.GITHUB_SHA) {
    throw new Error('Reviewed Preview requires the exact protected-main workflow dispatch');
  }
  return {
    path: reviewedPreviewWorkflowPath,
    ref,
    sha: env.GITHUB_SHA,
    runId: decimal(env.GITHUB_RUN_ID, 'workflow run ID'),
    attempt: decimal(env.GITHUB_RUN_ATTEMPT, 'workflow attempt'),
  };
}

export async function resolveReviewedPreviewSource({ pull, sha, token, fetchImpl = fetch }) {
  decimal(pull, 'pull request number');
  const number = Number(pull);
  if (!Number.isSafeInteger(number) || number <= 0 || String(number) !== pull ||
      typeof sha !== 'string' || !shaPattern.test(sha)) {
    throw new Error('Expected a safe pull request number and full lowercase SHA');
  }
  const [pr, statuses] = await Promise.all([
    githubGet(`pulls/${pull}`, token, fetchImpl),
    githubGet(`commits/${sha}/statuses?per_page=100`, token, fetchImpl),
  ]);
  if (!pr || typeof pr !== 'object' || Array.isArray(pr) ||
      pr.number !== number || pr.url !== `${repositoryApi}/pulls/${pull}` || pr.state !== 'open' ||
      pr.head?.sha !== sha || pr.head?.repo?.id !== reviewedPreviewRepositoryId ||
      pr.head.repo.full_name !== repository || pr.head.repo.fork !== false ||
      pr.base?.ref !== 'main' || pr.base?.repo?.id !== reviewedPreviewRepositoryId ||
      pr.base.repo.full_name !== repository || pr.base.repo.fork !== false || !Array.isArray(statuses)) {
    throw new Error('Pull request does not match the requested open same-repository head');
  }
  const ref = branchRef(pr.head.ref);
  if (!isReviewedPreview(sha, [pr], statuses)) {
    throw new Error('Exact pull request head lacks the latest authorized ai-reviewed success');
  }
  const review = statuses.find((status) => status?.context === 'ai-reviewed');
  const reviewStatusId = safeId(review.id, 'review status ID');
  return { pull: number, sha, ref, reviewStatusId };
}
