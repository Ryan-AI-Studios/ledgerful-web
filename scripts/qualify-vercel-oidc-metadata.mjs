import { pathToFileURL } from "node:url";
import { immutableOrigin, resolvePrebuiltDeployment } from "./lib/deployment-target.mjs";
import { readAliasAssignment } from "./lib/vercel-deployment.mjs";

const repository = "Ryan-AI-Studios/ledgerful-web";
const repositoryId = "1280786427";
const ownerId = "156494218";
const ref = "refs/heads/main";
const workflowRef = repository + "/.github/workflows/vercel-oidc-metadata-qualification.yml@" + ref;
const issuer = "https://token.actions.githubusercontent.com";
const audience = "https://vercel.com/ryan-bourgoin-s-projects/ledgerful-web/metadata-qualification";
const api = "https://api.vercel.com";
const teamSlug = "ryan-bourgoin-s-projects";
const websiteProject = "prj_hPZMXiFe9adD6YMuDQRNMIK9KLut";
const websiteHost = "ledgerful-6mmzfojlr-ryan-bourgoin-s-projects.vercel.app";
const deploymentId = "dpl_6RnXzUvxdxxmQ5zueUT9AHaN4mjw";
const policy = "pol_58277507-e6c8-45d8-8328-6395da655f23";
const deployedSha = "f465443eb05c50ac73dd6d2decc28837ac62e55a";
const teamId = "team_o9nNTbdLvS8IZevdRRvRWbOu";
const siblingProject = "prj_vOaA14PKvnWfkYYLsdRsVtSko7Q6";
const siblingHost = "ledgerful-frontend-l1br4q0ah-ryan-bourgoin-s-projects.vercel.app";
const siblingAlias = "ledgerful-frontend.vercel.app";
const sha = /^[a-f0-9]{40}$/;

function ensure(condition, message) {
  if (!condition) throw new Error(message);
}

function validated(value, pattern, label) {
  ensure(typeof value === "string" && pattern.test(value), "Missing or invalid " + label);
  return value;
}

async function requestJson(fetchImpl, url, options, stage) {
  const response = await fetchImpl(url, {
    ...options, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000),
  });
  ensure(response.ok, stage + " rejected");
  return response.json();
}

export async function qualify(env, fetchImpl, stage = () => {}) {
  stage("github-context");
  for (const [key, expected] of Object.entries({
    GITHUB_ACTIONS: "true", RUNNER_OS: "Linux", RUNNER_ENVIRONMENT: "github-hosted",
    GITHUB_REPOSITORY: repository, GITHUB_REPOSITORY_ID: repositoryId,
    GITHUB_REF: ref, GITHUB_WORKFLOW_REF: workflowRef, GITHUB_EVENT_NAME: "workflow_dispatch",
    PROTECTED_REF: "true",
  })) ensure(env[key] === expected, "Invalid GitHub context: " + key);
  const gitSha = validated(env.GITHUB_SHA, sha, "workflow commit");
  const origin = immutableOrigin("https://" + websiteHost);
  const gh = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);
  ensure(gh.protocol === "https:" && gh.hostname.endsWith(".actions.githubusercontent.com")
    && !gh.username && !gh.password && !gh.port && !gh.hash, "Invalid GitHub OIDC endpoint");
  gh.searchParams.set("audience", audience);
  const requestToken = validated(env.ACTIONS_ID_TOKEN_REQUEST_TOKEN, /^\S+$/, "OIDC request authority");
  stage("github-oidc-assertion");
  const issued = await requestJson(fetchImpl, gh, {
    headers: { Authorization: "Bearer " + requestToken },
  }, "GitHub OIDC request");
  stage("github-oidc-claims");
  const jwt = validated(issued.value, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/, "GitHub OIDC response");
  // Inspect the directly obtained claims before exchange. Vercel verifies the signature.
  const claims = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url"));
  for (const [key, expected] of Object.entries({
    iss: issuer, aud: audience, sub: "repo:" + repository + ":ref:" + ref,
    repository, repository_id: repositoryId, repository_owner: "Ryan-AI-Studios",
    repository_owner_id: ownerId, ref, ref_type: "branch", event_name: "workflow_dispatch",
    workflow_ref: workflowRef, workflow_sha: gitSha, sha: gitSha,
    run_id: validated(env.GITHUB_RUN_ID, /^\d+$/, "run ID"),
    run_attempt: validated(env.GITHUB_RUN_ATTEMPT, /^\d+$/, "run attempt"),
    runner_environment: "github-hosted",
  })) ensure(claims[key] === expected, "OIDC claim differs: " + key);
  ensure(!Object.hasOwn(claims, "environment"), "Unexpected GitHub environment");

  stage("vercel-token-exchange");
  const subject = await requestJson(fetchImpl, api + "/login/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
      client_id: "cl_HYyOPBNtFMfHhaUn9L4QPfTZz6TP47bp",
      subject_token_type: "urn:ietf:params:oauth:token-type:id_token",
      requested_token_type: "urn:ietf:params:oauth:token-type:access_token",
      team_id_or_slug: teamId,
      policy_id: policy,
      subject_token: jwt,
    }),
  }, "Vercel CLI token exchange");
  const token = validated(subject.access_token, /^\S+$/, "Vercel CLI access token");
  ensure(subject.token_type == null || /^Bearer$/i.test(subject.token_type), "Unexpected Vercel token type");
  ensure(subject.expires_in == null || (Number.isSafeInteger(subject.expires_in) && subject.expires_in > 0),
    "Unexpected Vercel token lifetime");

  stage("website-alias");
  const assignment = await readAliasAssignment(origin, token, fetchImpl);
  stage("website-deployment");
  await resolvePrebuiltDeployment({
    vercelDeploymentId: deploymentId, origin, sha: deployedSha, environment: "Production",
    target: "public-alias", token, teamId, projectId: websiteProject, fetchImpl,
  });
  ensure(assignment.deploymentId === deploymentId && assignment.projectId === websiteProject,
    "Website deployment and alias assignment differ");

  const rejected = [];
  for (const [kind, url] of [
    ["dashboard-deployment", api + "/v13/deployments/" + siblingHost + "?teamId=" + teamId],
    ["dashboard-alias", api + "/v4/aliases/" + siblingAlias + "?projectId=" + siblingProject + "&slug=" + teamSlug],
  ]) {
    stage(kind);
    const response = await fetchImpl(url, {
      headers: { Authorization: "Bearer " + token }, cache: "no-store", redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    ensure([403, 404].includes(response.status), "Sibling permission denial was not established");
    await response.body?.cancel();
    rejected.push(response.status);
  }
  return { websiteDeployment: "READY", websiteAlias: "match", siblingDeployment: rejected[0], siblingAlias: rejected[1] };
}

export async function runQualification(env, fetchImpl) {
  let stage = "startup";
  let httpStatus;
  try {
    const result = await qualify(env, async (...args) => {
      httpStatus = undefined;
      const response = await fetchImpl(...args);
      httpStatus = response.status;
      return response;
    }, (name) => {
      stage = name;
      httpStatus = undefined;
    });
    return { ok: true, output: result };
  } catch {
    // The stage names are fixed and fetch supplies only a numeric HTTP status.
    // Never log the exception, request, response body or provider headers.
    const status = Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599
      ? httpStatus : undefined;
    return { ok: false, output: { outcome: "failed", stage, httpStatus: status } };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await runQualification(process.env, fetch);
  if (result.ok) {
    console.log(JSON.stringify(result.output));
  } else {
    console.error(JSON.stringify(result.output));
    process.exitCode = 1;
  }
}
