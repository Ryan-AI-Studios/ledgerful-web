import assert from "node:assert/strict";
import test from "node:test";
import { qualify, runQualification } from "./qualify-vercel-oidc-metadata.mjs";

const repository = "Ryan-AI-Studios/ledgerful-web";
const workflowRef = repository + "/.github/workflows/vercel-oidc-metadata-qualification.yml@refs/heads/main";
const sha = "a".repeat(40);
const env = {
  GITHUB_ACTIONS: "true", RUNNER_OS: "Linux", RUNNER_ENVIRONMENT: "github-hosted",
  GITHUB_REPOSITORY: repository, GITHUB_REPOSITORY_ID: "1280786427", GITHUB_REF: "refs/heads/main",
  GITHUB_WORKFLOW_REF: workflowRef, GITHUB_EVENT_NAME: "workflow_dispatch", PROTECTED_REF: "true",
  GITHUB_SHA: sha, GITHUB_RUN_ID: "111", GITHUB_RUN_ATTEMPT: "1",
  ACTIONS_ID_TOKEN_REQUEST_URL: "https://pipelines.actions.githubusercontent.com/token",
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: "fake-github-request-token",
};
const claims = {
  iss: "https://token.actions.githubusercontent.com",
  aud: "https://vercel.com/ryan-bourgoin-s-projects/ledgerful-web/metadata-qualification",
  sub: "repo:" + repository + ":ref:refs/heads/main",
  repository, repository_id: "1280786427", repository_owner: "Ryan-AI-Studios",
  repository_owner_id: "156494218", ref: "refs/heads/main", ref_type: "branch",
  event_name: "workflow_dispatch", workflow_ref: workflowRef, workflow_sha: sha, sha,
  run_id: "111", run_attempt: "1", runner_environment: "github-hosted",
};

function fixture({ subject = claims, siblingStatus = 403, aliasDeploymentId } = {}) {
  const calls = [];
  const hostname = "ledgerful-6mmzfojlr-ryan-bourgoin-s-projects.vercel.app";
  const projectId = "prj_hPZMXiFe9adD6YMuDQRNMIK9KLut";
  const id = "dpl_6RnXzUvxdxxmQ5zueUT9AHaN4mjw";
  const assignedId = aliasDeploymentId ?? id;
  const jwt = "header." + Buffer.from(JSON.stringify(subject)).toString("base64url") + ".signature";
  const fetchImpl = async (url, options) => {
    const parsed = new URL(url);
    calls.push([parsed, options]);
    if (parsed.hostname === "pipelines.actions.githubusercontent.com") return Response.json({ value: jwt });
    if (parsed.pathname === "/login/oauth/token") {
      assert.equal(options.method, "POST");
      assert.equal(options.body.get("policy_id"), "pol_58277507-e6c8-45d8-8328-6395da655f23");
      assert.equal(options.body.get("subject_token"), jwt);
      return Response.json({ access_token: "fake-vercel-token", token_type: "Bearer", expires_in: 600 });
    }
    assert.equal(options.headers.Authorization, "Bearer fake-vercel-token");
    if (parsed.pathname === "/v4/aliases/www.ledgerful.dev") return Response.json({
      alias: "www.ledgerful.dev", projectId, deploymentId: assignedId,
      deployment: { id: assignedId, url: hostname }, uid: "alias_test", createdAt: 1,
    });
    if (parsed.pathname === "/v13/deployments/" + hostname) return Response.json({
      id, url: hostname, projectId, readyState: "READY", target: "production", meta: { githubCommitSha: "f465443eb05c50ac73dd6d2decc28837ac62e55a" },
    });
    return new Response(null, { status: siblingStatus });
  };
  return { calls, fetchImpl };
}

