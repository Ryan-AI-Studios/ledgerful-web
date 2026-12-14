import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import assert from 'node:assert/strict';
import test from 'node:test';
import { admitReviewedPreviewForDeploy } from '../scripts/admit-reviewed-preview-for-deploy.mjs';
import { repository, repositoryApi } from '../scripts/lib/deployment-target.mjs';
import { reviewedPreviewRepositoryId as repoId, reviewedPreviewWorkflowPath as sealerPath } from
  '../scripts/lib/reviewed-preview-source.mjs';

const archiveBytes = Buffer.from('artifact payload');
const zipDigest = createHash('sha256').update(archiveBytes).digest('hex');
const sourceSha = 'a'.repeat(40);
const workflowSha = 'b'.repeat(40);
const consumerSha = 'c'.repeat(40);
const rawDigest = 'd'.repeat(64);
const main = 'refs/heads/main';
const token = 'token_fixture_secret';

async function fixture(t, changes = {}) {
  const directory = await mkdtemp(join(os.tmpdir(), 'preview-admission-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const caller = {
    GITHUB_REPOSITORY: repository, GITHUB_REPOSITORY_ID: String(repoId), GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REF: main, GITHUB_REF_PROTECTED: 'true', GITHUB_SHA: consumerSha, GITHUB_WORKFLOW_SHA: consumerSha,
    GITHUB_WORKFLOW_REF: repository + '/.github/workflows/deploy-prebuilt.yml@' + main, PREVIEW_ADMISSION_MODE: 'reviewed',
  };
  const params = {
    caller, runId: '123', attempt: '1', pull: '10', workflowSha, sourceSha, sealedArtifactId: '201',
    rawArtifactId: '200', gh: process.execPath, git: process.execPath, python: process.execPath, trustedCheckout: directory,
    privateParent: directory, extractorSha256: 'f'.repeat(64), token,
  };

  const repo = { id: repoId, full_name: repository, fork: false };
  const pr = { number: 10, url: repositoryApi + '/pulls/10', state: 'open',
    head: { sha: sourceSha, ref: 'reviewed', repo }, base: { ref: 'main', repo } };
  const status = { id: 44, url: repositoryApi + '/statuses/' + sourceSha, context: 'ai-reviewed', state: 'success',
    creator: { id: 156494218, login: 'Ryan-AI-Studios', type: 'User' } };
  const runRecord = { id: 123, run_attempt: 1, path: sealerPath, event: 'workflow_dispatch', head_branch: 'main',
    head_sha: workflowSha, repository: repo, head_repository: repo, status: 'completed', conclusion: 'success' };
  const job = { run_id: 123, run_attempt: 1, head_sha: workflowSha, status: 'completed', conclusion: 'success' };
  const jobs = [
    { ...job, id: 101, name: 'Build reviewed candidate', started_at: '2026-12-14T10:00:00Z', completed_at: '2026-12-14T10:02:00Z' },
    { ...job, id: 102, name: 'Verify reviewed candidate package', started_at: '2026-12-14T10:03:00Z', completed_at: '2026-12-14T10:05:00Z' },
  ];
  const name = 'reviewed-preview-' + sourceSha + '-r123-1';
  function artifact(id, name, digest, bytes, created_at) {
    const url = repositoryApi + '/actions/artifacts/' + id;
    return { id, name, digest: 'sha256:' + digest, size_in_bytes: bytes, url, archive_download_url: url + '/zip',
      created_at, expired: false, workflow_run: { id: 123, repository_id: repoId, head_repository_id: repoId,
        head_branch: 'main', head_sha: workflowSha } };
  }
  const raw = artifact(200, name, rawDigest, 1000, '2026-12-14T10:01:00Z');
  const sealed = artifact(201, 'sealed-' + name, zipDigest, archiveBytes.length, '2026-12-14T10:04:00Z');
  const calls = [];
  let reviews = 0, latestReads = 0;
  const fetchImpl = async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer ' + token);
    assert.equal(options.redirect, 'error');
    assert.ok(url.startsWith(repositoryApi + '/'));
    const route = url.slice(repositoryApi.length + 1);
    calls.push(route);
    switch (route) {
      case 'pulls/10': return Response.json(pr);
      case 'commits/' + sourceSha + '/statuses?per_page=100':
        reviews += 1;
        return Response.json([{ ...status, id: changes.reviewChanged && reviews > 1 ? 45 : 44 }]);
      case 'actions/runs/123':
        latestReads += 1;
        return Response.json(changes.retryStarted && latestReads > 4 ? { ...runRecord, run_attempt: 2 } : runRecord);
      case 'actions/runs/123/attempts/1': return Response.json(runRecord);
      case 'actions/runs/123/attempts/1/jobs?per_page=100': return Response.json({ total_count: 2, jobs });
      case 'actions/runs/123/artifacts?per_page=100': return Response.json({ total_count: 2, artifacts: [raw, sealed] });
      case 'actions/artifacts/201': return Response.json(sealed);
      case 'actions/artifacts/200': return Response.json(changes.expired ? { ...raw, expired: true } : raw);
      default: throw Error('Unexpected route: ' + route);
    }
  };
  const commands = [];
  const run = (executable, args, options) => {
    commands.push({ executable, args, options });
    const download = args[0] === 'api';
    const output = download ? changes.zip ?? archiveBytes : Buffer.from(changes.attestation ?? '[{"stub":true}]');
    const child = new EventEmitter();
    child.stdout = Readable.from([output]);
    child.stdout.on('end', () => child.emit('close', download ? changes.zipExit ?? 0 : changes.attestationExit ?? 0));
    child.kill = () => {
      child.stdout.destroy();
      queueMicrotask(() => child.emit('close', 1));
    };
    return child;
  };
  const verify = async (checked) => {
    assert.equal(checked.reviewedSourceCheckout, join(directory, '.reviewed-preview-source'));
    assert.equal(checked.git, process.execPath);
    assert.deepEqual(await readFile(checked.zipPath), archiveBytes);
    assert.deepEqual(checked.expected.input, { artifactId: '200', artifactBytes: 1000, artifactSha256: rawDigest, jobId: 101 });
    assert.deepEqual(checked.expected.source, { pull: 10, sha: sourceSha, ref: 'refs/heads/reviewed', reviewStatusId: 44 });
    assert.deepEqual(await checked.verifyAttestation({ receiptPath: join(directory, 'reviewed-preview-seal.json') }), [{ stub: true }]);
    const result = { archive: { name: 'site.tgz', bytes: 100, sha256: rawDigest }, source: checked.expected.source,
      workflow: checked.expected.workflow };
    await checked.useVerifiedPackage?.(result, { archive: checked.zipPath });
    return result;
  };
  return { directory, params, deps: { fetchImpl, run, verify }, calls, commands };
}

