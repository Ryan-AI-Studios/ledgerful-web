import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { directFeedThroughFilesystem } from './summarize-turbopack-diagnostic.mjs';

// All command output and pulled settings stay in RUNNER_TEMP. Only the small
// allowlisted JSON record is copied to the artifact directory.
const [mode] = process.argv.slice(2);
if (!['turbo', 'control'].includes(mode) || process.env.TARGET !== 'preview' || process.env.GITHUB_REF !== 'refs/heads/main') throw Error('invalid diagnostic context');
const root = process.cwd();
const temp = process.env.RUNNER_TEMP;
if (!temp) throw Error('RUNNER_TEMP required');
const privateDir = path.join(temp, '0640-private');
const resultDir = path.join(temp, '0640-report');
mkdirSync(privateDir, { recursive: true, mode: 0o700 });
mkdirSync(resultDir, { recursive: true, mode: 0o700 });
const logPath = path.join(privateDir, `${mode}.log`);
const witness = path.join(privateDir, `${mode}-next.jsonl`);
const preload = path.join(privateDir, `${mode}-observe.cjs`);
const work = mode === 'turbo' ? mkdtempSync(path.join(temp, '0640-turbo-')) : root;
const run = (cmd, args, cwd = work, env = process.env) => {
  const out = spawnSync(cmd, args, { cwd, env, encoding: 'utf8', timeout: 20 * 60 * 1000, maxBuffer: 32 * 1024 * 1024 });
  appendFileSync(logPath, `${out.stdout || ''}${out.stderr || ''}`, { mode: 0o600 });
  return { exit: out.status, signal: out.signal, error: out.error?.code ?? null };
};
writeFileSync(logPath, '', { mode: 0o600 });
writeFileSync(witness, '', { mode: 0o600 });
const record = { schema: 1, arm: mode, commit: process.env.GITHUB_SHA, setup: 'pending', build: null, adapter: null, next: null, raw: {}, frozenParity: 'pending' };
let stage = 'prepare-clone';
try {
  if (mode === 'turbo') {
    let result = run('git', ['clone', '--no-hardlinks', '--no-checkout', root, work], root);
    if (result.exit !== 0) throw Error('clone');
    result = run('git', ['checkout', '--detach', process.env.GITHUB_SHA], work);
    if (result.exit !== 0) throw Error('checkout');
    const file = path.join(work, 'scripts/build-with-csp.mjs');
    const source = readFileSync(file, 'utf8');
    const from = '[nextBin, "build", "--webpack"]';
    if (source.split(from).length !== 2) throw Error('unexpected bundler source');
    const edited = source.replace(from, '[nextBin, "build", "--turbopack"]');
    record.sourceDelta = { beforeSha256: createHash('sha256').update(source).digest('hex'), afterSha256: createHash('sha256').update(edited).digest('hex'), replacement: '--webpack to --turbopack' };
    writeFileSync(file, edited);
    result = run('npm', ['ci']);
    if (result.exit !== 0) throw Error('npm ci');
    stage = 'copy-preview-settings';
    const sourceDir = path.join(root, '.vercel');
    const projectFile = path.join(sourceDir, 'project.json');
    const envFile = path.join(sourceDir, '.env.preview.local');
    if (![projectFile, envFile].every(file => lstatSync(file).isFile())) throw Error('invalid settings');
    const project = JSON.parse(readFileSync(projectFile));
    if (project.orgId !== process.env.VERCEL_ORG_ID || project.projectId !== process.env.VERCEL_PROJECT_ID) throw Error('wrong project');
    chmodSync(envFile, 0o600);
    const targetDir = path.join(work, '.vercel');
    mkdirSync(targetDir, { mode: 0o700 });
    for (const name of ['project.json', '.env.preview.local']) {
      const target = path.join(targetDir, name);
      copyFileSync(path.join(sourceDir, name), target);
      chmodSync(target, 0o600);
    }
  }
  stage = 'verify-clean-inputs';
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: work, encoding: 'utf8' });
  if (head.status !== 0 || head.stdout.trim() !== record.commit) throw Error('wrong source commit');
  const nextBin = realpathSync(path.join(work, 'node_modules/next/dist/bin/next'));
  const nextVersion = JSON.parse(readFileSync(path.join(work, 'node_modules/next/package.json'), 'utf8')).version;
  const hashFile = file => createHash('sha256').update(readFileSync(file)).digest('hex');
  const cspFile = path.join(work, '.csp/csp-script-hashes.json');
  if (existsSync(cspFile)) throw Error('expected cold CSP manifest');
  record.inputs = { lockSha256: hashFile(path.join(work, 'package-lock.json')), buildScriptSha256: record.sourceDelta?.beforeSha256 ?? hashFile(path.join(work, 'scripts/build-with-csp.mjs')), checkEnvSha256: hashFile(path.join(temp, 'vercel-check.env')), initialCsp: 'absent', node: process.version, next: nextVersion };
  const cliVersion = spawnSync('vercel', ['--version'], { encoding: 'utf8' });
  const npmRoot = spawnSync('npm', ['root', '-g'], { encoding: 'utf8' });
  if (cliVersion.status !== 0 || cliVersion.stdout.trim() !== '58.1.0' || npmRoot.status !== 0) throw Error('unexpected CLI');
  record.cli = { version: '58.1.0' };
  const expectedBuilder = realpathSync(path.join(npmRoot.stdout.trim(), 'vercel/node_modules/@vercel/next'));
  // This preload records only Next entrypoint arguments, never environment or
  // other process arguments. It is inherited by the CSP rebuild, if any.
  writeFileSync(preload, `const fs=require('node:fs');\ntry { if (process.argv[1] && fs.realpathSync(process.argv[1]) === ${JSON.stringify(nextBin)}) { const a=process.argv.slice(2); fs.appendFileSync(${JSON.stringify(witness)}, JSON.stringify({args:a.filter(x=>x==='build'||x==='--webpack'||x==='--turbopack'),argCount:a.length,node:process.version,next:${JSON.stringify(nextVersion)}})+'\\n', {mode:0o600}); } } catch (_) {}\n`, { mode: 0o600 });
  record.setup = 'pass';
  stage = 'build';
  const env = { ...process.env, NODE_OPTIONS: `--require=${JSON.stringify(preload)}`, VERCEL_GIT_COMMIT_SHA: process.env.GITHUB_SHA };
  const withContext = (cmd, args, customEnv = process.env) => mode === 'turbo'
    ? run('bash', ['-c', 'set -a; . "$RUNNER_TEMP/vercel-check.env"; set +a; exec "$@"', '--', cmd, ...args], work, customEnv)
    : run(cmd, args, work, customEnv);
  record.build = withContext('vercel', ['build', '--yes', '--debug'], env);
  stage = 'validate-build-witnesses';
  const lines = readFileSync(logPath, 'utf8').split(/\r?\n/);
  record.knownFailure = record.build.exit !== 0 && lines.some(line => line.includes('Unable to find lambda for route: /changelog/feed.xml')) ? 'feed-lambda-missing' : null;
  const cspBuildCompleted = lines.some(line => /Verified \d+ unique generated CSP hashes across \d+ routes\./.test(line));
  const imported = lines.flatMap(line => { const match = line.match(/Imported Builder "@vercel\/next" from "([^"]+)"/); return match ? [match[1]] : []; });
  if (imported.length === 1) {
    const builderPath = realpathSync(imported[0]);
    if (builderPath !== expectedBuilder) throw Error('unexpected builder');
    const packagePath = path.join(builderPath, 'package.json');
    if (!lstatSync(packagePath).isFile()) throw Error('unexpected builder metadata');
    const bytes = readFileSync(packagePath);
    const pkg = JSON.parse(bytes);
    if (pkg.name === '@vercel/next' && typeof pkg.version === 'string' && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(pkg.version)) record.adapter = { name: pkg.name, version: pkg.version, packageSha256: createHash('sha256').update(bytes).digest('hex') };
  }
  const next = readFileSync(witness, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  const expected = mode === 'turbo' ? '--turbopack' : '--webpack';
  let manifestValid = false;
  if (existsSync(cspFile) && lstatSync(cspFile).isFile()) {
    const manifest = JSON.parse(readFileSync(cspFile, 'utf8'));
    if (manifest && !Array.isArray(manifest) && typeof manifest === 'object') {
      const routes = Object.keys(manifest).sort();
      manifestValid = routes.length > 0 && Object.values(manifest).every(hashes =>
        Array.isArray(hashes) && hashes.every(hash => typeof hash === 'string' && /^sha256-[A-Za-z0-9+/]+={0,2}$/.test(hash)));
      if (manifestValid) {
        record.routes = { count: routes.length, sha256: createHash('sha256').update(JSON.stringify(routes)).digest('hex') };
      }
    }
  }
  record.next = { count: next.length, expectedCount: 2, manifestValid, valid: cspBuildCompleted && manifestValid && next.length === 2 && next.every(row => row.argCount === 2 && JSON.stringify(row.args) === JSON.stringify(['build', expected]) && row.node === process.version && row.next === nextVersion), node: process.version, version: nextVersion };
  if (record.build.exit === 0) {
    stage = 'check-raw-artifact';
    for (const [name, args] of Object.entries({ csp: ['scripts/check-csp-output.mjs', '--style-mode', 'strict'], package: ['scripts/check-deployment-artifacts.mjs', '--sha', process.env.GITHUB_SHA, '--package', '.vercel/output', '--style-mode', 'strict'], indexing: ['scripts/verify-indexing-artifact.mjs', '--target', 'preview'], feed: ['scripts/check-feed.mjs'] })) {
      const before = readFileSync(logPath).length;
      record.raw[name] = withContext(process.execPath, args);
      if (name === 'csp' && record.raw[name].exit !== 0) {
        const output = readFileSync(logPath).subarray(before).toString('utf8');
        const message = 'Strict style policy forbids emitted inline style attributes and elements';
        const found = ['functions/_global-error.prerender-fallback.html', 'static/500.html'].find(p => output.split(/\r?\n/).some(line => line.trim() === `${p}: ${message}`));
        if (found) record.knownFailure = 'strict-inline-style-' + (found.startsWith('static/') ? 'static-500' : 'global-error');
      }
    }
    const staticFeed = path.join(work, '.vercel/output/static/changelog/feed.xml');
    const functionFeed = path.join(work, '.vercel/output/functions/changelog/feed.xml');
    const nextFeed = path.join(work, '.next/server/app/changelog/feed.xml.body');
    const isFile = file => existsSync(file) && lstatSync(file).isFile();
    const isStatic = isFile(staticFeed);
    const feedBody = isStatic ? staticFeed : functionFeed + '.prerender-fallback.body';
    const feedConfig = functionFeed + '.prerender-config.json';
    const runtimeConfig = path.join(functionFeed + '.func', '.vc-config.json');
    const routes = JSON.parse(readFileSync(path.join(work, '.vercel/output/config.json'), 'utf8')).routes;
    const directFeed = directFeedThroughFilesystem(routes);
    if (isFile(feedBody)) {
      const body = readFileSync(feedBody);
      const sha256 = createHash('sha256').update(body).digest('hex');
      record.raw.feedBody = {
        sha256,
        kind: isStatic ? 'static' : 'prerender-fallback',
        atom: /<feed\s+xmlns=["']http:\/\/www\.w3\.org\/2005\/Atom["']/.test(body.toString('utf8')),
        matchesNext: isFile(nextFeed) && sha256 === hashFile(nextFeed),
      };
    }
    if (!isStatic && isFile(feedConfig) && isFile(runtimeConfig)) {
      const prerender = JSON.parse(readFileSync(feedConfig, 'utf8'));
      const runtime = JSON.parse(readFileSync(runtimeConfig, 'utf8'));
      if (prerender.type === 'Prerender' && prerender.fallback?.type === 'FileFsRef' &&
          prerender.fallback.fsPath === path.basename(feedBody) &&
          prerender.fallback.contentType === 'application/atom+xml; charset=utf-8' &&
          runtime.runtime === 'nodejs24.x' && runtime.launcherType === 'Nodejs' &&
          runtime.handler === '___next_launcher.cjs' && runtime.operationType === 'API') {
        record.raw.feedConfigSha256 = hashFile(feedConfig);
        record.raw.feedRuntimeSha256 = hashFile(runtimeConfig);
      }
    }
    record.raw.feedPresent = Boolean(directFeed && record.raw.feedBody?.atom && record.raw.feedBody.matchesNext &&
      (isStatic || record.raw.feedConfigSha256));
    record.raw.staticErrorsPresent = ['404.html', '500.html'].every(file => isFile(path.join(work, '.vercel/output/static', file)));
  }
} catch {
  record.setup = 'failed';
  record.failureStage = stage;
}
finally { if (mode === 'turbo') rmSync(path.join(work, '.vercel'), { recursive: true, force: true }); }
writeFileSync(path.join(resultDir, `${mode}.json`), JSON.stringify(record, null, 2) + '\n', { mode: 0o600 });
console.log(`${mode}: diagnostic record written; frozen package comparison remains pending`);
if (mode === 'control' && (record.setup !== 'pass' || record.build?.exit !== 0)) process.exit(1);