test("one exchange, exact metadata endpoints, and denied known sibling", async () => {
  const { calls, fetchImpl } = fixture();
  assert.deepEqual(await qualify(env, fetchImpl), {
    websiteDeployment: "READY", websiteAlias: "match", siblingDeployment: 403, siblingAlias: 403,
  });
  assert.equal(calls[0][0].searchParams.get("audience"), claims.aud);
  assert.deepEqual(calls.slice(1).map(([url]) => url.href), [
    "https://api.vercel.com/login/oauth/token",
    "https://api.vercel.com/v4/aliases/www.ledgerful.dev?projectId=prj_hPZMXiFe9adD6YMuDQRNMIK9KLut&slug=ryan-bourgoin-s-projects",
    "https://api.vercel.com/v13/deployments/ledgerful-6mmzfojlr-ryan-bourgoin-s-projects.vercel.app?teamId=team_o9nNTbdLvS8IZevdRRvRWbOu",
    "https://api.vercel.com/v13/deployments/ledgerful-frontend-l1br4q0ah-ryan-bourgoin-s-projects.vercel.app?teamId=team_o9nNTbdLvS8IZevdRRvRWbOu",
    "https://api.vercel.com/v4/aliases/ledgerful-frontend.vercel.app?projectId=prj_vOaA14PKvnWfkYYLsdRsVtSko7Q6&slug=ryan-bourgoin-s-projects",
  ]);
  assert.ok(calls.every(([, options]) => options.redirect === "error"));
});

test("a stale website alias refuses the trial before dashboard reads", async () => {
  const { calls, fetchImpl } = fixture({ aliasDeploymentId: "dpl_3henCwkbFynLRoWzqbJN8om1jnZM" });
  await assert.rejects(qualify(env, fetchImpl), /Website deployment and alias assignment differ/);
  assert.equal(calls.length, 4);
});

test("invalid host context or workflow claim blocks exchange", async () => {
  const { calls, fetchImpl } = fixture({ subject: { ...claims, workflow_ref: "another-workflow" } });
  await assert.rejects(qualify({ ...env, PROTECTED_REF: "false" }, fetchImpl), /GitHub context/);
  assert.equal(calls.length, 0);
  await assert.rejects(qualify(env, fetchImpl), /OIDC claim differs: workflow_ref/);
  assert.equal(calls.length, 1);
});

test("accessible sibling and upstream failure both fail qualification", async () => {
  for (const siblingStatus of [200, 401, 500]) {
    await assert.rejects(qualify(env, fixture({ siblingStatus }).fetchImpl), /denial was not established/);
  }
});

test("sanitized stages show which fixed endpoint was attempted", async () => {
  const stages = [];
  await qualify(env, fixture().fetchImpl, (...args) => stages.push(args));
  assert.deepEqual(stages, [
    ["github-context"], ["github-oidc-assertion"], ["github-oidc-claims"],
    ["vercel-token-exchange"], ["website-alias"], ["website-deployment"],
    ["dashboard-deployment"], ["dashboard-alias"],
  ]);
  const failure = [];
  await assert.rejects(qualify(env, fixture({ subject: { ...claims, aud: "wrong" } }).fetchImpl,
    (...args) => failure.push(args)), /OIDC claim differs: aud/);
  assert.deepEqual(failure, [["github-context"], ["github-oidc-assertion"], ["github-oidc-claims"]]);
});

test("failure output contains only the stage and an optional valid status", async () => {
  const { fetchImpl } = fixture();
  const serialized = (result) => JSON.parse(JSON.stringify(result));
  for (const status of [403, 900]) {
    const result = await runQualification(env, async (url, options) => {
      if (new URL(url).pathname === "/login/oauth/token") {
        return {
          ok: false, status,
          headers: { Authorization: "fake-provider-header" },
          async json() { throw new Error("fake-provider-response-body"); },
        };
      }
      return fetchImpl(url, options);
    });
    const output = { outcome: "failed", stage: "vercel-token-exchange" };
    if (status === 403) output.httpStatus = status;
    assert.deepEqual(serialized(result), { ok: false, output });
  }

  const rejected = await runQualification(env, async (url, options) => {
    if (new URL(url).pathname === "/login/oauth/token") {
      throw new Error("fake-provider-secret");
    }
    return fetchImpl(url, options);
  });
  assert.deepEqual(serialized(rejected), {
    ok: false, output: { outcome: "failed", stage: "vercel-token-exchange" },
  });
});
