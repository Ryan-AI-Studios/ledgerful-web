import { appendFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  admitReviewedPreviewFromStepEnvironment, atReviewedPreviewStage,
  reviewedPreviewFailureStage, tagReviewedPreviewFailure,
} from './admit-reviewed-preview-for-deploy.mjs';
import { encodeReviewedPreviewDeployHandoff } from './reviewed-preview-deploy-handoff.mjs';
import { retainReviewedPreviewForDeploy } from './retain-reviewed-preview-for-deploy.mjs';

async function appendRunnerFields(file, entries) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('Expected a runner command file');
  const lines = Object.entries(entries).map(([name, value]) => {
    if (typeof value !== 'string' || value.length === 0 || /[\r\n\0]/.test(value)) {
      throw new Error('Invalid runner command value');
    }
    return `${name}=${value}\n`;
  });
  await appendFile(file, lines.join(''), { encoding: 'utf8', flag: 'a' });
}

export function formatReviewedPreviewJobStepFailure(failure) {
  return `Reviewed Preview job step failed at ${reviewedPreviewFailureStage(failure)}`;
}

export async function runReviewedPreviewJobStep(mode, env, admit = admitReviewedPreviewFromStepEnvironment) {
  if (mode === 'preflight') {
    const result = await admit(env);
    await atReviewedPreviewStage('output', async () => {
      await appendRunnerFields(env.GITHUB_OUTPUT, { handoff: encodeReviewedPreviewDeployHandoff(result) });
    });
    return;
  }
  if (mode !== 'prepare' || !env.PREVIEW_PREFLIGHT_HANDOFF) {
    throw tagReviewedPreviewFailure(new Error('Expected a protected Preview handoff'), 'inputs');
  }
  let retained;
  await admit(env, async (current, held) => {
    await atReviewedPreviewStage('package', async () => {
      if (retained) throw new Error('Preview package custody was already accepted');
      retained = await retainReviewedPreviewForDeploy({
        expectedHandoff: env.PREVIEW_PREFLIGHT_HANDOFF,
        current, held, checkout: env.PREVIEW_TRUSTED_CHECKOUT, runnerTemp: env.RUNNER_TEMP,
      });
    });
  });
  if (!retained) throw tagReviewedPreviewFailure(new Error('Protected Preview package was not retained'), 'package');
  await atReviewedPreviewStage('output', () => appendRunnerFields(env.GITHUB_ENV, {
    DEPLOY_DIR: retained.deployDir, SOURCE_SHA: retained.sourceSha, SOURCE_REF: retained.sourceRef,
    ARCHIVE_SHA256: retained.archiveSha256,
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    await runReviewedPreviewJobStep(process.argv[2], process.env);
  } catch (failure) {
    console.error(formatReviewedPreviewJobStepFailure(failure));
    process.exitCode = 1;
  }
}
