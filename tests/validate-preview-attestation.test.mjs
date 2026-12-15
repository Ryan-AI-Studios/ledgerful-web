import assert from 'node:assert/strict';
import test from 'node:test';
import { requirePreviewAttestation } from '../scripts/validate-preview-attestation.mjs';

const expected = {
  runId: '49187307601', attempt: '1',
  workflowSha: 'ddca944ca7918eb3a70fcf0f43e8bdbb5b0f5511',
  archiveSha256: 'a'.repeat(64), receiptSha256: 'b'.repeat(64),
};
const repo = 'https://github.com/Ryan-AI-Studios/ledgerful-web';
const signer = `${repo}/.github/workflows/vercel-preview-reviewed.yml@refs/heads/main`;

function result() {
  return { verificationResult: {
    signature: { certificate: {
      issuer: 'https://token.actions.githubusercontent.com',
      subjectAlternativeName: signer, buildSignerURI: signer, buildSignerDigest: expected.workflowSha,
      buildConfigURI: signer, buildConfigDigest: expected.workflowSha, buildTrigger: 'workflow_dispatch',
      runnerEnvironment: 'github-hosted', sourceRepositoryURI: repo,
      sourceRepositoryIdentifier: '1280786427', sourceRepositoryOwnerIdentifier: '156494218',
      sourceRepositoryDigest: expected.workflowSha, sourceRepositoryRef: 'refs/heads/main',
      runInvocationURI: `${repo}/actions/runs/49187307601/attempts/1`,
    } },
    statement: {
      _type: 'https://in-toto.io/Statement/v1', predicateType: 'https://slsa.dev/provenance/v1',
      subject: [
        { name: 'site.tgz', digest: { sha256: expected.archiveSha256 } },
        { name: 'reviewed-preview-seal.json', digest: { sha256: expected.receiptSha256 } },
      ],
      predicate: { runDetails: { metadata: { invocationId: `${repo}/actions/runs/49187307601/attempts/1` } } },
    },
  } };
}

test('accepts one verified statement containing both matching subjects', () => {
  const entry = result();
  entry.verificationResult.statement.subject.reverse();
  assert.doesNotThrow(() => requirePreviewAttestation([null, entry], expected));
});

test('rejects changed or missing certificate claims even with the expected predicate run', () => {
  for (const field of Object.keys(result().verificationResult.signature.certificate)) {
    const wrong = result();
    delete wrong.verificationResult.signature.certificate[field];
    assert.throws(() => requirePreviewAttestation([wrong], expected), /both Preview subjects/, field);
  }
  for (const invocation of [
    `${repo}/actions/runs/49187307601/attempts/2`,
    `${repo}/actions/runs/49187307602/attempts/1`,
  ]) {
    const wrong = result();
    wrong.verificationResult.signature.certificate.runInvocationURI = invocation;
    assert.throws(() => requirePreviewAttestation([wrong], expected), /expected protected run attempt/);
  }
});

test('rejects split, duplicate, extra or modified subjects', () => {
  const complete = result();
  const right = result();
  right.verificationResult.statement.subject.shift();
  const left = result();
  left.verificationResult.statement.subject.pop();
  const [archive, seal] = complete.verificationResult.statement.subject;
  assert.throws(() => requirePreviewAttestation([right, left], expected), /both Preview subjects/);
  for (const subjects of [[archive, archive], [archive, seal, seal],
    [{ ...archive, digest: { sha256: expected.receiptSha256 } }, seal], [null, seal]]) {
    const wrong = result();
    wrong.verificationResult.statement.subject = subjects;
    assert.throws(() => requirePreviewAttestation([wrong], expected), /both Preview subjects/);
  }
});

test('rejects malformed pins, non-provenance statements and unverified JSON', () => {
  for (const patch of [{ runId: 1 }, { attempt: '01' }, { runId: '9007199254740992' },
    { workflowSha: 'a'.repeat(40) + '\n' }, { archiveSha256: 'B'.repeat(64) }]) {
    assert.throws(() => requirePreviewAttestation([result()], { ...expected, ...patch }), /Invalid expected/);
  }
  const wrong = result();
  wrong.verificationResult.statement.predicateType = 'https://example.invalid/statement';
  assert.throws(() => requirePreviewAttestation([wrong], expected), /both Preview subjects/);
  assert.throws(() => requirePreviewAttestation([result().verificationResult], expected), /both Preview subjects/);
});
