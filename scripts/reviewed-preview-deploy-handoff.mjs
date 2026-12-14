import { reviewedPreviewArtifactName } from './lib/reviewed-preview-artifact.mjs';
import { MAX_SEALED_ZIP_BYTES } from './sealed-preview-admission.mjs';

const schema = 'ledgerful-reviewed-preview-deploy-handoff-v1';
const maxOutputLength = 4096;
const digest = (value) => typeof value === 'string' && value.length === 64 && /^[0-9a-f]+$/.test(value);
const bytes = (value, limit) => Number.isSafeInteger(value) && value > 0 && value <= limit;
const artifactId = (value) => typeof value === 'string' && /^[1-9][0-9]*$/.test(value)
  && Number.isSafeInteger(Number(value)) && String(Number(value)) === value;

// This output travels only from a trusted preflight job to a dependent job in
// the same protected dispatch. It does not authenticate itself. The dependent
// job must obtain a fresh verified result independently before borrowing its
// package bytes; an operator input is never a substitute for this job output.
export function encodeReviewedPreviewDeployHandoff({ verified, sealedArtifact }) {
  const { workflow, source, archive } = verified ?? {};
  reviewedPreviewArtifactName(workflow, source);
  if (archive?.name !== 'site.tgz' || !digest(archive.sha256) || !bytes(archive.bytes, 2 ** 30)
      || !artifactId(sealedArtifact?.id) || !digest(sealedArtifact.sha256)
      || !bytes(sealedArtifact.bytes, MAX_SEALED_ZIP_BYTES)) {
    throw new Error('Invalid reviewed Preview deploy handoff identity');
  }
  const message = {
    schema,
    verified: {
      workflow: { path: workflow.path, ref: workflow.ref, sha: workflow.sha, runId: workflow.runId, attempt: workflow.attempt },
      source: { pull: source.pull, sha: source.sha, ref: source.ref, reviewStatusId: source.reviewStatusId },
      archive: { name: archive.name, sha256: archive.sha256, bytes: archive.bytes },
    },
    sealedArtifact: { id: sealedArtifact.id, sha256: sealedArtifact.sha256, bytes: sealedArtifact.bytes },
  };
  const encoded = Buffer.from(JSON.stringify(message)).toString('base64url');
  if (encoded.length > maxOutputLength) throw new Error('Reviewed Preview handoff exceeds output budget');
  return encoded;
}

export function requireReviewedPreviewDeployHandoff(encoded, current) {
  if (typeof encoded !== 'string' || encoded.length > maxOutputLength
      || encoded !== encodeReviewedPreviewDeployHandoff(current)) {
    throw new Error('Reviewed Preview now differs from the protected preflight output');
  }
}
