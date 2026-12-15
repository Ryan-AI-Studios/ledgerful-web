import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  admitReviewedPreviewForDeploy, atReviewedPreviewStage, reviewedPreviewFailureStage,
  tagReviewedPreviewFailure,
} from '../scripts/admit-reviewed-preview-for-deploy.mjs';
import {
  formatReviewedPreviewJobStepFailure, runReviewedPreviewJobStep,
} from '../scripts/reviewed-preview-job-step.mjs';
import { repository, repositoryApi } from '../scripts/lib/deployment-target.mjs';
import { reviewedPreviewRepositoryId as repoId, reviewedPreviewWorkflowPath as sealerPath } from
  '../scripts/lib/reviewed-preview-source.mjs';
import { encodeReviewedPreviewDeployHandoff } from '../scripts/reviewed-preview-deploy-handoff.mjs';

const archiveBytes = Buffer.from('artifact payload');
const zipDigest = createHash('sha256').update(archiveBytes).digest('hex');
const sourceSha = 'a'.repeat(40);
const workflowSha = 'b'.repeat(40);
const consumerSha = 'c'.repeat(40);
const rawDigest = 'd'.repeat(64);
const main = 'refs/heads/main';
const token = 'token_fixture_secret';
// Fabricated and assembled at run time so no literal resembles a real credential.
const fabricatedPrefix = ['g', 'h', 's'].join('') + '_';
const currentToken = fabricatedPrefix + ['123456', ['fixture-header', 'fixture_payload', 'fixture-signature'].join('.')].join('_');
const legacyToken = fabricatedPrefix + 'x'.repeat(36);
const invalidFabricatedToken = (character) => fabricatedPrefix + 'fixture' + character + 'tail';

async function fixture(t, changes = {}) {
  const directory = await mkdtemp(join(os.tmpdir(), 'preview-admission-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const activeToken = Object.hasOwn(changes, 'token') ? changes.token : token;
  const caller = {
    GITHUB_REPOSITORY: repository, GITHUB_REPOSITORY_ID: String(repoId), GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REF: main, GITHUB_REF_PROTECTED: 'true', GITHUB_SHA: consumerSha, GITHUB_WORKFLOW_SHA: consumerSha,
    GITHUB_WORKFLOW_REF: repository + '/.github/workflows/deploy-prebuilt.yml@' + main, PREVIEW_ADMISSION_MODE: 'reviewed',
  };
  const params = {
    caller, runId: '123', attempt: '1', pull: '10', workflowSha, sourceSha, sealedArtifactId: '201',
    rawArtifactId: '200', gh: process.execPath, git: process.execPath, python: process.execPath, trustedCheckout: directory,
    privateParent: directory, extractorSha256: 'f'.repeat(64), token: activeToken,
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
    assert.equal(options.headers.Authorization === 'Bearer ' + activeToken, true);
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
    child.stdout.on('error', () => {});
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
    await checked.onVerifiedPackage?.(result, { archive: checked.zipPath });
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
    assert.equal(command.options.env.GH_TOKEN === token, true);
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
    async onVerifiedPackage(receipt, { archive }) {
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
    ...revoked.params, onVerifiedPackage: () => { uses += 1; },
  }, revoked.deps), /identity changed/);
  assert.equal(uses, 1);
});

const handoffResult = {
  verified: {
    workflow: { path: sealerPath, ref: main, sha: workflowSha, runId: '123', attempt: '1' },
    source: { pull: 10, sha: sourceSha, ref: 'refs/heads/fixture', reviewStatusId: 44 },
    archive: { name: 'site.tgz', bytes: 100, sha256: rawDigest },
  },
  sealedArtifact: { id: '201', sha256: zipDigest, bytes: archiveBytes.length },
};