test('composes authentic coordinates, streamed GitHub download, and pinned CLI attestation', async (t) => {
  const f = await fixture(t);
  const result = await admitReviewedPreviewForDeploy(f.params, f.deps);
  assert.deepEqual(result.sealedArtifact, { id: '201', bytes: archiveBytes.length, sha256: zipDigest });
  assert.equal(result.verified.workflow.sha, workflowSha);
  const [download, verify] = f.commands;
  assert.deepEqual(download.args, ['api', '--hostname', 'github.com', '--method', 'GET',
    'repos/' + repository + '/actions/artifacts/201/zip']);
  assert.deepEqual(verify.args, ['attestation', 'verify', join(f.directory, 'reviewed-preview-seal.json'),
    '--repo', repository, '--cert-identity', 'https://github.com/' + repository + '/' + sealerPath + '@' + main,
    '--cert-oidc-issuer', 'https://token.actions.githubusercontent.com', '--signer-digest', workflowSha,
    '--source-ref', main, '--source-digest', workflowSha, '--deny-self-hosted-runners', '--format=json']);
  for (const command of f.commands) {
    assert.equal(command.options.env.GH_TOKEN, token);
    assert.deepEqual(command.options.stdio, ['ignore', 'pipe', 'ignore']);
    assert.ok(command.args.every((value) => !value.includes(token)));
  }
  assert.equal(f.calls.filter((route) => route === 'pulls/10').length, 2);
  assert.deepEqual(await readdir(f.directory), []);
});

test('refuses unprotected callers and invalid requested coordinates before provider reads', async (t) => {
  const f = await fixture(t);
  await assert.rejects(admitReviewedPreviewForDeploy({
    ...f.params, caller: { ...f.params.caller, GITHUB_REF_PROTECTED: 'false' },
  }, f.deps), /protected main/);
  await assert.rejects(admitReviewedPreviewForDeploy({ ...f.params, rawArtifactId: '0200' }, f.deps), /Invalid/);
  assert.deepEqual(f.calls, []);
});

test('refuses provider credentials on both declared and ambient callable paths', async (t) => {
  const f = await fixture(t);
  await assert.rejects(admitReviewedPreviewForDeploy({ ...f.params,
    caller: { ...f.params.caller, VERCEL_AUTOMATION_BYPASS_SECRET: 'synthetic' },
  }, f.deps), /without Vercel credentials/);
  const original = process.env.VERCEL_TOKEN;
  try {
    process.env.VERCEL_TOKEN = 'synthetic';
    await assert.rejects(admitReviewedPreviewForDeploy(f.params, f.deps), /without Vercel credentials/);
  } finally {
    if (original === undefined) delete process.env.VERCEL_TOKEN;
    else process.env.VERCEL_TOKEN = original;
  }
  assert.deepEqual(f.calls, []);
});

test('rejects expired raw artifact, bad ZIP, malformed or nonzero attestation, and superseded review', async (t) => {
  for (const changes of [
    { expired: true }, { zip: Buffer.alloc(archiveBytes.length) }, { zip: Buffer.alloc(archiveBytes.length + 1) },
    { zip: Buffer.alloc(1) }, { zipExit: 1 }, { attestation: token }, { attestationExit: 1 }, { reviewChanged: true }, { retryStarted: true },
  ]) {
    const f = await fixture(t, changes);
    await assert.rejects(admitReviewedPreviewForDeploy(f.params, f.deps), (error) => !error.message.includes(token));
    assert.deepEqual(await readdir(f.directory), []);
    if (changes.expired) assert.deepEqual(f.commands, []);
    if (changes.zip || changes.zipExit) assert.equal(f.commands.length, 1);
  }
});

test('offers temporary custody only after post-verification review and attempt checks', async (t) => {
  const f = await fixture(t);
  let uses = 0;
  const result = await admitReviewedPreviewForDeploy({
    ...f.params,
    async useVerifiedPackage(receipt, { archive }) {
      uses += 1;
      assert.equal(f.calls.filter((route) => route === 'pulls/10').length, 2);
      assert.equal(receipt.sealedArtifact.sha256, zipDigest);
      assert.equal(receipt.verified.workflow.sha, workflowSha);
      assert.deepEqual(await readFile(archive), archiveBytes);
    },
  }, f.deps);
  assert.equal(result.sealedArtifact.id, '201');
  assert.equal(uses, 1);
  assert.deepEqual(await readdir(f.directory), []);

  const revoked = await fixture(t, { reviewChanged: true });
  await assert.rejects(admitReviewedPreviewForDeploy({
    ...revoked.params, useVerifiedPackage: () => { uses += 1; },
  }, revoked.deps), /identity changed/);
  assert.equal(uses, 1);
});
