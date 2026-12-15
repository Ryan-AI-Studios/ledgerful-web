// The protected caller pins this module, its imports, the control checkout and
// runtimes. This draft resolves the baseline helpers from the exact #143 checkout.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { repository } from './lib/deployment-target.mjs';
import { resolveReviewedPreviewArtifact } from './lib/reviewed-preview-artifact.mjs';
import {
  resolveReviewedPreviewSource, reviewedPreviewRepositoryId, reviewedPreviewWorkflowPath,
} from './lib/reviewed-preview-source.mjs';
import { admitSealedPreview, MAX_SEALED_ZIP_BYTES } from './sealed-preview-admission.mjs';
import { verifyRetainedSealedPreview } from './verify-retained-sealed-preview.mjs';

const consumerPath = '.github/workflows/deploy-prebuilt.yml';
const main = 'refs/heads/main';
const positiveId = (value) => typeof value === 'string' && /^[1-9][0-9]*$/.test(value)
  && Number.isSafeInteger(Number(value)) && String(Number(value)) === value;
const hex = (value, length) => typeof value === 'string' && value.length === length
  && /^[0-9a-f]+$/.test(value);
// The hosted token's exact shape cannot be observed. It is used only as an
// HTTP Bearer credential and as a spawned-process environment value without a
// shell, so RFC 6750 section 2.1's Bearer b64token grammar is the right bound.
const tokenPattern = /^[A-Za-z0-9._~+/-]+=*$/;
const validToken = (value) => typeof value === 'string' && value.length >= 1 && value.length <= 4096
  && tokenPattern.test(value);

const reviewedPreviewStages = new Set([
  'inputs', 'token', 'consumer', 'source', 'artifact', 'transfer',
  'attestation', 'package', 'identity-changed', 'output',
]);
const reviewedPreviewStageByFailure = new WeakMap();

export function reviewedPreviewFailureStage(failure) {
  if (failure !== null && (typeof failure === 'object' || typeof failure === 'function')) {
    return reviewedPreviewStageByFailure.get(failure) ?? 'unknown';
  }
  return 'unknown';
}

export function tagReviewedPreviewFailure(failure, stage) {
  if (!reviewedPreviewStages.has(stage)) throw Error('Unknown reviewed Preview failure stage');
  if (failure !== null && (typeof failure === 'object' || typeof failure === 'function') &&
      !reviewedPreviewStageByFailure.has(failure)) {
    reviewedPreviewStageByFailure.set(failure, stage);
  }
  return failure;
}

export async function atReviewedPreviewStage(stage, action) {
  if (!reviewedPreviewStages.has(stage)) throw Error('Unknown reviewed Preview failure stage');
  try {
    return await action();
  } catch (failure) {
    throw tagReviewedPreviewFailure(failure, stage);
  }
}

function requireProtectedConsumer(caller) {
  if (caller?.PREVIEW_ADMISSION_MODE !== 'reviewed' || caller.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
      caller.GITHUB_REPOSITORY !== repository || caller.GITHUB_REPOSITORY_ID !== String(reviewedPreviewRepositoryId) ||
      caller.GITHUB_REF !== main || caller.GITHUB_REF_PROTECTED !== 'true' ||
      caller.GITHUB_WORKFLOW_REF !== repository + '/' + consumerPath + '@' + main ||
      !hex(caller.GITHUB_SHA, 40) || caller.GITHUB_WORKFLOW_SHA !== caller.GITHUB_SHA) {
    throw Error('Reviewed Preview admission requires the protected main deploy workflow dispatch');
  }
}

function ghEnvironment(token, configDir) {
  const env = {
    GH_TOKEN: token, GH_HOST: 'github.com', GH_CONFIG_DIR: configDir, GH_PROMPT_DISABLED: '1',
    GH_NO_UPDATE_NOTIFIER: '1', GH_NO_EXTENSION_UPDATE_NOTIFIER: '1', NO_COLOR: '1',
  };
  for (const name of ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR']) {
    if (process.env[name] !== undefined) env[name] = process.env[name];
  }
  return env;
}

async function runGh({ gh, cwd, env, run = spawn }, args, consume, description) {
  let child, output, completion;
  try {
    child = run(gh, args, {
      cwd, env, stdio: ['ignore', 'pipe', 'ignore'], timeout: 120_000, windowsHide: true,
    });
    completion = new Promise((success, failure) => {
      child.once('error', failure);
      child.once('close', (status) => status === 0 ? success() : failure(Error('Nonzero GitHub CLI exit')));
    });
    output = consume(child.stdout);
    const [value] = await Promise.all([output, completion]);
    return value;
  } catch {
    child?.kill();
    await Promise.allSettled([output, completion]);
    // Provider errors can include authenticated redirect URLs and response bodies.
    throw Error(description);
  }
}