function stepEnvironment(f, overrides = {}) {
  return {
    ...f.params.caller,
    PREVIEW_SEALER_RUN_ID: f.params.runId,
    PREVIEW_SEALER_ATTEMPT: f.params.attempt,
    PREVIEW_SEALER_WORKFLOW_SHA: f.params.workflowSha,
    PREVIEW_PULL: f.params.pull,
    PREVIEW_SOURCE_SHA: f.params.sourceSha,
    PREVIEW_SEALED_ARTIFACT_ID: f.params.sealedArtifactId,
    PREVIEW_RAW_ARTIFACT_ID: f.params.rawArtifactId,
    PREVIEW_GH_PATH: process.execPath,
    PREVIEW_GIT_PATH: process.execPath,
    PREVIEW_PYTHON_PATH: process.execPath,
    PREVIEW_TRUSTED_CHECKOUT: f.directory,
    RUNNER_TEMP: f.directory,
    PREVIEW_ZIP_EXTRACTOR_SHA256: f.params.extractorSha256,
    GITHUB_OUTPUT: join(f.directory, 'github-output'),
    GITHUB_ENV: join(f.directory, 'github-env'),
    GH_TOKEN: f.params.token,
    ...overrides,
  };
}

function childEnvironment(overrides) {
  const environment = {};
  for (const name of ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR']) {
    if (process.env[name] !== undefined) environment[name] = process.env[name];
  }
  return { ...environment, ...overrides };
}

test('current installation token shape passes validation and reaches the first network call', async (t) => {
  const f = await fixture(t, { token: currentToken });
  const result = await admitReviewedPreviewForDeploy(f.params, f.deps);
  assert.equal(f.calls.includes('pulls/10'), true);
  assert.equal(f.commands.length, 2);
  assert.equal(f.commands.every((command) => command.options.env.GH_TOKEN === currentToken), true);
  assert.equal(JSON.stringify(result).includes(currentToken), false);
});

test('legacy 40-character token still passes and reaches provider reads', async (t) => {
  assert.equal(legacyToken.length, 40);
  const f = await fixture(t, { token: legacyToken });
  const result = await admitReviewedPreviewForDeploy(f.params, f.deps);
  assert.equal(f.calls.includes('pulls/10'), true);
  assert.equal(f.commands.every((command) => command.options.env.GH_TOKEN === legacyToken), true);
  assert.equal(JSON.stringify(result).includes(legacyToken), false);
});

test('Bearer b64token grammar accepts padded, URI-symbol and 4096-character tokens and reaches provider reads', async (t) => {
  const paddedToken = fabricatedPrefix + 'fixture==';
  const maximalToken = fabricatedPrefix + 'A'.repeat(4096 - fabricatedPrefix.length);
  assert.equal(maximalToken.length, 4096);
  const uriSymbolTokens = [
    ['tilde', fabricatedPrefix + 'fixture~tail'],
    ['plus', fabricatedPrefix + 'fixture+tail'],
    ['slash', fabricatedPrefix + 'fixture/tail'],
  ];
  for (const [label, value] of [['padded', paddedToken], ['4096 characters', maximalToken], ...uriSymbolTokens]) {
    const f = await fixture(t, { token: value });
    const result = await admitReviewedPreviewForDeploy(f.params, f.deps);
    assert.equal(f.calls.includes('pulls/10'), true, label);
    assert.equal(f.commands.every((command) => command.options.env.GH_TOKEN === value), true, label);
    assert.equal(JSON.stringify(result).includes(value), false, label);
  }
});

