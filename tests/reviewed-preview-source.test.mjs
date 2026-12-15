import test from 'node:test';
import assert from 'node:assert/strict';
import { repository, repositoryApi } from '../scripts/lib/deployment-target.mjs';
import { reviewedPreviewRepositoryId as repoId, reviewedPreviewWorkflowPath as workflow,
  requireReviewedPreviewWorkflow, resolveReviewedPreviewSource } from '../scripts/lib/reviewed-preview-source.mjs';

const sha = 'a'.repeat(40);
const sha2 = 'b'.repeat(40);
const env = () => ({ GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REPOSITORY: repository,
  GITHUB_REPOSITORY_ID: String(repoId), GITHUB_REF: 'refs/heads/main', GITHUB_REF_PROTECTED: 'true',
  GITHUB_WORKFLOW_REF: `${repository}/${workflow}@refs/heads/main`, GITHUB_SHA: sha,
  GITHUB_WORKFLOW_SHA: sha, GITHUB_RUN_ID: '12345', GITHUB_RUN_ATTEMPT: '1' });
const repo = () => ({ id: repoId, full_name: repository, fork: false });
const pr = () => ({ number: 139, url: `${repositoryApi}/pulls/139`, state: 'open',
  head: { sha, ref: 'track/0612', repo: repo() }, base: { ref: 'main', repo: repo() } });
const status = () => ({ id: 1234567, context: 'ai-reviewed', state: 'success',
  url: `${repositoryApi}/statuses/${sha}`, creator: { id: 156494218, login: 'Ryan-AI-Studios', type: 'User' } });
function fixture(p = pr(), statuses = [status()]) {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, opts });
    if (url === `${repositoryApi}/pulls/139`) return Response.json(p);
    if (url === `${repositoryApi}/commits/${sha}/statuses?per_page=100`) return Response.json(statuses);
    throw new Error('Unexpected URL');
  };
  return { calls, fetchImpl };
}

const resolve = (p, statuses) => resolveReviewedPreviewSource({ pull: '139', sha, token: 'secret-test-token', ...fixture(p, statuses) });

test('exact protected-main workflow returns only bounded identity', () => {
  assert.deepEqual(requireReviewedPreviewWorkflow(env()), { path: workflow, ref: 'refs/heads/main', sha, runId: '12345', attempt: '1' });
  const changes = [ { GITHUB_EVENT_NAME: 'push' }, { GITHUB_REPOSITORY: 'attacker/repo' },
    { GITHUB_REPOSITORY_ID: '1' }, { GITHUB_REF: 'refs/heads/branch' }, { GITHUB_REF_PROTECTED: 'false' },
    { GITHUB_WORKFLOW_REF: `${repository}/${workflow}@refs/heads/branch` }, { GITHUB_WORKFLOW_SHA: sha2 },
    { GITHUB_SHA: 'A'.repeat(40), GITHUB_WORKFLOW_SHA: 'A'.repeat(40) }, { GITHUB_RUN_ID: '01' },
    { GITHUB_RUN_ATTEMPT: '0' }, { GITHUB_RUN_ID: '1\nTOKEN=x' } ];
  for (const change of changes) assert.throws(() => requireReviewedPreviewWorkflow({ ...env(), ...change }));
});

test('PR 139-shaped exact head and newest authorized review admit', async () => {
  const f = fixture();
  const actual = await resolveReviewedPreviewSource({ pull: '139', sha, token: 'secret-test-token', fetchImpl: f.fetchImpl });
  assert.deepEqual(actual, { pull: 139, sha, ref: 'refs/heads/track/0612', reviewStatusId: 1234567 });
  assert.equal(f.calls.length, 2);
  assert.ok(f.calls.every(({ opts }) => opts.redirect === 'error' && opts.headers.Authorization === 'Bearer secret-test-token'));
  assert.ok(!JSON.stringify(actual).includes('secret-test-token'));
  const underscore = pr(); underscore.head.ref = '_fix/safe';
  assert.equal((await resolve(underscore)).ref, 'refs/heads/_fix/safe');
});

test('reject noncanonical PR number and SHA without contacting GitHub', async () => {
  for (const pull of ['0','0139','139\n','1e2','9007199254740992',139]) {
    await assert.rejects(resolveReviewedPreviewSource({ pull, sha, token:'x', fetchImpl: () => { throw Error('network used'); } }));
  }
  for (const bad of [sha2.toUpperCase(), 'a'.repeat(39), `${sha}\n`]) {
    await assert.rejects(resolveReviewedPreviewSource({ pull:'139', sha:bad, token:'x', fetchImpl: () => { throw Error('network used'); } }));
  }
});

test('reject wrong PR identity, state, repo, fork, base and changed head', async () => {
  const cases = [p => p.number=140, p => p.url=`${repositoryApi}/pulls/140`, p => p.state='closed',
    p => p.head.sha=sha2, p => p.head.repo.id=1, p => p.head.repo.full_name='attacker/repo',
    p => p.head.repo.fork=true, p => p.base.repo.id=1, p => p.base.repo.fork=true,
    p => p.base.repo.full_name='attacker/repo', p => p.base.ref='other', p => p.head.repo=null];
  for (const mutate of cases) { const value=pr(); mutate(value); await assert.rejects(resolve(value)); }
});

test('reject changed status tuple, issuer, id, or superseding status', async () => {
  const cases = [ s => s.url=`${repositoryApi}/statuses/${sha2}`, s => s.state='pending',
    s => s.creator.id=1, s => s.creator.login='other', s => s.creator.type='Bot',
    s => s.id=0, s => s.id='123', s => s.id=Number.MAX_SAFE_INTEGER + 1 ];
  for (const mutate of cases) { const value=status(); mutate(value); await assert.rejects(resolve(pr(), [value])); }
  await assert.rejects(resolve(pr(), [{ ...status(), state:'failure' }, status()]));
  await assert.rejects(resolve(pr(), [{ ...status(), creator:{id:1,login:'other',type:'User'} }, status()]));
  assert.equal((await resolve(pr(), [{...status(),context:'other'},status()])).reviewStatusId, 1234567);
});

test('unsafe or noncanonical ref never reaches output', async () => {
  for (const ref of ['HEAD','-bad','foo..bar','a//b','a/.x','a.lock','a/b.lock','a/', 'a.',
    'branch\ninjected=x','branch;echo','branch$(x)','branch@{x}','branch\\x','branch space', 'Ã©']) {
    const value=pr(); value.head.ref=ref; await assert.rejects(resolve(value));
  }
});

test('missing token, malformed API and failed status lookup refuse', async () => {
  await assert.rejects(resolveReviewedPreviewSource({pull:'139',sha,token:'',fetchImpl:fixture().fetchImpl}));
  await assert.rejects(resolve(pr(), null));
  await assert.rejects(resolveReviewedPreviewSource({pull:'139',sha,token:'x',fetchImpl:async () => new Response('',{status:403})}));
});
