import assert from 'node:assert/strict';
import test from 'node:test';
import { directFeedThroughFilesystem, summarize } from '../scripts/summarize-turbopack-diagnostic.mjs';

const commit = 'c'.repeat(40);
const hash = 'a'.repeat(64);

test('ordinary Atom requests bypass RSC rewrites but fail on unconditional pre-filesystem rewrites', () => {
  const rewrite = { src: '^/(.*)$', dest: '/$1.rsc' };
  const rscOnly = { ...rewrite, has: [{ type: 'header', key: 'rsc', value: '1' }] };
  const filesystem = { handle: 'filesystem' };
  const headers = { src: '^/(.*)$', headers: { 'cache-control': 'no-store' }, continue: true };
  assert.equal(directFeedThroughFilesystem([headers, rscOnly, filesystem, rewrite]), true);
  assert.equal(directFeedThroughFilesystem([headers, rewrite, filesystem]), false);
  assert.equal(directFeedThroughFilesystem([rscOnly]), false);
});

function observations() {
  const common = {
    commit,
    setup: 'pass',
    next: { valid: true },
    cli: { version: '58.1.0' },
    adapter: { name: '@vercel/next', version: '4.20.4', packageSha256: hash },
    inputs: { lockSha256: hash, node: 'v24.0.0', next: '16.5.0' },
  };
  return {
    commit,
    jobStatus: 'success',
    control: {
      ...structuredClone(common),
      arm: 'control',
      build: { exit: 0 },
      raw: { csp: { exit: 0 }, package: { exit: 0 }, indexing: { exit: 0 }, feed: { exit: 0 },
        feedPresent: true, staticErrorsPresent: true },
    },
    turbo: { ...structuredClone(common), arm: 'turbo', build: { exit: 1 }, knownFailure: 'feed-lambda-missing' },
    frozen: { commit, target: 'preview', indexing: { verdict: 'pass', artifact: { archiveSha256: hash } },
      csp: { status: 'pass', frozen: true, styleMode: 'strict' },
      archive: { sha256: hash, members: 12 }, inventory: { sha256: hash }, symlinks: { count: 0 } },
  };
}

test('records a named failure only with matched inputs and a verified control package', () => {
  const result = summarize(observations());
  assert.equal(result.outcome, 'matched-control-feed-lambda-missing');
  assert.deepEqual(result.controlFrozen, { archiveSha256: hash, inventorySha256: hash, files: 12 });
  assert.equal(result.turboFrozenParity, 'pending');
  assert.equal(result.deployableUpload, false);
});

test('recognizes the strict CSS failure produced after a successful build', () => {
  const proof = observations();
  proof.turbo.build.exit = 0;
  proof.turbo.raw = { csp: { exit: 1 } };
  proof.turbo.knownFailure = 'strict-inline-style-static-500';
  assert.equal(summarize(proof).outcome, 'matched-control-strict-inline-style-static-500');
  proof.turbo.raw.csp.exit = 2;
  assert.equal(summarize(proof).outcome, 'incomplete');
});

test('refuses mismatched toolchain, input, invocation, source, and frozen control evidence', () => {
  for (const damage of [
    proof => { proof.turbo.adapter = null; },
    proof => { proof.turbo.adapter.version = '9.0.0'; },
    proof => { proof.turbo.inputs.lockSha256 = 'b'.repeat(64); },
    proof => { proof.turbo.next.valid = false; },
    proof => { proof.turbo.commit = 'd'.repeat(40); },
    proof => { proof.control.raw.csp.exit = 1; },
    proof => { proof.frozen = null; },
    proof => { proof.frozen.indexing.artifact.archiveSha256 = 'b'.repeat(64); },
    proof => { proof.jobStatus = 'failure'; },
  ]) {
    const proof = observations();
    damage(proof);
    assert.equal(summarize(proof).outcome, 'incomplete');
  }
});

test('keeps unknown failures, both raw passes, and missing records incomplete', () => {
  const proof = observations();
  proof.turbo.knownFailure = 'unrecognized detail';
  assert.equal(summarize(proof).outcome, 'incomplete');
  proof.turbo.build.exit = 0;
  proof.turbo.knownFailure = null;
  assert.equal(summarize(proof).outcome, 'incomplete');
  assert.equal(summarize({ commit, jobStatus: 'failure' }).outcome, 'incomplete');
});