test('token-shape refusals report stage token before provider reads without token leakage', async (t) => {
  const f = await fixture(t);
  const overLength = fabricatedPrefix + 'A'.repeat(4097 - fabricatedPrefix.length);
  assert.equal(overLength.length, 4097);
  const candidates = [
    ['space', invalidFabricatedToken(' ')],
    ['tab', invalidFabricatedToken('\t')],
    ['carriage return', invalidFabricatedToken('\r')],
    ['line feed', invalidFabricatedToken('\n')],
    ['NUL', invalidFabricatedToken('\0')],
    ['non-ASCII', invalidFabricatedToken('\u00e9')],
    ['dollar', invalidFabricatedToken('$')],
    ['backtick', invalidFabricatedToken('`')],
    ['semicolon', invalidFabricatedToken(';')],
    ['ampersand', invalidFabricatedToken('&')],
    ['pipe', invalidFabricatedToken('|')],
    ['colon', invalidFabricatedToken(':')],
    ['double quote', invalidFabricatedToken('"')],
    ['single quote', invalidFabricatedToken("'")],
    ['backslash', invalidFabricatedToken('\\')],
    ['percent', invalidFabricatedToken('%')],
    ['hash', invalidFabricatedToken('#')],
    ['question mark', invalidFabricatedToken('?')],
    ['less than', invalidFabricatedToken('<')],
    ['greater than', invalidFabricatedToken('>')],
    ['comma', invalidFabricatedToken(',')],
    ['open paren', invalidFabricatedToken('(')],
    ['close paren', invalidFabricatedToken(')')],
    ['open brace', invalidFabricatedToken('{')],
    ['close brace', invalidFabricatedToken('}')],
    ['at sign', invalidFabricatedToken('@')],
    ['exclamation', invalidFabricatedToken('!')],
    ['asterisk', invalidFabricatedToken('*')],
    ['equals in middle', fabricatedPrefix + 'fixture=tail'],
    ['bare equals', '=='],
    ['empty', ''],
    ['number', 12345],
    ['object', { value: 'synthetic' }],
    ['null', null],
    ['undefined', undefined],
    ['over length bound', overLength],
  ];
  for (const [label, value] of candidates) {
    await assert.rejects(admitReviewedPreviewForDeploy({ ...f.params, token: value }, f.deps), (error) => {
      assert.equal(reviewedPreviewFailureStage(error), 'token');
      assert.equal(error.message, 'Invalid reviewed Preview admission inputs');
      if (typeof value === 'string' && value.length > 0) {
        assert.equal(error.message.includes(value), false);
      }
      return true;
    }, label);
  }
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.commands, []);
  assert.deepEqual(await readdir(f.directory), []);
});

test('bad token reports stage token while other input failures report inputs before provider reads', async (t) => {
  const f = await fixture(t);
  const badToken = invalidFabricatedToken(' ');
  await assert.rejects(admitReviewedPreviewForDeploy({ ...f.params, token: badToken }, f.deps), (error) => {
    assert.equal(reviewedPreviewFailureStage(error), 'token');
    assert.equal(error.message, 'Invalid reviewed Preview admission inputs');
    assert.equal(error.message.includes(badToken), false);
    return true;
  });
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.commands, []);

  await assert.rejects(admitReviewedPreviewForDeploy({ ...f.params, rawArtifactId: '0200' }, f.deps), (error) => {
    assert.equal(reviewedPreviewFailureStage(error), 'inputs');
    assert.equal(error.message, 'Invalid reviewed Preview admission inputs');
    return true;
  });
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.commands, []);
  assert.deepEqual(await readdir(f.directory), []);
});

test('cleanup failure preserves an earlier failure and its stage, and reports package when alone', async (t) => {
  for (const { label, changes, stage, message } of [
    { label: 'transfer', changes: { zipExit: 1 }, stage: 'transfer',
      message: 'GitHub sealed ZIP transfer failed' },
    { label: 'attestation', changes: { attestationExit: 1 }, stage: 'attestation',
      message: 'GitHub Preview attestation verification failed' },
    { label: 'identity-changed', changes: { reviewChanged: true }, stage: 'identity-changed',
      message: 'Reviewed Preview identity changed during admission' },
  ]) {
    const f = await fixture(t, { token: currentToken, ...changes });
    let removeCalls = 0;
    await assert.rejects(admitReviewedPreviewForDeploy(f.params, {
      ...f.deps,
      remove: async () => {
        removeCalls += 1;
        throw new Error('synthetic cleanup failure');
      },
    }), (error) => {
      assert.equal(reviewedPreviewFailureStage(error), stage, label);
      assert.equal(error.message, message, label);
      assert.equal(error.message.includes('cleanup'), false, label);
      return true;
    });
    assert.equal(removeCalls, 1, label);
    assert.equal((await readdir(f.directory))
      .filter((name) => name.startsWith('admit-reviewed-preview-')).length, 1, label);
  }
  const cleanupOnly = await fixture(t, { token: currentToken });
  let cleanupOnlyCalls = 0;
  await assert.rejects(admitReviewedPreviewForDeploy(cleanupOnly.params, {
    ...cleanupOnly.deps,
    remove: async () => {
      cleanupOnlyCalls += 1;
      throw new Error('synthetic cleanup failure');
    },
  }), (error) => {
    assert.equal(reviewedPreviewFailureStage(error), 'package');
    assert.equal(error.message, 'synthetic cleanup failure');
    return true;
  });
  assert.equal(cleanupOnlyCalls, 1);
});

