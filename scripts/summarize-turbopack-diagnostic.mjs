import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const digestPattern = /^[0-9a-f]{64}$/;
const knownFailures = new Set([
  'feed-lambda-missing',
  'strict-inline-style-static-500',
  'strict-inline-style-global-error',
]);

export function directFeedThroughFilesystem(routes) {
  const filesystem = routes.findIndex(route => route.handle === 'filesystem');
  if (filesystem === -1) return false;
  return !routes.slice(0, filesystem).some(route => {
    // The ordinary Atom request has no React Server Component header.
    const requiresRsc = route.has?.some(condition => condition.type === 'header' &&
      condition.key?.toLowerCase() === 'rsc' && condition.value === '1');
    return !requiresRsc && typeof route.src === 'string' &&
      (typeof route.dest === 'string' || Number.isInteger(route.status)) &&
      new RegExp(route.src, route.caseSensitive === false ? 'i' : '').test('/changelog/feed.xml');
  });
}

export function summarize({ control, turbo, frozen, commit, jobStatus }) {
  const controlFrozen = frozen?.commit === commit && frozen?.target === 'preview' &&
    frozen?.indexing?.verdict === 'pass' && frozen?.csp?.status === 'pass' &&
    frozen.csp.frozen === true && frozen.csp.styleMode === 'strict' &&
    digestPattern.test(frozen.archive?.sha256 ?? '') && digestPattern.test(frozen.inventory?.sha256 ?? '') &&
    frozen.indexing.artifact?.archiveSha256 === frozen.archive.sha256 &&
    Number.isSafeInteger(frozen.archive?.members) && frozen.archive.members > 0 && frozen.symlinks?.count === 0
    ? { archiveSha256: frozen.archive.sha256, inventorySha256: frozen.inventory.sha256, files: frozen.archive.members }
    : null;
  const controlPass = Boolean(
    jobStatus === 'success' && controlFrozen && control?.arm === 'control' && control.commit === commit &&
    control.setup === 'pass' && control.build?.exit === 0 && control.next?.valid === true &&
    ['csp', 'package', 'indexing', 'feed'].every(key => control.raw?.[key]?.exit === 0) &&
    control.raw?.feedPresent === true && control.raw?.staticErrorsPresent === true,
  );
  const sameAdapter = Boolean(control?.adapter && turbo?.adapter && control?.cli?.version === turbo?.cli?.version &&
    control.adapter.name === '@vercel/next' && turbo.adapter.name === control.adapter.name &&
    turbo.adapter.version === control.adapter.version && turbo.adapter.packageSha256 === control.adapter.packageSha256 &&
    digestPattern.test(control.adapter.packageSha256 ?? ''));
  const sameInputs = Boolean(control?.inputs && turbo?.inputs && JSON.stringify(control.inputs) === JSON.stringify(turbo.inputs));
  const matched = controlPass && sameAdapter && sameInputs && turbo?.arm === 'turbo' && turbo.commit === commit &&
    turbo.setup === 'pass' && turbo.next?.valid === true;
  const failure = turbo?.knownFailure;
  const expectedFailureWitness = failure === 'feed-lambda-missing'
    ? Number.isInteger(turbo?.build?.exit) && turbo.build.exit !== 0
    : turbo?.build?.exit === 0 && turbo.raw?.csp?.exit === 1;
  const outcome = matched && knownFailures.has(failure) && expectedFailureWitness
    ? 'matched-control-' + failure
    : 'incomplete';
  const routesMatch = control?.routes && turbo?.routes
    ? control.routes.count === turbo.routes.count && control.routes.sha256 === turbo.routes.sha256
    : null;
  return { commit, controlPass, controlFrozen, sameAdapter, sameInputs, routesMatch, matched, outcome, turboFrozenParity: 'pending', deployableUpload: false };
}

function readEvidence(filename) {
  try {
    if (!lstatSync(filename).isFile()) return null;
    return JSON.parse(readFileSync(filename, 'utf8'));
  } catch {
    return null;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = path.join(process.env.RUNNER_TEMP, '0640-report');
  const disposition = summarize({
    control: readEvidence(path.join(report, 'control.json')),
    turbo: readEvidence(path.join(report, 'turbo.json')),
    frozen: readEvidence('deploy-record.json'),
    commit: process.env.GITHUB_SHA,
    jobStatus: process.env.CONTROL_STATUS,
  });
  writeFileSync(path.join(report, 'disposition.json'), JSON.stringify(disposition, null, 2) + '\n', { mode: 0o600 });
}
