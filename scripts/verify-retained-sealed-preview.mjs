import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, writeSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { requirePreviewAttestation } from './validate-preview-attestation.mjs';
import { validateSealReceipt } from './validate-seal-receipt.mjs';

const MAX_ZIP = 2 ** 30 + 2 ** 20;
const localExtractor = fileURLToPath(new URL('./extract-deployment-artifact.py', import.meta.url));
const sha = (s) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s) && s.length === 64;

function hashFile(file, max, copy) {
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  let out;
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size <= 0 || st.size > max) throw Error('Unbounded retained file');
    if (copy) out = openSync(copy, 'wx', 0o600);
    const hash = createHash('sha256'), buf = Buffer.alloc(1024 * 1024);
    let count = 0, n;
    while ((n = readSync(fd, buf, 0, buf.length, null)) !== 0) {
      count += n; if (count > max) throw Error('Retained file exceeds bound');
      hash.update(buf.subarray(0, n));
      if (out !== undefined) { let p = 0; while (p < n) { const w = writeSync(out, buf, p, n - p); if (!w) throw Error('Short copy'); p += w; } }
    }
    if (count !== st.size) throw Error('Retained file changed size');
    return { bytes: count, sha256: hash.digest('hex') };
  } finally { closeSync(fd); if (out !== undefined) closeSync(out); }
}

function run(executable, args, cwd, deployDir) {
  const env = { GIT_CONFIG_NOSYSTEM: '1' };
  for (const name of ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR']) {
    if (process.env[name] !== undefined) env[name] = process.env[name];
  }
  if (deployDir !== undefined) env.DEPLOY_DIR = deployDir;
  // Comparing 21,000 files takes 30 to 120 seconds, depending on the hosted machine.
  const result = spawnSync(executable, args, { cwd, env, timeout: 300000, maxBuffer: 1024 * 1024, encoding: 'utf8', windowsHide: true });
  if (result.error || result.status !== 0) throw Error(`Trusted package verifier failed: ${path.basename(args.find((arg) => /\.(?:mjs|py)$/.test(arg)) ?? executable)}`);
  return result.stdout;
}

function requireReviewedPublicRoot(git, checkout, trustedCheckout, expectedSource) {
  const publicRoot = path.join(checkout, "public");
  if (path.resolve(checkout) === path.resolve(trustedCheckout) ||
      typeof expectedSource !== "string" || !/^[0-9a-f]{40}$/.test(expectedSource)) {
    throw Error("Expected an independent reviewed source checkout and exact SHA");
  }
  try {
    if (!lstatSync(checkout).isDirectory() || !lstatSync(publicRoot).isDirectory()) {
      throw Error("Expected real checkout and public directories");
    }
    const control = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-C", checkout];
    const top = run(git, [...control, "rev-parse", "--show-toplevel"], trustedCheckout).trim();
    if (top === "" || path.resolve(top) !== path.resolve(checkout)) {
      throw Error("Reviewed source repository root differs");
    }
    const head = run(git, [...control, "rev-parse", "--verify", "HEAD"], trustedCheckout).trim();
    if (head !== expectedSource) throw Error("Reviewed source checkout differs");
    const changes = run(git, [...control, "status", "--porcelain=v1", "--untracked-files=all",
      "--ignored=matching", "--", "public"], trustedCheckout);
    if (changes !== "") throw Error("Reviewed public workspace differs");
  } catch {
    throw Error("Expected a clean public directory in the exact reviewed source checkout");
  }
  return publicRoot;
}

function extractReviewedRoutes(git, checkout, trustedCheckout, sourceSha, destination) {
  const control = ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-C', checkout];
  const route = 'src/lib/content/routes.ts';
  const entry = run(git, [...control, 'ls-tree', sourceSha, '--', route], trustedCheckout).trim();
  if (!/^100(644|755) blob [0-9a-f]{40}\tsrc\/lib\/content\/routes\.ts$/.test(entry)) {
    throw Error('Reviewed route registry must be a regular Git blob');
  }
  const object = `${sourceSha}:${route}`;
  const sizeText = run(git, [...control, 'cat-file', '-s', object], trustedCheckout).trim();
  if (!/^[1-9][0-9]{0,5}$/.test(sizeText) || Number(sizeText) > 128 * 1024) {
    throw Error('Reviewed route registry exceeds its byte limit');
  }
  const env = { GIT_CONFIG_NOSYSTEM: '1' };
  for (const name of ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR']) {
    if (process.env[name] !== undefined) env[name] = process.env[name];
  }
  const blob = spawnSync(git, [...control, 'cat-file', 'blob', object], {
    cwd: trustedCheckout, env, timeout: 120000, maxBuffer: 128 * 1024 + 1, windowsHide: true,
  });
  if (blob.error || blob.status !== 0 || !Buffer.isBuffer(blob.stdout) || blob.stdout.length !== Number(sizeText)) {
    throw Error('Reviewed route registry read failed');
  }
  const fd = openSync(destination, 'wx', 0o600);
  try { let offset = 0; while (offset < blob.stdout.length) {
    const written = writeSync(fd, blob.stdout, offset, blob.stdout.length - offset);
    if (!written) throw Error('Reviewed route registry write failed');
    offset += written;
  } } finally { closeSync(fd); }
}

/** Caller authenticates immutable checkout, coordinates, private directory,
 * Git and Python executables and callback's exit-zero gh output, and holds custody until
 * return. This already-loaded composition module and sibling imports, plus Node
 * and Python, must come from a caller-verified protected source closure/runtime;
 * loaded code cannot authenticate itself. Production must co-locate these files
 * in that protected checkout. `onVerifiedPackage`, when supplied, belongs to
 * that same trusted caller. It borrows the package paths until it returns.
 * This function contacts no providers or deploys. */
