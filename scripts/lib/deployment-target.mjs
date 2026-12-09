export const repository = "Ryan-AI-Studios/ledgerful-web";
export const repositoryApi = `https://api.github.com/repos/${repository}`;
export const publicOrigin = "https://www.ledgerful.dev";

export class DeploymentError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

const immutableOriginPattern =
  /^https:\/\/ledgerful-[a-z0-9]{9}-ryan-bourgoin-s-projects\.vercel\.app\/?$/;
const fullSha = /^[0-9a-f]{40}$/;

export function immutableOrigin(value) {
  if (typeof value !== "string" || !immutableOriginPattern.test(value)) {
    throw new Error("Expected an immutable HTTPS URL for the Ledgerful Vercel project");
  }
  return new URL(value).origin;
}

function environment(value) {
  switch (typeof value === "string" && value.toLowerCase()) {
    case "preview":
      return "Preview";
    case "production":
      return "Production";
    default:
      throw new Error("Expected Vercel Preview or Production environment metadata");
  }
}

function vercelBot(creator) {
  return creator?.login === "vercel[bot]" && creator.id === 35613825 && creator.type === "Bot";
}

function id(value) {
  if ((typeof value === "number" && !Number.isSafeInteger(value)) ||
      !["string", "number"].includes(typeof value) || !/^[1-9][0-9]*$/.test(String(value))) {
    throw new Error("Expected a positive numeric deployment or deployment status ID");
  }
  return String(value);
}

export function deploymentRequest(eventName, event) {
  if (event.repository?.full_name !== repository || event.repository.fork !== false) {
    throw new Error("Deployment verification requires the Ledgerful Web repository");
  }

  if (eventName === "deployment_status") {
    if (event.deployment_status?.state !== "success") {
      throw new Error("Expected a successful deployment event");
    }
    return {
      deploymentId: id(event.deployment?.id),
      statusId: id(event.deployment_status?.id),
      target: "immutable",
      eventDeployment: event.deployment,
      eventStatus: event.deployment_status,
    };
  }

  if (eventName === "workflow_dispatch") {
    // The workflow gates this too; checking it here means a future workflow that
    // forgets the gate cannot resolve a non-main dispatch.
    if (event.ref !== "refs/heads/main") {
      throw new Error("Deployment verification dispatches only from refs/heads/main");
    }
    const target = event.inputs?.target;
    if (target !== "immutable" && target !== "public-alias") {
      throw new Error("Expected an immutable or public-alias target");
    }
    return {
      deploymentId: id(event.inputs.deployment_id),
      statusId: id(event.inputs.status_id),
      target,
    };
  }

  throw new Error("Unsupported deployment verification trigger");
}

