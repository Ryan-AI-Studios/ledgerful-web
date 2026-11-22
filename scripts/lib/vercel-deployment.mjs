import { immutableOrigin, publicOrigin } from "./deployment-target.mjs";

const apiOrigin = "https://api.vercel.com";
const project = "prj_hPZMXiFe9adD6YMuDQRNMIK9KLut";
const team = "ryan-bourgoin-s-projects";
const aliasHost = new URL(publicOrigin).hostname;
const deploymentIdPattern = /^dpl_[a-zA-Z0-9]+$/;

async function providerGet(url, token, fetchImpl) {
  if (!token) throw new Error("An authorized Vercel metadata token is required");
  const response = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Vercel metadata request failed with HTTP ${response.status}`);
  try {
    return await response.json();
  } catch {
    throw new Error("Vercel returned invalid metadata");
  }
}

export async function readAliasAssignment(expectedOrigin, token, fetchImpl = fetch) {
  const origin = immutableOrigin(expectedOrigin);
  const url = `${apiOrigin}/v4/aliases/${aliasHost}?projectId=${project}&slug=${team}`;
  const result = await providerGet(url, token, fetchImpl);
  if (result.alias !== aliasHost || result.projectId !== project ||
      result.deletedAt != null || result.redirect != null ||
      !deploymentIdPattern.test(result.deploymentId ?? "") ||
      result.deployment?.id !== result.deploymentId ||
      result.deployment?.url !== new URL(origin).hostname ||
      typeof result.uid !== "string" || !result.uid ||
      !Number.isSafeInteger(result.updatedAt ?? result.createdAt) ||
      (result.updatedAt ?? result.createdAt) <= 0) {
    throw new Error("The authenticated Vercel alias does not identify the expected immutable deployment and assignment");
  }
  return {
    alias: aliasHost, projectId: project, deploymentId: result.deploymentId, immutableOrigin: origin,
    aliasId: result.uid, assignmentTimestamp: result.updatedAt ?? result.createdAt,
    observedAt: new Date().toISOString(),
  };
}

export function requireSameAssignment(before, after) {
  if (before.aliasId !== after.aliasId ||
      before.deploymentId !== after.deploymentId ||
      before.assignmentTimestamp !== after.assignmentTimestamp) {
    throw new Error("The Vercel alias assignment changed during the anonymous smoke");
  }
}

export async function readPreviewDeployment(expectedOrigin, sha, token, fetchImpl = fetch) {
  const origin = immutableOrigin(expectedOrigin);
  const hostname = new URL(origin).hostname;
  const result = await providerGet(`${apiOrigin}/v13/deployments/${hostname}?slug=${team}`, token, fetchImpl);
  const reportedShas = [result.gitSource?.sha, result.meta?.githubCommitSha].filter((value) => value !== undefined);
  if (result.projectId !== project || result.url !== hostname || !Object.hasOwn(result, "target") ||
      (result.target != null && result.target !== "preview") ||
      result.readyState !== "READY" || !deploymentIdPattern.test(result.id ?? "") ||
      !reportedShas.length || reportedShas.some((value) => value !== sha)) {
    throw new Error("Vercel metadata does not identify the expected ready Preview deployment and SHA");
  }
  return { deploymentId: result.id, projectId: project, immutableOrigin: origin, sha };
}
