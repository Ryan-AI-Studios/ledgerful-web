import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeReviewedPreviewDeployHandoff, requireReviewedPreviewDeployHandoff } from '../scripts/reviewed-preview-deploy-handoff.mjs';

const preflight = {
  verified: {
    workflow: { path: '.github/workflows/vercel-preview-reviewed.yml', ref: 'refs/heads/main', sha: 'a'.repeat(40), runId: '100', attempt: '2' },
    source: { pull: 21, sha: 'b'.repeat(40), ref: 'refs/heads/synthetic', reviewStatusId: 30 },
    archive: { name: 'site.tgz', sha256: 'c'.repeat(64), bytes: 40 },
  },
  sealedArtifact: { id: '50', sha256: 'd'.repeat(64), bytes: 60 },
};

test('the same independently verified identity produces one safe job output', () => {
  const encoded = encodeReviewedPreviewDeployHandoff(preflight);
  assert.match(encoded, /^[A-Za-z0-9_-]+$/);
  const current = structuredClone(preflight);
  current.verified.workflow = Object.fromEntries(Object.entries(current.verified.workflow).reverse());
  assert.doesNotThrow(() => requireReviewedPreviewDeployHandoff(encoded, current));
});

test('a different run, review, artifact or archive cannot use the earlier job output', () => {
  const encoded = encodeReviewedPreviewDeployHandoff(preflight);
  for (const [field, key, value] of [
    ['workflow', 'runId', '101'], ['workflow', 'attempt', '3'], ['workflow', 'sha', 'e'.repeat(40)],
    ['source', 'pull', 22], ['source', 'reviewStatusId', 31], ['source', 'sha', 'f'.repeat(40)],
    ['source', 'ref', 'refs/heads/other'], ['archive', 'sha256', 'a'.repeat(64)], ['archive', 'bytes', 41],
    ['sealedArtifact', 'id', '51'], ['sealedArtifact', 'sha256', 'a'.repeat(64)], ['sealedArtifact', 'bytes', 61],
  ]) {
    const current = structuredClone(preflight);
    const section = field === 'sealedArtifact' ? current.sealedArtifact : current.verified[field];
    section[key] = value;
    assert.throws(() => requireReviewedPreviewDeployHandoff(encoded, current), /differs/, `${field}.${key}`);
  }
});

test('bad job output or coordinates fail before the credentialed callback', () => {
  const encoded = encodeReviewedPreviewDeployHandoff(preflight);
  for (const value of [undefined, '', 'a'.repeat(5000), encoded + '\n', encoded + '=']) {
    assert.throws(() => requireReviewedPreviewDeployHandoff(value, preflight), /differs/);
  }
  const current = structuredClone(preflight);
  current.sealedArtifact.id = '0051';
  assert.throws(() => encodeReviewedPreviewDeployHandoff(current), /Invalid/);
});