export function verifyDeployment(request, deployment, status, deploymentStatuses = undefined) {
  if (request?.target !== "immutable" && request?.target !== "public-alias") {
    throw new Error("Expected an immutable or public-alias target");
  }
  const deploymentUrl = `${repositoryApi}/deployments/${request.deploymentId}`;
  if (
    id(deployment.id) !== request.deploymentId ||
    id(status.id) !== request.statusId ||
    deployment.url !== deploymentUrl ||
    deployment.statuses_url !== `${deploymentUrl}/statuses` ||
    status.url !== `${deploymentUrl}/statuses/${request.statusId}` ||
    status.deployment_url !== deploymentUrl ||
    deployment.repository_url !== repositoryApi ||
    status.repository_url !== repositoryApi
  ) {
    throw new Error("Deployment and status do not belong to the requested repository tuple");
  }
  if (!vercelBot(deployment.creator) || !vercelBot(status.creator) || deployment.task !== "deploy") {
    throw new Error("Deployment and status must come from the verified Vercel bot");
  }
  if (status.state !== "success" || !fullSha.test(deployment.sha ?? "")) {
    throw new Error("Expected a successful deployment of a full Git SHA");
  }
  // Vercel's observed Production tuple has production_environment=false.
  const targetEnvironment = environment(deployment.environment);
  if (
    environment(deployment.original_environment) !== targetEnvironment ||
    (status.environment !== undefined && environment(status.environment) !== targetEnvironment) ||
    (deployment.production_environment === true && targetEnvironment === "Preview")
  ) {
    throw new Error("Deployment environment metadata conflicts");
  }
  const origin = immutableOrigin(status.environment_url);
  if (status.target_url && immutableOrigin(status.target_url) !== origin) {
    throw new Error("Deployment status URLs conflict");
  }

  const { eventDeployment, eventStatus } = request;
  if (
    (eventDeployment?.sha !== undefined && eventDeployment.sha !== deployment.sha) ||
    (eventDeployment?.environment !== undefined &&
      environment(eventDeployment.environment) !== targetEnvironment) ||
    (eventDeployment?.original_environment !== undefined &&
      environment(eventDeployment.original_environment) !== targetEnvironment) ||
    (eventDeployment?.production_environment !== undefined &&
      eventDeployment.production_environment !== deployment.production_environment) ||
    (eventDeployment?.url !== undefined && eventDeployment.url !== deploymentUrl) ||
    (eventDeployment?.repository_url !== undefined && eventDeployment.repository_url !== repositoryApi) ||
    (eventDeployment?.creator !== undefined && !vercelBot(eventDeployment.creator)) ||
    (eventStatus?.creator !== undefined && !vercelBot(eventStatus.creator)) ||
    (eventStatus?.repository_url !== undefined && eventStatus.repository_url !== repositoryApi) ||
    (eventStatus?.environment !== undefined &&
      environment(eventStatus.environment) !== targetEnvironment) ||
    (eventStatus?.environment_url !== undefined &&
      immutableOrigin(eventStatus.environment_url) !== origin) ||
    (eventStatus?.target_url && immutableOrigin(eventStatus.target_url) !== origin) ||
    (eventStatus?.deployment_url !== undefined && eventStatus.deployment_url !== deploymentUrl)
  ) {
    throw new Error("Deployment event conflicts with GitHub API metadata");
  }

  const expectIndexing = targetEnvironment === "Production";
  if (request.target === "public-alias" && !expectIndexing) {
    throw new Error("The public alias can only verify Production deployments");
  }

  // A deployment can gain a newer status after the one this run accepted; the
  // accepted status must still be the newest success for the tuple. GitHub
  // returns statuses newest-first, and timestamps are the tie-breaker so a
  // caller-provided list order cannot weaken the check.
  if (deploymentStatuses !== undefined) {
    if (!Array.isArray(deploymentStatuses) || deploymentStatuses.length === 0) {
      throw new Error("Deployment status history is unavailable");
    }
    const acceptedAt = Date.parse(status.created_at ?? "");
    if (Number.isNaN(acceptedAt)) {
      throw new Error("Accepted deployment status has no parseable created_at");
    }
    const newer = deploymentStatuses.find((candidate) => {
      const at = Date.parse(candidate?.created_at ?? "");
      return Number.isFinite(at) && at > acceptedAt;
    });
    if (newer) {
      throw new DeploymentError(
        "A newer deployment status superseded the requested status", "superseded");
    }
    if (!deploymentStatuses.some((candidate) => id(candidate?.id) === request.statusId)) {
      throw new Error("The requested deployment status is not in the deployment's status history");
    }
  }

  return {
    deployment_id: request.deploymentId,
    status_id: request.statusId,
    sha: deployment.sha,
    environment: targetEnvironment,
    immutable_origin: origin,
    base_url: request.target === "public-alias" ? publicOrigin : origin,
    target: request.target,
    expect_indexing: String(expectIndexing),
  };
}