export async function verifyRetainedSealedPreview({ zipPath, privateDirectory, trustedCheckout, reviewedSourceCheckout,
  git, python, extractorSha256, coordinates, expected, verifyAttestation, onVerifiedPackage }) {
  if (![zipPath, privateDirectory, trustedCheckout, reviewedSourceCheckout, git, python].every((p) => typeof p === 'string' && path.isAbsolute(p)) ||
      path.dirname(zipPath) !== privateDirectory || typeof verifyAttestation !== 'function' ||
      (onVerifiedPackage !== undefined && typeof onVerifiedPackage !== 'function') ||
      !coordinates || !Number.isSafeInteger(coordinates.bytes) || coordinates.bytes <= 0 || coordinates.bytes > MAX_ZIP ||
      !sha(coordinates.sha256) || !sha(extractorSha256)) throw Error('Invalid retained package inputs');
  const pinned = structuredClone({ coordinates, expected });
  if (!pinned.expected?.workflow || pinned.coordinates.runId !== pinned.expected.workflow.runId ||
      pinned.coordinates.attempt !== pinned.expected.workflow.attempt) throw Error('Artifact coordinates differ from expected attempt');
  const publicRoot = requireReviewedPublicRoot(git, reviewedSourceCheckout, trustedCheckout, pinned.expected.source?.sha);
  const workspace = mkdtempSync(path.join(privateDirectory, 'verify-sealed-'));
  try {
    const copy = path.join(workspace, 'retained.zip'), extractor = path.join(workspace, 'extract-deployment-artifact.py');
    const raw = path.join(workspace, 'raw'), frozen = path.join(workspace, 'frozen');
    const routes = path.join(workspace, 'reviewed-routes.ts');
    extractReviewedRoutes(git, reviewedSourceCheckout, trustedCheckout, pinned.expected.source.sha, routes);
    if (hashFile(localExtractor, 1024 * 1024, extractor).sha256 !== extractorSha256) throw Error('ZIP extractor differs from independent pin');
    const zip = hashFile(zipPath, MAX_ZIP, copy);
    if (zip.bytes !== pinned.coordinates.bytes || zip.sha256 !== pinned.coordinates.sha256) throw Error('Retained ZIP differs from provider coordinates');
    run(python, ['-I', '-B', '-S', extractor, '--sealed-preview', copy, raw], trustedCheckout);
    const archive = path.join(raw, 'site.tgz'), receipt = path.join(raw, 'reviewed-preview-seal.json');
    const a = hashFile(archive, 2 ** 30), r = hashFile(receipt, 2 ** 20);
    const verified = await verifyAttestation({ receiptPath: receipt, archivePath: archive });
    requirePreviewAttestation(verified, { runId: pinned.expected.workflow.runId, attempt: pinned.expected.workflow.attempt,
      workflowSha: pinned.expected.workflow.sha, archiveSha256: a.sha256, receiptSha256: r.sha256 });
    if (hashFile(archive, 2 ** 30).sha256 !== a.sha256 || hashFile(receipt, 2 ** 20).sha256 !== r.sha256) throw Error('Subject changed during attestation');
    run(python, ['-I', '-B', '-S', path.join(trustedCheckout, 'scripts/extract-deployment-archive.py'), '--reviewed-preview', archive, frozen], trustedCheckout);
    for (const p of ['_mapped', '.csp/csp-script-hashes.json', '.vercel/output/config.json']) lstatSync(path.join(frozen, p));
    run(process.execPath, [path.join(trustedCheckout, 'scripts/lib/reviewed-preview-package.mjs'),
      frozen, pinned.expected.source.sha, publicRoot, routes], trustedCheckout);
    run(python, ['-I', '-B', '-S', path.join(trustedCheckout, 'scripts/verify-vercel-file-maps.py'), '--reviewed-preview'], trustedCheckout, frozen);
    run(process.execPath, [path.join(trustedCheckout, 'scripts/check-csp-output.mjs'), '--root', frozen, '--style-mode', 'strict'], trustedCheckout);
    const manifest = await import(pathToFileURL(path.join(trustedCheckout, 'scripts/lib/deployment-manifest.mjs')).href);
    const indexing = await import(pathToFileURL(path.join(trustedCheckout, 'scripts/lib/indexing-artifact.mjs')).href);
    const policy = await import(pathToFileURL(path.join(trustedCheckout, 'src/lib/indexing-policy.mjs')).href);
    const inventory = manifest.collectInventory(frozen), result = await indexing.verifyIndexingArtifact({ output: path.join(frozen, '.vercel/output'), target: 'preview' });
    const evidence = { archive: { name: 'site.tgz', ...a }, inventory: { fileCount: inventory.length, sha256: manifest.inventoryDigest(inventory) },
      csp: { styleMode: 'strict', manifestSha256: manifest.sha256File(path.join(frozen, '.csp/csp-script-hashes.json')) },
      indexing: { verdict: result.ok ? 'pass' : 'fail', target: 'preview', expected: policy.expectedIndexingPolicy('preview'),
        artifact: { archiveSha256: a.sha256, ...result.evidence.artifact }, failures: result.failures } };
    const receiptBytes = readFileSync(receipt);
    const verifiedPackage = validateSealReceipt({ receiptBytes, expected: pinned.expected,
      subjects: { archiveSha256: a.sha256, receiptSha256: r.sha256 }, recomputed: evidence });
    if (onVerifiedPackage) {
      await onVerifiedPackage(structuredClone(verifiedPackage), Object.freeze({ archive, frozen }));
    }
    return verifiedPackage;
  } finally { rmSync(workspace, { recursive: true, force: true }); }
}
