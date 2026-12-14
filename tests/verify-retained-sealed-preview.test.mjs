import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { verifyRetainedSealedPreview } from '../scripts/verify-retained-sealed-preview.mjs';
import { git, makeReviewedSourceCheckout } from './fixtures/reviewed-preview-source-checkout.mjs';

const hash = (v) => createHash('sha256').update(v).digest('hex');
const py = spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' }).stdout.trim();
const sha = 'b'.repeat(40), h = 'a'.repeat(64);
function setup(routeContents) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'seal-compose-')), checkout = path.join(root, 'checkout'), priv = path.join(root, 'private');
  for (const p of ['scripts/lib', 'src/lib']) mkdirSync(path.join(checkout, p), { recursive: true });
  mkdirSync(priv);
  const put = (p, text) => writeFileSync(path.join(checkout, p), text);
  const reviewedSourceCheckout = path.join(checkout, '.reviewed-preview-source');
  const sourceSha = makeReviewedSourceCheckout(reviewedSourceCheckout, { 'public/fixture.txt': 'reviewed bytes',
    ...(routeContents !== undefined ? { 'src/lib/content/routes.ts': routeContents } : {}) });
  const archive = Buffer.from('fabricated archive');
  const expected = { workflow: { path: '.github/workflows/vercel-preview-reviewed.yml', ref: 'refs/heads/main', sha, runId: '10', attempt: '1' },
    source: { pull: 139, sha: sourceSha, ref: 'refs/heads/topic', reviewStatusId: 3 },
    input: { artifactId: '5', artifactBytes: 42, artifactSha256: h, jobId: 6 } };
  const ixExpected = { target: 'preview', allowed: false, reason: 'Preview and non-Production deployments must stay noindex (0027-WebLaunchGate fail-safe default)' };
  const artifact = { archiveSha256: hash(archive), robots: { path: 'static/robots.txt', sha256: h, allowsRoot: false, blocksRoot: true, groups: 1 },
    sitemap: null, pages: { count: 1, sha256: h }, staticPages: [], blockedHeaders: [] };
  const receipt = { schema: 'ledgerful-reviewed-preview-seal-v1', target: 'preview', repository: 'Ryan-AI-Studios/ledgerful-web', repositoryId: 1280786427,
    ...expected, archive: { name: 'site.tgz', bytes: archive.length, sha256: hash(archive) }, inventory: { fileCount: 1, sha256: h },
    csp: { styleMode: 'strict', manifestSha256: h }, indexing: { verdict: 'pass', target: 'preview', expected: ixExpected,
      buildContext: null, artifact, checkedAt: '2026-12-14T12:00:00.000Z', failures: [] } };
  const receiptBytes = Buffer.from(JSON.stringify(receipt));
  put('scripts/extract-deployment-archive.py', `import sys,pathlib\nr=pathlib.Path(sys.argv[-1])\nfor p in ['_mapped','.csp','.vercel/output']:(r/p).mkdir(parents=True,exist_ok=True)\n(r/'.csp/csp-script-hashes.json').write_text('{}')\n(r/'.vercel/output/config.json').write_text('{}')\n`);
  put('scripts/lib/reviewed-preview-package.mjs', '');
  put('scripts/verify-vercel-file-maps.py', 'import sys\nassert sys.argv[1:] == ["--reviewed-preview"]\n'); put('scripts/check-csp-output.mjs', '');
  put('scripts/lib/deployment-manifest.mjs', `export const collectInventory=()=>[{}]; export const inventoryDigest=()=>${JSON.stringify(h)}; export const sha256File=()=>${JSON.stringify(h)};`);
  put('scripts/lib/indexing-artifact.mjs', `export async function verifyIndexingArtifact(){return ${JSON.stringify({ ok: true, failures: [], evidence: { artifact: { ...artifact, archiveSha256: undefined } } })}}`);
  put('src/lib/indexing-policy.mjs', `export const expectedIndexingPolicy=()=>(${JSON.stringify(ixExpected)});`);
  const zip = path.join(priv, 'retained.zip');
  const builder = "import sys,zipfile\nwith zipfile.ZipFile(sys.argv[1],'w',zipfile.ZIP_DEFLATED) as z:\n z.writestr('site.tgz',bytes.fromhex(sys.argv[2]))\n z.writestr('reviewed-preview-seal.json',bytes.fromhex(sys.argv[3]))";
  assert.equal(spawnSync(py, ['-c', builder, zip, archive.toString('hex'), receiptBytes.toString('hex')]).status, 0);
  const repo = 'https://github.com/Ryan-AI-Studios/ledgerful-web', signer = `${repo}/.github/workflows/vercel-preview-reviewed.yml@refs/heads/main`;
  const cert = { issuer: 'https://token.actions.githubusercontent.com', subjectAlternativeName: signer, buildSignerURI: signer, buildSignerDigest: sha,
    buildConfigURI: signer, buildConfigDigest: sha, buildTrigger: 'workflow_dispatch', runnerEnvironment: 'github-hosted', sourceRepositoryURI: repo,
    sourceRepositoryIdentifier: '1280786427', sourceRepositoryOwnerIdentifier: '156494218', sourceRepositoryDigest: sha, sourceRepositoryRef: 'refs/heads/main',
    runInvocationURI: `${repo}/actions/runs/10/attempts/1` };
  const verified = [{ verificationResult: { signature: { certificate: cert }, statement: { _type: 'https://in-toto.io/Statement/v1',
    predicateType: 'https://slsa.dev/provenance/v1', subject: [{ name: 'site.tgz', digest: { sha256: hash(archive) } },
      { name: 'reviewed-preview-seal.json', digest: { sha256: hash(receiptBytes) } }] } } }];
  const bytes = readFileSync(zip);
  const extractorSha256 = hash(readFileSync(new URL('../scripts/extract-deployment-artifact.py', import.meta.url)));
  return { root, put, args: { zipPath: zip, privateDirectory: priv, trustedCheckout: checkout, reviewedSourceCheckout, git, python: py, extractorSha256,
    coordinates: { bytes: bytes.length, sha256: hash(bytes), runId: '10', attempt: '1' }, expected, verifyAttestation: async () => verified } };
}
test('fabricated integration runs exact ZIP and attestation with fixture verifier checkout', async () => {
  const f = setup();
  try {
    const argumentsFile = path.join(f.root, 'static-arguments.json');
    f.put('scripts/lib/reviewed-preview-package.mjs',
      `import { writeFileSync, readFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(argumentsFile)},
        JSON.stringify([...process.argv.slice(2), readFileSync(process.argv[5], 'utf8')]));`);
    assert.equal((await verifyRetainedSealedPreview(f.args)).source.pull, 139);
    const [frozen, sha, publicRoot, registry, contents] = JSON.parse(readFileSync(argumentsFile, 'utf8'));
    assert.ok(path.isAbsolute(frozen));
    assert.equal(sha, f.args.expected.source.sha);
    assert.equal(publicRoot, path.join(f.args.reviewedSourceCheckout, 'public'));
    assert.ok(path.isAbsolute(registry));
    assert.equal(contents, 'export const indexableRoutes = [];\n');
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

for (const mode of ['missing checkout', 'missing public', 'wrong repository root', 'wrong SHA', 'modified public']) {
  test(`source custody rejects ${mode} before attestation or retention`, async () => {
    const f = setup();
    try {
      const publicRoot = path.join(f.args.reviewedSourceCheckout, 'public');
      if (mode === 'missing checkout') renameSync(f.args.reviewedSourceCheckout, path.join(f.root, 'moved-checkout'));
      if (mode === 'missing public') renameSync(publicRoot, path.join(f.root, 'moved-public'));
      if (mode === 'wrong repository root') {
        f.args.reviewedSourceCheckout = path.join(f.args.reviewedSourceCheckout, 'nested');
        mkdirSync(path.join(f.args.reviewedSourceCheckout, 'public'), { recursive: true });
      }
      if (mode === 'wrong SHA') f.args.expected.source.sha = 'c'.repeat(40);
      if (mode === 'modified public') writeFileSync(path.join(publicRoot, 'fixture.txt'), 'changed fixture');
      await assert.rejects(verifyRetainedSealedPreview({ ...f.args,
        verifyAttestation() { assert.fail('wrong source reached attestation'); },
        useVerifiedPackage() { assert.fail('wrong source reached retention'); },
      }), /Expected a clean public directory in the exact reviewed source checkout/);
    } finally { rmSync(f.root, { recursive: true, force: true }); }
  });
}
for (const [label, contents] of [['empty', ''], ['oversized', 'a'.repeat(128 * 1024 + 1)]]) {
  test(`reviewed route registry rejects ${label} Git blob before attestation`, async () => {
    const f = setup(contents);
    try {
      await assert.rejects(verifyRetainedSealedPreview({ ...f.args,
        verifyAttestation() { assert.fail('invalid registry reached attestation'); },
        useVerifiedPackage() { assert.fail('invalid registry reached retention'); },
      }), /route registry exceeds its byte limit/);
    } finally { rmSync(f.root, { recursive: true, force: true }); }
  });
}
test('static preflight failure stops before later verifiers and package retention', async () => {
  const f = setup();
  try {
    const marker = path.join(f.root, 'later-verifier-ran');
    const mark = `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(marker)}, 'entered');`;
    f.put('scripts/lib/reviewed-preview-package.mjs', 'process.exitCode = 1;');
    f.put('scripts/verify-vercel-file-maps.py', `from pathlib import Path; Path(${JSON.stringify(marker)}).touch()`);
    for (const script of ['scripts/check-csp-output.mjs', 'scripts/lib/deployment-manifest.mjs',
      'scripts/lib/indexing-artifact.mjs']) {
      f.put(script, mark);
    }
    await assert.rejects(verifyRetainedSealedPreview({ ...f.args,
      useVerifiedPackage() { assert.fail('preflight exposed retained bytes'); },
    }), /Trusted package verifier failed: reviewed-preview-package\.mjs/);
    assert.equal(existsSync(marker), false);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});
test('wrong retained ZIP digest refuses before attestation', async () => {
  const f = setup(); try { f.args.coordinates.sha256 = 'f'.repeat(64); f.args.verifyAttestation = () => { throw Error('unexpected'); };
    await assert.rejects(verifyRetainedSealedPreview(f.args), /ZIP differs/); }
  finally { rmSync(f.root, { recursive: true, force: true }); }
});
test('refuses coordinates from a different attempt', async () => {
  const f = setup(); try { f.args.coordinates.attempt = '2';
    await assert.rejects(verifyRetainedSealedPreview(f.args), /expected attempt/); }
  finally { rmSync(f.root, { recursive: true, force: true }); }
});
test('wrong extractor pin refuses before parser and callback', async () => {
  const f = setup(); try { f.args.extractorSha256 = 'f'.repeat(64);
    f.args.verifyAttestation = () => { throw Error('unexpected callback'); };
    await assert.rejects(verifyRetainedSealedPreview(f.args), /extractor differs/); }
  finally { rmSync(f.root, { recursive: true, force: true }); }
});