export async function githubGet(path, token, fetchImpl = fetch) {
  // Defense in depth for direct callers: the CLI always validates first, but an
  // authenticated GET to an unintended path (or with an undefined token) must be
  // impossible from this helper.
  if (typeof token !== "string" || token.length === 0) {
    throw new Error("A GitHub read token is required");
  }
  if (typeof path !== "string" || path.length === 0 || path.includes("..") || path.startsWith("/")) {
    throw new Error("Invalid GitHub API path");
  }
  const response = await fetchImpl(`${repositoryApi}/${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
    },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`GitHub API request failed with HTTP ${response.status}`);
  return response.json();
}

export async function resolvePrebuiltDeployment({
  vercelDeploymentId, origin, sha, environment: requestedEnvironment, target,
  token, teamId, projectId, fetchImpl = fetch,
}) {
  if (!/^dpl_[A-Za-z0-9]+$/.test(vercelDeploymentId ?? "")) {
    throw new Error("Expected a Vercel deployment id (dpl_...)");
  }
  if (!fullSha.test(sha ?? "")) {
    throw new Error("Expected the deployed full Git SHA");
  }
  if (target !== "immutable" && target !== "public-alias") {
    throw new Error("Expected an immutable or public-alias target");
  }
  const expectedEnvironment = environment(requestedEnvironment);
  if (target === "public-alias" && expectedEnvironment !== "Production") {
    throw new Error("The public alias can only verify Production deployments");
  }
  const url = immutableOrigin(origin);
  const host = new URL(url).host;
  if (typeof token !== "string" || token.length === 0) {
    throw new Error("A Vercel read token is required to verify the deployment");
  }
  if (typeof projectId !== "string" || projectId.length === 0) {
    throw new Error("The Vercel project id is required to verify the deployment");
  }
  const request = new URL(`https://api.vercel.com/v13/deployments/${host}`);
  if (teamId) request.searchParams.set("teamId", teamId);
  const response = await fetchImpl(request, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(`Vercel deployment lookup failed with HTTP ${response.status}`);
  }
  const deployment = await response.json();
  if (deployment.id !== vercelDeploymentId) {
    throw new DeploymentError(
      `Vercel deployment ${deployment.id} != ${vercelDeploymentId}`, "deployment-id-mismatch");
  }
  if (deployment.url !== host) {
    throw new DeploymentError(
      `Vercel deployment url ${deployment.url} != ${host}`, "deployment-id-mismatch");
  }
  if (deployment.projectId !== projectId) {
    throw new DeploymentError(
      `Vercel deployment project ${deployment.projectId} != ${projectId}`, "deployment-id-mismatch");
  }
  if (deployment.readyState !== "READY") {
    throw new Error(`Vercel deployment ${deployment.id} is ${deployment.readyState}, not READY`);
  }
  const productionDeployment = deployment.target === "production";
  if ((expectedEnvironment === "Production") !== productionDeployment) {
    throw new DeploymentError(
      `Vercel deployment target ${deployment.target ?? "preview"} conflicts with ${expectedEnvironment}`,
      "deployment-target-mismatch");
  }
  if (String(deployment.meta?.githubCommitSha ?? "").toLowerCase() !== sha) {
    throw new DeploymentError(
      `Vercel deployment commit ${deployment.meta?.githubCommitSha} != ${sha}`, "source-sha-mismatch");
  }
  return {
    deployment_id: vercelDeploymentId,
    vercel_deployment_id: vercelDeploymentId,
    status_id: "",
    sha,
    environment: expectedEnvironment,
    immutable_origin: url,
    base_url: target === "public-alias" ? publicOrigin : url,
    target,
    expect_indexing: String(expectedEnvironment === "Production"),
  };
}

export async function resolveDeployment(request, token, fetchImpl = fetch) {
  // Re-validate the IDs here rather than trusting a caller: `id()` is what keeps
  // a `/` or traversal out of the authenticated request path.
  const deploymentId = id(request?.deploymentId);
  const statusId = id(request?.statusId);
  const path = `deployments/${deploymentId}`;
  const [deployment, status, statuses] = await Promise.all([
    githubGet(path, token, fetchImpl),
    githubGet(`${path}/statuses/${statusId}`, token, fetchImpl),
    githubGet(`${path}/statuses?per_page=100`, token, fetchImpl),
  ]);
  return verifyDeployment({ ...request, deploymentId, statusId }, deployment, status, statuses);
}

export function isReviewedPreview(sha, pulls, statuses) {
  if (!fullSha.test(sha ?? "") || !Array.isArray(pulls) || !Array.isArray(statuses)) return false;
  const sameRepositoryPr = pulls.some((pr) =>
    pr.state === "open" &&
    pr.head.sha === sha &&
    pr.head.repo?.full_name === repository &&
    pr.head.repo.fork === false &&
    pr.base.repo?.full_name === repository &&
    pr.base.ref === "main"
  );
  // GitHub returns these in reverse chronological order. A subsequent pending,
  // failed, or unauthorized assertion supersedes an older success.
  const review = statuses.find((status) => status.context === "ai-reviewed");
  return sameRepositoryPr &&
    review?.url === `${repositoryApi}/statuses/${sha}` &&
    review.state === "success" &&
    review.creator?.id === 156494218 &&
    review.creator.login === "Ryan-AI-Studios" &&
    review.creator.type === "User";
}

export async function githubCompare(base, head, token, fetchImpl = fetch) {
  if (!fullSha.test(base ?? "") || !fullSha.test(head ?? "")) {
    throw new Error("Compare requires two full Git SHAs");
  }
  if (typeof token !== "string" || token.length === 0) {
    throw new Error("A GitHub read token is required");
  }
  const response = await fetchImpl(`${repositoryApi}/compare/${base}...${head}`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
    },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`GitHub compare failed with HTTP ${response.status}`);
  return response.json();
}
// A deployment built from protected main is at least as trustworthy as one
// whose SHA sits on a reviewed (possibly unmerged) PR head: the commit is on
// main itself. The resolver has no checkout, so ancestry is asked of GitHub.
export async function isMainAncestor(sha, token, fetchImpl = fetch) {
  if (!fullSha.test(sha ?? "") || typeof token !== "string" || token.length === 0) {
    throw new Error("Main ancestry requires a full SHA and a GitHub read token");
  }
  // Qualify the branch so a same-named tag can never satisfy the check.
  const response = await fetchImpl(
    `${repositoryApi}/compare/${sha}...refs/heads/main`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
    },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 404) return false;
  if (!response.ok) throw new Error(`GitHub compare failed with HTTP ${response.status}`);
  const compare = await response.json();
  return compare.status === "ahead" || compare.status === "identical";
}

