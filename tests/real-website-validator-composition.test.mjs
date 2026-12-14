import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { verifyRetainedSealedPreview } from '../scripts/verify-retained-sealed-preview.mjs';
import { runReviewedPreviewJobStep } from '../scripts/reviewed-preview-job-step.mjs';
import { previewConfigFixture } from './fixtures/reviewed-preview-config.mjs';
import { git, makeReviewedSourceCheckout } from './fixtures/reviewed-preview-source-checkout.mjs';

const checkout = fileURLToPath(new URL('..', import.meta.url));
const python = spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' }).stdout.trim();
const hash = (bytes, encoding = 'hex') => createHash('sha256').update(bytes).digest(encoding);

async function exerciseComposition({ configVersion = 3, alteredPublicAsset = false, alteredCsp = false, alteredRegistry = false } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'reviewed-preview-test-'));
  const frozen = path.join(root, 'producer');
  const output = path.join(frozen, '.vercel', 'output');
  const privateDirectory = path.join(root, 'private');
  const deployCheckout = path.join(root, 'deploy-checkout');
  const reviewedSourceCheckout = path.join(root, '.reviewed-preview-source');
  const run = (command, args) => {
    const result = spawnSync(command, args, { cwd: checkout, encoding: 'utf8', timeout: 15000 });
    assert.equal(result.status, 0, result.stderr || result.error?.message);
    return result.stdout;
  };
  try {
    const workflowSha = 'b'.repeat(40);
    for (const directory of [path.join(output, 'functions'), path.join(frozen, '.csp'), path.join(frozen, '_mapped'), privateDirectory, deployCheckout]) {
      mkdirSync(directory, { recursive: true });
    }
    const publicFiles = {
      'ledger/verifier.html': '<!doctype html><link rel="stylesheet" href="verifier.css"><script src="verifier.js"></script>',
      'ledger/verifier.css': 'body { margin: 0; }',
      'ledger/verifier.js': 'export {};',
      'error-500.css': 'body { color: black; }',
    };
    const sourceSha = makeReviewedSourceCheckout(reviewedSourceCheckout,
      { ...Object.fromEntries(Object.entries(publicFiles).map(([file, contents]) => [`public/${file}`, contents])),
        'src/lib/content/routes.ts': `export const indexableRoutes = ["/", ${alteredRegistry ? "" : '"/architecture",'} "/ledger"] as const;\nexport const excludedRoutes = [{route:"/ledger/[txId]",reason:"fixture"},{route:"/api/waitlist",reason:"fixture"},{route:"/docs/soc2-mapping",reason:"fixture"},{route:"/_global-error",reason:"fixture"},{route:"/_not-found",reason:"fixture"},{route:"/robots.txt",reason:"fixture"},{route:"/sitemap.xml",reason:"fixture"}] as const satisfies readonly ExcludedRoute[];\n` });
    const flight = `0:${JSON.stringify({ b: sourceSha })}\n`;
    const script = `self.__next_f.push(${JSON.stringify([1, flight])})`;
    const scriptHash = `sha256-${hash(script, 'base64')}`;
    const document = '<!doctype html><html><head><meta name="robots" content="noindex, nofollow, nocache">'
      + `<script>${script}</script></head><body>Fixture</body></html>`;
    const errorDocument = document + '<link rel="stylesheet" href="/error-500.css">';
    const put = (name, data) => {
      const file = path.join(frozen, name);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
    };
    const prefix = '.vercel/output';
    const routes = new Map([
      ['/', 'index'], ['/architecture', 'architecture'], ['/ledger', 'ledger'],
      ['/ledger/abcdefab-abcd-abcd-abcd-abcdefabcdef', 'ledger/abcdefab-abcd-abcd-abcd-abcdefabcdef'],
      ['/docs/soc2-mapping', 'docs/soc2-mapping'], ['/_global-error', '_global-error'],
    ]);
    const prerender = {
      type: 'Prerender', isDynamicRoute: false,
      expiration: false, group: 1, bypassToken: 'a'.repeat(32), allowQuery: [],
      allowHeader: ['host', 'x-matched-path', 'x-prerender-revalidate', 'x-prerender-revalidate-if-generated',
        'x-next-revalidated-tags', 'x-next-revalidate-tag-token'],
      experimentalBypassFor: [{ type: 'header', key: 'next-action' },
        { type: 'header', key: 'content-type', value: 'multipart/form-data;.*' }],
    };
    const runtime = { runtime: 'nodejs24.x', launcherType: 'Nodejs', handler: '___next_launcher.cjs' };
    for (const [route, stem] of routes) {
      const base = `${prefix}/functions/${stem}`;
      put(`${base}.prerender-fallback.html`, route === '/_global-error' ? errorDocument : document);
      put(`${base}.prerender-config.json`, {
        ...prerender,
        fallback: { type: 'FileFsRef', fsPath: `${path.posix.basename(stem)}.prerender-fallback.html`, mode: 33188 },
        initialHeaders: { 'content-type': 'text/html; charset=utf-8' },
        ...(route === '/_global-error' ? { initialStatus: 500 } : {}),
      });
      put(`${base}.func/.vc-config.json`, { ...runtime, operationType: 'ISR' });
    }
    for (const [stem, contentType, contents] of [
      ['robots.txt', 'text/plain', 'User-Agent: *\nDisallow: /\n'],
      ['sitemap.xml', 'application/xml', '<?xml version="1.0" encoding="UTF-8"?>'
        + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://www.ledgerful.dev</loc></url></urlset>'],
    ]) {
      const base = `${prefix}/functions/${stem}`;
      const basename = `${stem}.prerender-fallback.body`;
      put(`${prefix}/functions/${basename}`, contents);
      put(`${base}.prerender-config.json`, {
        ...prerender, fallback: { type: 'FileFsRef', fsPath: basename, mode: 33188, contentType },
        initialHeaders: { 'content-type': contentType, 'cache-control': 'public, max-age=0, must-revalidate' },
      });
      put(`${base}.func/.vc-config.json`, { ...runtime, operationType: 'API' });
    }
    for (const status of [404, 500]) {
      put(`${prefix}/static/${status}.html`, status === 500 ? errorDocument : document);
      put(`${prefix}/static/${status}.rsc.json`, '{}');
      put(`${prefix}/static/${status}.segments/_tree.segment.rsc.json`, '{}');
    }
    for (const [file, contents] of Object.entries(publicFiles)) {
      put(`${prefix}/static/${file}`, alteredPublicAsset && file === 'ledger/verifier.css'
        ? 'body { margin: 1px; }' : contents);
    }
    put(`${prefix}/static/_next/static/chunks/page.js`, 'export const fixture = "inert";');
    put(`${prefix}/static/_next/static/not-found.txt`, 'Not Found');
    for (const file of ['_buildManifest.js', '_ssgManifest.js']) {
      put(`${prefix}/static/_next/static/${sourceSha}/${file}`, 'export {};');
    }
    const config = previewConfigFixture(sourceSha, [...routes.keys()].filter((route) => route !== '/_global-error'));
    config.version = configVersion;
    for (const rule of config.routes) {
      if (rule.headers?.['Content-Security-Policy']) {
        rule.headers['Content-Security-Policy'] = `default-src 'self'; script-src 'self' '${scriptHash}'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`;
      }
    }
    if (alteredCsp) {
      for (const rule of config.routes) {
        if (rule.headers?.['Content-Security-Policy']) {
          rule.headers['Content-Security-Policy'] = rule.headers['Content-Security-Policy'].replace("frame-ancestors 'none'; ", '');
        }
      }
    }
    put(`${prefix}/config.json`, config);
    put('.csp/csp-script-hashes.json',
      Object.fromEntries([...routes.keys(), '/_not-found'].map((route) => [route, [scriptHash]])));
    const site = path.join(root, 'site.tgz');
    run(python, ['-I', '-B', '-S', '-c', `import sys,tarfile
with tarfile.open(sys.argv[1], 'w:gz') as f:
    for name in ('.vercel/output', '_mapped', '.csp'):
        f.add(sys.argv[2] + '/' + name, arcname=name)
`, site, frozen]);
    const archive = readFileSync(site);
    const archiveSha256 = hash(archive);
    const ixPath = path.join(root, 'indexing.json');
    run(process.execPath, ['scripts/verify-indexing-artifact.mjs', '--target', 'preview', '--output', output,
      '--record', ixPath, '--archive-sha256', archiveSha256]);
    const indexing = JSON.parse(readFileSync(ixPath, 'utf8'));
    const { collectInventory, inventoryDigest, sha256File } = await import(pathToFileURL(path.join(checkout, 'scripts/lib/deployment-manifest.mjs')).href);
    const inventory = collectInventory(frozen);
    const expected = {
      workflow: { path: '.github/workflows/vercel-preview-reviewed.yml', ref: 'refs/heads/main', sha: workflowSha, runId: '10', attempt: '1' },
      source: { pull: 139, sha: sourceSha, ref: 'refs/heads/fixture', reviewStatusId: 3 },
      input: { artifactId: '5', artifactBytes: 42, artifactSha256: 'a'.repeat(64), jobId: 6 },
    };
    const receipt = { schema: 'ledgerful-reviewed-preview-seal-v1', target: 'preview',
      repository: 'Ryan-AI-Studios/ledgerful-web', repositoryId: 1280786427, ...expected,
      archive: { name: 'site.tgz', bytes: archive.length, sha256: archiveSha256 },
      inventory: { fileCount: inventory.length, sha256: inventoryDigest(inventory) }, indexing,
      csp: { styleMode: 'strict', manifestSha256: sha256File(path.join(frozen, '.csp/csp-script-hashes.json')) } };
    const seal = path.join(root, 'reviewed-preview-seal.json');
    writeFileSync(seal, JSON.stringify(receipt));
    const zipPath = path.join(privateDirectory, 'verified.zip');
    run(python, ['-I', '-B', '-S', '-c', `import sys,zipfile
with zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_STORED) as f:
    f.write(sys.argv[2], 'site.tgz')
    f.write(sys.argv[3], 'reviewed-preview-seal.json')
`, zipPath, site, seal]);
    const repo = 'https://github.com/Ryan-AI-Studios/ledgerful-web';
    const signer = `${repo}/${expected.workflow.path}@refs/heads/main`;
    const verified = [{ verificationResult: {
      signature: { certificate: { issuer: 'https://token.actions.githubusercontent.com', subjectAlternativeName: signer,
        buildSignerURI: signer, buildSignerDigest: workflowSha, buildConfigURI: signer, buildConfigDigest: workflowSha,
        buildTrigger: 'workflow_dispatch', runnerEnvironment: 'github-hosted', sourceRepositoryURI: repo,
        sourceRepositoryIdentifier: '1280786427', sourceRepositoryOwnerIdentifier: '156494218', sourceRepositoryDigest: workflowSha,
        sourceRepositoryRef: 'refs/heads/main', runInvocationURI: `${repo}/actions/runs/10/attempts/1` } },
      statement: { _type: 'https://in-toto.io/Statement/v1', predicateType: 'https://slsa.dev/provenance/v1', subject: [
        { name: 'site.tgz', digest: { sha256: archiveSha256 } },
        { name: 'reviewed-preview-seal.json', digest: { sha256: hash(readFileSync(seal)) } },
      ] },
    } }];
    const zip = readFileSync(zipPath);
    const sealedArtifact = { id: '115', bytes: zip.length, sha256: hash(zip) };
    const admitted = { archive: receipt.archive, source: expected.source, workflow: expected.workflow };
    let custody;
    const args = { zipPath, privateDirectory, trustedCheckout: checkout, reviewedSourceCheckout, git, python,
      extractorSha256: 'caf369eb4c921f44a39834cc31d04dd9f4a0597727f22aa81a8fc3eb00bf1c9d',
      coordinates: { bytes: zip.length, sha256: hash(zip), runId: '10', attempt: '1' }, expected,
      verifyAttestation: async () => verified };
    if (configVersion !== 3 || alteredPublicAsset || alteredCsp || alteredRegistry) {
      await assert.rejects(verifyRetainedSealedPreview({ ...args,
        useVerifiedPackage() { assert.fail('rejected package reached retention'); },
      }), /Trusted package verifier failed: reviewed-preview-package\.mjs/);
      assert.equal(existsSync(path.join(deployCheckout, 'build-raw')), false);
      return;
    }
    const admitFixture = async (_env, useVerifiedPackage) => ({
      sealedArtifact,
      verified: await verifyRetainedSealedPreview({ ...args,
        useVerifiedPackage: useVerifiedPackage && (async (verified, held) => {
          assert.deepEqual(verified, admitted);
          assert.equal(hash(readFileSync(held.archive)), archiveSha256);
          assert.equal(inventoryDigest(collectInventory(held.frozen)), receipt.inventory.sha256);
          custody = held;
          await useVerifiedPackage({ verified, sealedArtifact }, held);
        }),
      }),
    });
    const stepEnv = { GITHUB_OUTPUT: path.join(root, 'step-output'), GITHUB_ENV: path.join(root, 'runner-env'),
      PREVIEW_TRUSTED_CHECKOUT: deployCheckout, RUNNER_TEMP: root };
    await runReviewedPreviewJobStep('preflight', stepEnv, admitFixture);
    const emitted = readFileSync(stepEnv.GITHUB_OUTPUT, 'utf8');
    assert.match(emitted, /^handoff=[A-Za-z0-9_-]+\n$/);
    await assert.rejects(runReviewedPreviewJobStep('prepare', { ...stepEnv, PREVIEW_PREFLIGHT_HANDOFF: 'wrong' }, admitFixture), /differs/);
    assert.equal(existsSync(path.join(deployCheckout, 'build-raw')), false);
    assert.equal(existsSync(stepEnv.GITHUB_ENV), false);
    await runReviewedPreviewJobStep('prepare', { ...stepEnv, PREVIEW_PREFLIGHT_HANDOFF: emitted.slice(8).trim() }, admitFixture);
    assert.ok(custody);
    assert.equal(existsSync(custody.archive), false);
    assert.equal(existsSync(custody.frozen), false);
    const staged = Object.fromEntries(readFileSync(stepEnv.GITHUB_ENV, 'utf8').trim().split('\n')
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
    assert.equal(staged.ARCHIVE_SHA256, archiveSha256);
    assert.equal(staged.SOURCE_SHA, expected.source.sha);
    assert.equal(staged.SOURCE_REF, expected.source.ref);
    assert.equal(hash(readFileSync(path.join(deployCheckout, 'build-raw', 'site.tgz'))), archiveSha256);
    assert.equal(inventoryDigest(collectInventory(staged.DEPLOY_DIR)), receipt.inventory.sha256);

    await assert.rejects(verifyRetainedSealedPreview({ ...args,
      coordinates: { ...args.coordinates, sha256: '0'.repeat(64) },
      useVerifiedPackage() { assert.fail('invalid input exposed private bytes'); },
    }), /differs from provider coordinates/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('current frozen layout passes the trusted validators and synthetic attestation', async () => {
  await exerciseComposition();
});

test('attested fixture with unsupported config version is rejected by static preflight', async () => {
  await exerciseComposition({ configVersion: 4 });
});

test('attested fixture with a public asset differing from the reviewed source cannot be retained', async () => {
  await exerciseComposition({ alteredPublicAsset: true });
});

test('altered CSP cannot pass static preflight', async () => {
  await exerciseComposition({ alteredCsp: true });
});

test('source route roster mismatch cannot pass static preflight', async () => {
  await exerciseComposition({ alteredRegistry: true });
});

test('both reviewed consumer jobs bind a data-only source before package admission and Vercel access', () => {
  const workflow = readFileSync(new URL('../.github/workflows/deploy-prebuilt.yml', import.meta.url), 'utf8');
  const [preflight, deploy] = workflow.split('\n  deploy:\n');
  for (const [job, mode] of [[preflight, 'preflight'], [deploy, 'prepare']]) {
    const pin = job.indexOf('[[ "$REVIEWED_SOURCE_SHA" =~ ^[0-9a-f]{40}$ ]]');
    const sparseCheckout = job.indexOf('path: .reviewed-preview-source');
    const admission = job.indexOf(`node scripts/reviewed-preview-job-step.mjs ${mode}`);
    assert.ok(pin >= 0 && pin < sparseCheckout && sparseCheckout < admission);
    assert.match(job.slice(sparseCheckout, admission),
      /sparse-checkout: \|\s+\/public\/\s+\/src\/lib\/content\/routes\.ts\s+sparse-checkout-cone-mode: false\s+persist-credentials: false/);
    const credentials = job.indexOf('secrets.VERCEL_TOKEN');
    assert.ok(credentials === -1 || credentials > admission);
  }
});
