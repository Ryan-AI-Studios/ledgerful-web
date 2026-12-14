import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const python = process.platform === 'win32' ? 'python' : 'python3';
const extractor = fileURLToPath(new URL('../scripts/extract-deployment-artifact.py', import.meta.url));
const payload = 'generated archive payload';

function fixture(t, members) {
  const root = mkdtempSync(join(tmpdir(), 'reviewed-preview-upload-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const zip = join(root, 'upload.zip');
  const target = join(root, 'output');
  const generated = spawnSync(python, ['-I', '-B', '-S', '-c', `
import json, sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'w', compression=zipfile.ZIP_DEFLATED) as archive:
    for name, value in json.loads(sys.argv[2]).items():
        archive.writestr(name, value)
`, zip, JSON.stringify(members)], { encoding: 'utf8' });
  assert.equal(generated.status, 0, generated.error ?? generated.stderr);
  return {
    target,
    extract(reviewed = true) {
      const profile = reviewed ? ['--reviewed-preview'] : [];
      return spawnSync(python, ['-I', '-B', '-S', extractor, ...profile, zip, target], { encoding: 'utf8' });
    },
  };
}

const legacyMembers = { 'deployment-manifest.json': '{}', 'build-raw/site.tgz': payload };

test('reviewed Preview extracts only the expected single upload member', (t) => {
  const source = fixture(t, { 'site.tgz': payload });
  const result = source.extract();
  assert.equal(result.status, 0, result.error ?? result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { written: { 'site.tgz': Buffer.byteLength(payload) } });
  assert.equal(readFileSync(join(source.target, 'site.tgz'), 'utf8'), payload);
});

test('reviewed Preview refuses a legacy package and leaves the reviewed output absent', (t) => {
  const source = fixture(t, legacyMembers);
  const result = source.extract();
  assert.equal(result.status, 3);
  assert.equal(JSON.parse(result.stderr).code, 'archive-entry-rejected');
  assert.equal(existsSync(join(source.target, 'site.tgz')), false);
});

test('reviewed Preview does not replace a retained payload', (t) => {
  const source = fixture(t, { 'site.tgz': payload });
  mkdirSync(source.target);
  const output = join(source.target, 'site.tgz');
  writeFileSync(output, 'prior bytes');
  const result = source.extract();
  assert.equal(result.status, 4);
  assert.equal(readFileSync(output, 'utf8'), 'prior bytes');
});

test('legacy profile still consumes its original archive shape', (t) => {
  const source = fixture(t, legacyMembers);
  const result = source.extract(false);
  assert.equal(result.status, 0, result.error ?? result.stderr);
  assert.equal(readFileSync(join(source.target, 'build-raw', 'site.tgz'), 'utf8'), payload);
});