export async function requireReviewedPrebuilt(sha, token, fetchImpl = fetch) {
  if (!fullSha.test(sha ?? "") || !token) {
    throw new Error("Prebuilt Preview review requires a full SHA and a GitHub read token");
  }
  // A deployment made before its PR merged still belongs to that PR. After the
  // merge the PR is closed, so a merged same-repository PR is accepted too; an
  // abandoned (closed, unmerged) PR is not.
  const pulls = await githubGet("pulls?state=all&base=main&per_page=100", token, fetchImpl);
  for (const pr of pulls) {
    if (pr.head?.repo?.full_name !== repository || pr.head.repo.fork !== false ||
        pr.base?.repo?.full_name !== repository || pr.base?.ref !== "main" ||
        !fullSha.test(pr.head?.sha ?? "")) {
      continue;
    }
    if (pr.state !== "open" && !pr.merged_at) continue;
    const head = pr.head.sha;
    const statuses = await githubGet(`commits/${head}/statuses?per_page=100`, token, fetchImpl);
    const review = statuses.find((status) => status.context === "ai-reviewed");
    const reviewed = review?.url === `${repositoryApi}/statuses/${head}` &&
      review.state === "success" && review.creator?.id === 156494218 &&
      review.creator.login === "Ryan-AI-Studios" && review.creator.type === "User";
    if (!reviewed) continue;
    // A merged PR is never re-gated, so its branch can later be repointed at a
    // commit the owner reviewed but never merged. The green must predate the
    // merge for a closed PR.
    if (pr.state !== "open") {
      const reviewedAt = Date.parse(review?.created_at ?? "");
      const mergedAt = Date.parse(pr.merged_at);
      if (!Number.isFinite(reviewedAt) || !Number.isFinite(mergedAt) || reviewedAt > mergedAt) {
        continue;
      }
    }
    if (head === sha) return;
    // The deployment may predate later reviewed commits on the same PR; the
    // reviewed head must contain the deployed SHA.
    const compare = await githubCompare(sha, head, token, fetchImpl);
    if (compare.status === "ahead" || compare.status === "identical") return;
  }
  // A Preview built from protected main is covered by main ancestry instead.
  if (await isMainAncestor(sha, token, fetchImpl)) return;
  throw new Error(
    "Prebuilt Preview smoke requires a reviewed same-repository PR head containing the deployed SHA, or a commit on protected main",
  );
}
export async function requireReviewedPreview(sha, token, fetchImpl = fetch) {
  if (!fullSha.test(sha ?? "") || !token) throw new Error("Preview review requires a full SHA and a GitHub read token");
  const prefix = `commits/${sha}`;
  const [pulls, statuses] = await Promise.all([
    githubGet(`${prefix}/pulls?per_page=100`, token, fetchImpl),
    githubGet(`${prefix}/statuses?per_page=100`, token, fetchImpl),
  ]);
  if (!isReviewedPreview(sha, pulls, statuses)) {
    throw new Error("Protected Preview smoke requires review by the authorized GitHub issuer on the exact same-repository PR head");
  }
}