async function retainZip(command, coordinates, zipPath) {
  if (!positiveId(coordinates.id) || !hex(coordinates.sha256, 64) ||
      !Number.isSafeInteger(coordinates.bytes) || coordinates.bytes < 1 || coordinates.bytes > MAX_SEALED_ZIP_BYTES) {
    throw Error('Invalid sealed ZIP coordinates');
  }
  const endpoint = 'repos/' + repository + '/actions/artifacts/' + coordinates.id + '/zip';
  await runGh(command, ['api', '--hostname', 'github.com', '--method', 'GET', endpoint], async (stdout) => {
    const hash = createHash('sha256');
    let bytes = 0;
    const limit = new Transform({
      transform(chunk, encoding, callback) {
        bytes += chunk.length;
        if (bytes > coordinates.bytes) return callback(Error('ZIP exceeds declared size'));
        hash.update(chunk);
        callback(null, chunk);
      },
    });
    await pipeline(stdout, limit, createWriteStream(zipPath, { flags: 'wx', mode: 0o600 }));
    if (bytes !== coordinates.bytes || hash.digest('hex') !== coordinates.sha256) {
      throw Error('ZIP differs from provider coordinates');
    }
  }, 'GitHub sealed ZIP transfer failed');
}

function verifyReceipt(command, workflow, receiptPath) {
  const identity = 'https://github.com/' + repository + '/' + workflow.path + '@' + workflow.ref;
  return runGh(command, [
    'attestation', 'verify', receiptPath, '--repo', repository,
    '--cert-identity', identity, '--cert-oidc-issuer', 'https://token.actions.githubusercontent.com',
    '--signer-digest', workflow.sha, '--source-ref', workflow.ref, '--source-digest', workflow.sha,
    '--deny-self-hosted-runners', '--format=json',
  ], async (stdout) => {
    const output = [];
    let bytes = 0;
    for await (const chunk of stdout) {
      bytes += chunk.length;
      if (bytes > 2 ** 20) throw Error('Attestation response exceeds bound');
      output.push(chunk);
    }
    return JSON.parse(Buffer.concat(output).toString('utf8'));
  }, 'GitHub Preview attestation verification failed');
}

