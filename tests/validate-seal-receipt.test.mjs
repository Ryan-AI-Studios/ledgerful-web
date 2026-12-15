import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { validateSealReceipt } from '../scripts/validate-seal-receipt.mjs';

const h = 'a'.repeat(64), sha = 'b'.repeat(40);
const hash = (b) => createHash('sha256').update(b).digest('hex');
function fixture() {
  const receipt = {
    schema: 'ledgerful-reviewed-preview-seal-v1', target: 'preview', repository: 'Ryan-AI-Studios/ledgerful-web', repositoryId: 1280786427,
    source: { pull: 139, sha, ref: 'refs/heads/topic', reviewStatusId: 3 },
    workflow: { path: '.github/workflows/vercel-preview-reviewed.yml', ref: 'refs/heads/main', sha, runId: '10', attempt: '1' },
    input: { artifactId: '5', artifactBytes: 42, artifactSha256: h, jobId: 6 },
    archive: { name: 'site.tgz', bytes: 20, sha256: h }, inventory: { fileCount: 1, sha256: h },
    csp: { styleMode: 'strict', manifestSha256: h },
    indexing: { verdict: 'pass', target: 'preview', expected: { target: 'preview', allowed: false,
      reason: 'Preview and non-Production deployments must stay noindex (0027-WebLaunchGate fail-safe default)' },
      buildContext: null, artifact: { archiveSha256: h, robots: { path: 'static/robots.txt', sha256: h,
        allowsRoot: false, blocksRoot: true, groups: 1 }, sitemap: null,
        pages: { count: 1, sha256: h }, staticPages: [], blockedHeaders: [] },
      checkedAt: '2026-12-14T12:00:00.000Z', failures: [] },
  };
  const { verdict, target, expected, artifact, failures } = receipt.indexing;
  return { receipt, expected: structuredClone({ workflow: receipt.workflow, source: receipt.source, input: receipt.input }),
    recomputed: structuredClone({ archive: receipt.archive, inventory: receipt.inventory, csp: receipt.csp,
      indexing: { verdict, target, expected, artifact, failures } }) };
}
function check(f, bytes = Buffer.from(JSON.stringify(f.receipt))) {
  return validateSealReceipt({ receiptBytes: bytes, expected: f.expected,
    subjects: { receiptSha256: hash(bytes), archiveSha256: h }, recomputed: f.recomputed });
}
test('accepts producer-shaped receipt against detached expectations and fresh evidence', () => {
  assert.equal(check(fixture()).source.pull, 139);
});
test('refuses mutated typed identity and evidence even when receipt digest is repinned', () => {
  const mutations = [
    (r) => { r.repositoryId = '1280786427'; }, (r) => { r.workflow.attempt = '2'; },
    (r) => { r.workflow.sha = 'c'.repeat(40); }, (r) => { r.source.pull = 140; },
    (r) => { r.source.ref = 'refs/heads/other'; }, (r) => { r.source.reviewStatusId++; },
    (r) => { r.input.jobId++; }, (r) => { r.archive.bytes++; },
    (r) => { r.inventory.sha256 = 'c'.repeat(64); }, (r) => { r.csp.styleMode = 'loose'; },
    (r) => { r.indexing.artifact.pages.count++; }, (r) => { r.indexing.expected.allowed = true; },
    (r) => { delete r.indexing.artifact.pages; }, (r) => { r.unknown = true; },
  ];
  for (const mutate of mutations) { const f = fixture(); mutate(f.receipt); assert.throws(() => check(f)); }
});
test('rejects detached subject mismatch and duplicate JSON keys', () => {
  const f = fixture(), raw = Buffer.from(JSON.stringify(f.receipt));
  assert.throws(() => validateSealReceipt({ receiptBytes: raw, expected: f.expected,
    subjects: { receiptSha256: 'f'.repeat(64), archiveSha256: h }, recomputed: f.recomputed }));
  assert.throws(() => validateSealReceipt({ receiptBytes: raw, expected: f.expected,
    subjects: { receiptSha256: hash(raw), archiveSha256: 'f'.repeat(64) }, recomputed: f.recomputed }));
  const duplicate = Buffer.from(raw.toString().replace('"target":"preview"', '"target":"preview","tar\\u0067et":"preview"'));
  assert.throws(() => check(f, duplicate));
});
test('rejects altered fresh evidence and invalid identifiers', () => {
  const f = fixture(); f.recomputed.indexing.verdict = 'fail'; assert.throws(() => check(f));
  const g = fixture(); g.receipt.workflow.runId = '01'; g.expected.workflow.runId = '01'; assert.throws(() => check(g));
  const n = fixture(); n.receipt.source.ref = 'refs/heads/a/../b'; n.expected.source.ref = n.receipt.source.ref; assert.throws(() => check(n));
});
test('bounds sealed archive and input ZIP envelope independently', () => {
  const f = fixture();
  f.receipt.archive.bytes = f.recomputed.archive.bytes = 2 ** 30;
  f.receipt.input.artifactBytes = f.expected.input.artifactBytes = 2 ** 30 + 2 ** 20;
  assert.equal(check(f).archive.bytes, 2 ** 30);
  f.receipt.archive.bytes = f.recomputed.archive.bytes = 2 ** 30 + 1;
  assert.throws(() => check(f));
  f.receipt.archive.bytes = f.recomputed.archive.bytes = 2 ** 30;
  f.receipt.input.artifactBytes = f.expected.input.artifactBytes = 2 ** 30 + 2 ** 20 + 1;
  assert.throws(() => check(f));
});
