const repository = 'Ryan-AI-Studios/ledgerful-web';
const repositoryUrl = `https://github.com/${repository}`;
const workflowUrl = `${repositoryUrl}/.github/workflows/vercel-preview-reviewed.yml@refs/heads/main`;

const digest = (value, bytes) => typeof value === 'string'
  && value.length === 2 * bytes && /^[0-9a-f]+$/.test(value);
const id = (value) => typeof value === 'string' && /^[1-9][0-9]*$/.test(value)
  && Number.isSafeInteger(Number(value)) && String(Number(value)) === value;

// Use only JSON from an exit-zero `gh attestation verify` for the exact
// receipt bytes. Both expected member digests must come from the extracted
// bytes, with run and attempt pinned by authenticated GitHub readback.
export function requirePreviewAttestation(verified, { runId, attempt, workflowSha, archiveSha256, receiptSha256 }) {
  if (!id(runId) || !id(attempt) || !digest(workflowSha, 20)
      || !digest(archiveSha256, 32) || !digest(receiptSha256, 32) || !Array.isArray(verified)) {
    throw new Error('Invalid expected Preview attestation identity');
  }
  const expectedClaims = {
    issuer: 'https://token.actions.githubusercontent.com',
    subjectAlternativeName: workflowUrl,
    buildSignerURI: workflowUrl,
    buildSignerDigest: workflowSha,
    buildConfigURI: workflowUrl,
    buildConfigDigest: workflowSha,
    buildTrigger: 'workflow_dispatch',
    runnerEnvironment: 'github-hosted',
    sourceRepositoryURI: repositoryUrl,
    sourceRepositoryIdentifier: '1280786427',
    sourceRepositoryOwnerIdentifier: '156494218',
    sourceRepositoryDigest: workflowSha,
    sourceRepositoryRef: 'refs/heads/main',
    runInvocationURI: `${repositoryUrl}/actions/runs/${runId}/attempts/${attempt}`,
  };
  const expectedSubjects = new Map([
    ['site.tgz', archiveSha256],
    ['reviewed-preview-seal.json', receiptSha256],
  ]);
  for (const entry of verified) {
    const result = entry?.verificationResult;
    const certificate = result?.signature?.certificate;
    const statement = result?.statement;
    if (!certificate || !Object.entries(expectedClaims).every(([key, value]) => certificate[key] === value)
        || statement?._type !== 'https://in-toto.io/Statement/v1'
        || statement.predicateType !== 'https://slsa.dev/provenance/v1'
        || !Array.isArray(statement.subject) || statement.subject.length !== expectedSubjects.size) continue;
    const subjectNames = new Set(statement.subject.map((subject) => subject?.name));
    const matches = statement.subject.every((subject) => expectedSubjects.has(subject?.name)
      && subject.digest?.sha256 === expectedSubjects.get(subject.name));
    if (subjectNames.size === expectedSubjects.size && matches) return;
  }
  throw new Error('No verified attestation binds both Preview subjects to the expected protected run attempt');
}