test('stage helper rejects unknown stage names before running the action', async () => {
  let calls = 0;
  await assert.rejects(atReviewedPreviewStage('mistyped', async () => {
    calls += 1;
    return 'synthetic result';
  }), /Unknown reviewed Preview failure stage/);
  assert.equal(calls, 0);
  const result = await atReviewedPreviewStage('inputs', async () => {
    calls += 1;
    return 'synthetic result';
  });
  assert.equal(result, 'synthetic result');
  assert.equal(calls, 1);
});

test('prepare job step reports inputs, package, and output failures with injected admit', async (t) => {
  let admitCalled = false;
  await assert.rejects(runReviewedPreviewJobStep('prepare', {}, async () => {
    admitCalled = true;
  }), (error) => {
    assert.equal(reviewedPreviewFailureStage(error), 'inputs');
    assert.equal(error.message, 'Expected a protected Preview handoff');
    return true;
  });
  assert.equal(admitCalled, false);

  await assert.rejects(runReviewedPreviewJobStep('prepare', {
    PREVIEW_PREFLIGHT_HANDOFF: 'synthetic-handoff',
  }, async () => {}), (error) => {
    assert.equal(reviewedPreviewFailureStage(error), 'package');
    assert.equal(error.message, 'Protected Preview package was not retained');
    return true;
  });

  const root = await mkdtemp(join(os.tmpdir(), 'preview-job-step-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const checkout = join(root, 'checkout');
  const runnerTemp = join(root, 'runner-temp');
  const frozen = join(root, 'frozen');
  await mkdir(checkout);
  await mkdir(runnerTemp);
  await mkdir(frozen);
  const heldArchive = join(root, 'held-site.tgz');
  const payload = Buffer.alloc(100, 7);
  await writeFile(heldArchive, payload);
  const heldDigest = createHash('sha256').update(payload).digest('hex');
  const retainedInput = {
    verified: { ...handoffResult.verified, archive: { name: 'site.tgz', bytes: payload.length, sha256: heldDigest } },
    sealedArtifact: handoffResult.sealedArtifact,
  };
  const handoff = encodeReviewedPreviewDeployHandoff(retainedInput);
  const output = join(root, 'github-output');
  await assert.rejects(runReviewedPreviewJobStep('prepare', {
    PREVIEW_PREFLIGHT_HANDOFF: handoff,
    PREVIEW_TRUSTED_CHECKOUT: checkout,
    RUNNER_TEMP: runnerTemp,
    GITHUB_ENV: 'not-absolute',
    GITHUB_OUTPUT: output,
  }, async (env, onVerified) => {
    await onVerified(retainedInput, { archive: heldArchive, frozen });
  }), (error) => {
    assert.equal(reviewedPreviewFailureStage(error), 'output');
    assert.equal(error.message, 'Expected a runner command file');
    return true;
  });
});

test('tagging edge cases preserve first stages and handle primitives and frozen errors', async () => {
  const tagged = new Error('synthetic already tagged failure');
  assert.equal(tagReviewedPreviewFailure(tagged, 'inputs'), tagged);
  assert.equal(tagReviewedPreviewFailure(tagged, 'package'), tagged);
  assert.equal(reviewedPreviewFailureStage(tagged), 'inputs');

  for (const [label, primitive] of [
    ['string', 'synthetic primitive failure'], ['number', 0], ['null', null],
    ['undefined', undefined], ['symbol', Symbol('synthetic')],
  ]) {
    assert.equal(tagReviewedPreviewFailure(primitive, 'inputs'), primitive, label);
    assert.equal(reviewedPreviewFailureStage(primitive), 'unknown', label);
  }
  let caughtPrimitive;
  try {
    await atReviewedPreviewStage('inputs', () => { throw 'synthetic primitive failure'; });
  } catch (failure) {
    caughtPrimitive = failure;
  }
  assert.equal(caughtPrimitive, 'synthetic primitive failure');
  assert.equal(reviewedPreviewFailureStage(caughtPrimitive), 'unknown');

  const frozen = Object.freeze(new Error('synthetic frozen failure'));
  assert.equal(tagReviewedPreviewFailure(frozen, 'token'), frozen);
  assert.equal(reviewedPreviewFailureStage(frozen), 'token');
  assert.equal(tagReviewedPreviewFailure(frozen, 'package'), frozen);
  assert.equal(reviewedPreviewFailureStage(frozen), 'token');
  let caughtFrozen;
  try {
    await atReviewedPreviewStage('package', () => { throw frozen; });
  } catch (failure) {
    caughtFrozen = failure;
  }
  assert.equal(caughtFrozen, frozen);
  assert.equal(reviewedPreviewFailureStage(caughtFrozen), 'token');
});

test('both rejected Promise.all artifact reads report a stage from the closed set', async (t) => {
  const f = await fixture(t, { token: currentToken });
  const artifactReads = [];
  const failingArtifacts = async (url, options) => {
    if (url.endsWith('/actions/artifacts/201') || url.endsWith('/actions/artifacts/200')) {
      artifactReads.push(url);
      return new Response('provider detail ' + currentToken, { status: 500 });
    }
    return f.deps.fetchImpl(url, options);
  };
  await assert.rejects(admitReviewedPreviewForDeploy(f.params, {
    ...f.deps, fetchImpl: failingArtifacts,
  }), (error) => {
    const stage = reviewedPreviewFailureStage(error);
    assert.equal(stage, 'artifact');
    assert.equal(['inputs', 'token', 'consumer', 'source', 'artifact', 'transfer',
      'attestation', 'package', 'identity-changed', 'output'].includes(stage), true);
    assert.equal(error.message.includes(currentToken), false);
    return true;
  });
  assert.equal(artifactReads.length, 2);
  assert.equal(artifactReads.some((url) => url.endsWith('/actions/artifacts/200')), true);
  assert.equal(artifactReads.some((url) => url.endsWith('/actions/artifacts/201')), true);
  assert.deepEqual(await readdir(f.directory), []);
});

test('injected failures report stages from the closed vocabulary without token leakage', async (t) => {
  const consumer = await fixture(t, { token: currentToken });
  await assert.rejects(admitReviewedPreviewForDeploy({
    ...consumer.params, caller: { ...consumer.params.caller, GITHUB_REF_PROTECTED: 'false' },
  }, consumer.deps), (error) => {
    assert.equal(reviewedPreviewFailureStage(error), 'consumer');
    assert.equal(error.message.includes(currentToken), false);
    return true;
  });
  assert.deepEqual(consumer.calls, []);

  const source = await fixture(t, { token: currentToken });
  await assert.rejects(admitReviewedPreviewForDeploy(source.params, {
    ...source.deps,
    fetchImpl: async () => new Response('provider detail ' + currentToken, { status: 500 }),
  }), (error) => {
    assert.equal(reviewedPreviewFailureStage(error), 'source');
    assert.equal(error.message.includes(currentToken), false);
    return true;
  });

  const artifact = await fixture(t, { token: currentToken, expired: true });
  await assert.rejects(admitReviewedPreviewForDeploy(artifact.params, artifact.deps), (error) => {
    assert.equal(reviewedPreviewFailureStage(error), 'artifact');
    assert.equal(error.message.includes(currentToken), false);
    return true;
  });

  const transfer = await fixture(t, { token: currentToken, zipExit: 1 });
  await assert.rejects(admitReviewedPreviewForDeploy(transfer.params, transfer.deps), (error) => {
    assert.equal(reviewedPreviewFailureStage(error), 'transfer');
    assert.equal(error.message.includes(currentToken), false);
    return true;
  });

  const attestation = await fixture(t, { token: currentToken, attestationExit: 1 });
  await assert.rejects(admitReviewedPreviewForDeploy(attestation.params, attestation.deps), (error) => {
    assert.equal(reviewedPreviewFailureStage(error), 'attestation');
    assert.equal(error.message.includes(currentToken), false);
    return true;
  });

  const packageStage = await fixture(t, { token: currentToken });
  await assert.rejects(admitReviewedPreviewForDeploy(packageStage.params, {
    ...packageStage.deps,
    verify: async () => { throw new Error('synthetic package verifier failure'); },
  }), (error) => {
    assert.equal(reviewedPreviewFailureStage(error), 'package');
    assert.equal(error.message.includes(currentToken), false);
    return true;
  });

  const changed = await fixture(t, { token: currentToken, reviewChanged: true });
  await assert.rejects(admitReviewedPreviewForDeploy({
    ...changed.params, onVerifiedPackage: () => { assert.fail('identity-changed package reached retention'); },
  }, changed.deps), (error) => {
    assert.equal(reviewedPreviewFailureStage(error), 'identity-changed');
    assert.equal(/identity changed/.test(error.message), true);
    assert.equal(error.message.includes(currentToken), false);
    return true;
  });

  await assert.rejects(runReviewedPreviewJobStep('prepare', {}), (error) => {
    assert.equal(reviewedPreviewFailureStage(error), 'inputs');
    return true;
  });

  const output = await fixture(t, { token: currentToken });
  await assert.rejects(runReviewedPreviewJobStep('preflight', {
    GITHUB_OUTPUT: 'not-absolute',
  }, async () => handoffResult), (error) => {
    assert.equal(reviewedPreviewFailureStage(error), 'output');
    assert.equal(error.message.includes(currentToken), false);
    return true;
  });

  const unknown = new Error('synthetic unexpected detail ' + currentToken);
  assert.equal(reviewedPreviewFailureStage(unknown), 'unknown');
  assert.equal(formatReviewedPreviewJobStepFailure(unknown), 'Reviewed Preview job step failed at unknown');
  assert.equal(formatReviewedPreviewJobStepFailure(unknown).includes(currentToken), false);
  await assert.rejects(runReviewedPreviewJobStep('preflight', {
    GITHUB_OUTPUT: join(output.directory, 'github-output'),
  }, async () => { throw unknown; }), (error) => {
    assert.equal(reviewedPreviewFailureStage(error), 'unknown');
    assert.equal(formatReviewedPreviewJobStepFailure(error), 'Reviewed Preview job step failed at unknown');
    return true;
  });
});

test('job step and admission entrypoints print only stages and never token values', async (t) => {
  const f = await fixture(t, { token: currentToken });
  const badToken = fabricatedPrefix + ['123456', 'bad value'].join('_');
  const jobStepScript = fileURLToPath(new URL('../scripts/reviewed-preview-job-step.mjs', import.meta.url));
  const admissionScript = fileURLToPath(new URL('../scripts/admit-reviewed-preview-for-deploy.mjs', import.meta.url));

  const rejected = spawnSync(process.execPath, [jobStepScript, 'preflight'], {
    env: childEnvironment(stepEnvironment(f, { GH_TOKEN: badToken })),
    encoding: 'utf8', timeout: 15_000, windowsHide: true,
  });
  assert.equal(rejected.status, 1);
  assert.equal(rejected.stdout, '');
  assert.equal(rejected.stderr, 'Reviewed Preview job step failed at token\n');
  assert.equal(rejected.stderr.includes(badToken), false);
  assert.equal(rejected.stderr.includes(currentToken), false);

  const consumer = spawnSync(process.execPath, [jobStepScript, 'preflight'], {
    env: childEnvironment(stepEnvironment(f, { GITHUB_REF_PROTECTED: 'false' })),
    encoding: 'utf8', timeout: 15_000, windowsHide: true,
  });
  assert.equal(consumer.status, 1);
  assert.equal(consumer.stdout, '');
  assert.equal(consumer.stderr, 'Reviewed Preview job step failed at consumer\n');
  assert.equal(consumer.stderr.includes(currentToken), false);

  const direct = spawnSync(process.execPath, [admissionScript], {
    env: childEnvironment(stepEnvironment(f, { GH_TOKEN: badToken })),
    encoding: 'utf8', timeout: 15_000, windowsHide: true,
  });
  assert.equal(direct.status, 1);
  assert.equal(direct.stdout, '');
  assert.equal(direct.stderr, 'Reviewed Preview package admission failed at token\n');
  assert.equal(direct.stderr.includes(badToken), false);
  assert.equal(direct.stderr.includes(currentToken), false);
});