export async function admitReviewedPreviewForDeploy({
  caller, runId, attempt, workflowSha, pull, sourceSha, sealedArtifactId, rawArtifactId,
  gh, git, python, trustedCheckout, privateParent, extractorSha256, token, onVerifiedPackage,
}, { fetchImpl = fetch, run = spawn, verify = verifyRetainedSealedPreview, remove = rm } = {}) {
  if (caller?.VERCEL_TOKEN || caller?.VERCEL_AUTOMATION_BYPASS_SECRET
      || process.env.VERCEL_TOKEN || process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
    throw tagReviewedPreviewFailure(
      Error('Reviewed Preview admission requires a job step without Vercel credentials'), 'inputs');
  }
  try {
    requireProtectedConsumer(caller);
  } catch (failure) {
    throw tagReviewedPreviewFailure(failure, 'consumer');
  }
  if (!validToken(token)) {
    throw tagReviewedPreviewFailure(Error('Invalid reviewed Preview admission inputs'), 'token');
  }
  if (![runId, attempt, pull, sealedArtifactId, rawArtifactId].every(positiveId) ||
      (onVerifiedPackage !== undefined && typeof onVerifiedPackage !== 'function') ||
      rawArtifactId === sealedArtifactId || !hex(workflowSha, 40) || !hex(sourceSha, 40) ||
      !hex(extractorSha256, 64) ||
      ![gh, git, python, trustedCheckout, privateParent].every((path) => typeof path === 'string' && isAbsolute(path))) {
    throw tagReviewedPreviewFailure(Error('Invalid reviewed Preview admission inputs'), 'inputs');
  }
  await atReviewedPreviewStage('inputs', async () => {
    const parent = await lstat(privateParent);
    if (!parent.isDirectory() || parent.isSymbolicLink()) throw Error('Expected a private workspace parent');
  });
  const workflow = Object.freeze({ path: reviewedPreviewWorkflowPath, ref: main, sha: workflowSha, runId, attempt });
  const readSource = () => atReviewedPreviewStage('source', () =>
    resolveReviewedPreviewSource({ pull, sha: sourceSha, token, fetchImpl }));
  const source = Object.freeze(await readSource());
  const readSealed = () => atReviewedPreviewStage('artifact', () =>
    admitSealedPreview({ workflow, source, artifactId: sealedArtifactId, token, fetchImpl }));
  const readRaw = () => atReviewedPreviewStage('artifact', () =>
    resolveReviewedPreviewArtifact({ workflow, source, artifactId: rawArtifactId, token, fetchImpl }));
  const [coordinates, raw] = await Promise.all([readSealed(), readRaw()]);
  const expected = { workflow, source, input: {
    artifactId: raw.id, artifactBytes: raw.bytes, artifactSha256: raw.sha256, jobId: raw.producerJobId,
  } };

  const privateDirectory = await atReviewedPreviewStage('transfer', () =>
    mkdtemp(join(privateParent, 'admit-reviewed-preview-')));
  let bodyFailed = false;
  try {
    const configDir = join(privateDirectory, 'gh-config');
    await atReviewedPreviewStage('transfer', () => mkdir(configDir, { mode: 0o700 }));
    const command = { gh, cwd: trustedCheckout, env: ghEnvironment(token, configDir), run };
    const zipPath = join(privateDirectory, 'sealed.zip');
    await atReviewedPreviewStage('transfer', () => retainZip(command, coordinates, zipPath));
    const { id, bytes, sha256 } = coordinates;
    const sealedArtifact = Object.freeze({ id, bytes, sha256 });
    const confirmCurrentIdentity = async () => {
      // Revocation or a retry during byte verification invalidates admission.
      const [currentSource, currentRaw, currentSealed] = await Promise.all([readSource(), readRaw(), readSealed()]);
      if (!isDeepStrictEqual(currentSource, source) || !isDeepStrictEqual(currentRaw, raw) ||
          !isDeepStrictEqual(currentSealed, coordinates)) {
        throw tagReviewedPreviewFailure(Error('Reviewed Preview identity changed during admission'), 'identity-changed');
      }
    };
    const result = await atReviewedPreviewStage('package', () => verify({
      zipPath, privateDirectory, trustedCheckout, reviewedSourceCheckout: join(trustedCheckout, '.reviewed-preview-source'),
      git, python, extractorSha256, coordinates, expected,
      verifyAttestation: ({ receiptPath }) => atReviewedPreviewStage('attestation', () =>
        verifyReceipt(command, workflow, receiptPath)),
      onVerifiedPackage: onVerifiedPackage && (async (verified, privatePaths) => {
        await confirmCurrentIdentity();
        await atReviewedPreviewStage('package', () =>
          onVerifiedPackage({ verified, sealedArtifact }, privatePaths));
      }),
    }));
    if (!onVerifiedPackage) await confirmCurrentIdentity();
    return { verified: result, sealedArtifact };
  } catch (failure) {
    bodyFailed = true;
    throw failure;
  } finally {
    try {
      await atReviewedPreviewStage('package', () => remove(privateDirectory, { recursive: true, force: true }));
    } catch (cleanupFailure) {
      if (!bodyFailed) throw cleanupFailure;
    }
  }
}

export function admitReviewedPreviewFromStepEnvironment(env, onVerifiedPackage) {
  const token = env.GH_TOKEN;
  if (env === process.env) {
    delete env.GH_TOKEN;
    delete env.GITHUB_TOKEN;
  }
  return admitReviewedPreviewForDeploy({
    caller: env, token, runId: env.PREVIEW_SEALER_RUN_ID, attempt: env.PREVIEW_SEALER_ATTEMPT,
    workflowSha: env.PREVIEW_SEALER_WORKFLOW_SHA, pull: env.PREVIEW_PULL, sourceSha: env.PREVIEW_SOURCE_SHA,
    sealedArtifactId: env.PREVIEW_SEALED_ARTIFACT_ID, rawArtifactId: env.PREVIEW_RAW_ARTIFACT_ID,
    gh: env.PREVIEW_GH_PATH, git: env.PREVIEW_GIT_PATH, python: env.PREVIEW_PYTHON_PATH,
    trustedCheckout: env.PREVIEW_TRUSTED_CHECKOUT,
    privateParent: env.RUNNER_TEMP, extractorSha256: env.PREVIEW_ZIP_EXTRACTOR_SHA256, onVerifiedPackage,
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const result = await admitReviewedPreviewFromStepEnvironment(process.env);
    console.log(JSON.stringify(result));
  } catch (failure) {
    console.error(`Reviewed Preview package admission failed at ${reviewedPreviewFailureStage(failure)}`);
    process.exitCode = 1;
  }
}
