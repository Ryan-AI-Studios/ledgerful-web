import { createHash } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { requireReviewedPreviewDeployHandoff } from './reviewed-preview-deploy-handoff.mjs';

async function requireOrdinaryDirectory(directory) {
  if (typeof directory !== 'string' || !path.isAbsolute(directory) || /[\r\n]/.test(directory)) {
    throw new Error('Invalid reviewed Preview package directory');
  }
  const stat = await lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Expected an ordinary private directory');
}

// Both roots belong to the protected runner. The caller lends `held` while
// package validation retains its private workspace. This step never has a
// Vercel secret. On success the caller takes custody of two newly created paths
// and may pass them to the existing deployment and manifest steps.
export async function retainReviewedPreviewForDeploy({ expectedHandoff, current, held, checkout, runnerTemp }) {
  const pinned = structuredClone(current);
  requireReviewedPreviewDeployHandoff(expectedHandoff, pinned);
  const { archive: expectedArchive, source } = pinned.verified;
  const { archive: heldArchive, frozen } = held;
  await requireOrdinaryDirectory(checkout);
  await requireOrdinaryDirectory(runnerTemp);
  await requireOrdinaryDirectory(frozen);
  const sourceFile = await lstat(heldArchive);
  if (!sourceFile.isFile() || sourceFile.isSymbolicLink() || sourceFile.nlink !== 1
      || sourceFile.size !== expectedArchive.bytes) throw new Error('Expected the exact held Preview archive');
  const archiveRoot = path.join(checkout, 'build-raw');
  const archive = path.join(archiveRoot, 'site.tgz');
  const retainedRoot = await mkdtemp(path.join(runnerTemp, 'reviewed-preview-deploy-'));
  const deployDir = path.join(retainedRoot, 'frozen');
  let ownArchiveRoot = false;
  try {
    await mkdir(archiveRoot, { mode: 0o700 });
    ownArchiveRoot = true;
    await copyFile(heldArchive, archive, constants.COPYFILE_EXCL);
    const digest = createHash('sha256');
    let size = 0;
    for await (const chunk of createReadStream(archive)) {
      size += chunk.length;
      if (size > expectedArchive.bytes) throw new Error('Retained Preview archive grew');
      digest.update(chunk);
    }
    if (size !== expectedArchive.bytes || digest.digest('hex') !== expectedArchive.sha256) {
      throw new Error('Retained Preview archive differs from the admitted bytes');
    }
    await rename(frozen, deployDir);
    return {
      archive, deployDir,
      sourceSha: source.sha, sourceRef: source.ref, archiveSha256: expectedArchive.sha256,
    };
  } catch (failure) {
    await rm(retainedRoot, { recursive: true, force: true });
    if (ownArchiveRoot) await rm(archiveRoot, { recursive: true, force: true });
    throw failure;
  }
}
