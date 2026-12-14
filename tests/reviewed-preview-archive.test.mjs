import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const python = process.platform === 'win32' ? 'python' : 'python3';
const extractor = fileURLToPath(new URL('../scripts/extract-deployment-archive.py', import.meta.url));
const makeArchive = String.raw`
import gzip, io, sys, tarfile
out, kind = sys.argv[1:]
raw = io.BytesIO()
with tarfile.open(fileobj=raw, mode='w', format=tarfile.PAX_FORMAT) as tar:
    for name in ('.vercel/output/config.json', '_mapped/a', '.csp/a'):
        info = tarfile.TarInfo(name); info.size = 1
        if kind == 'extension' and name == '_mapped/a': info.pax_headers = {'comment': 'x' * (1048576 + 1)}
        tar.addfile(info, io.BytesIO(b'x'))
    if kind == 'record-boundary':
        info = tarfile.TarInfo('.csp/edge'); info.size = 12 * tarfile.BLOCKSIZE
        tar.addfile(info, io.BytesIO(b'x' * info.size))
    if kind in ('outside', 'link'):
        info = tarfile.TarInfo('outside' if kind == 'outside' else '.csp/link')
        if kind == 'link': info.type = tarfile.SYMTYPE; info.linkname = '../outside'
        tar.addfile(info, io.BytesIO(b''))
data = raw.getvalue()
if kind == 'record-boundary':
    assert len(data) - 19 * tarfile.BLOCKSIZE == 21 * tarfile.BLOCKSIZE
    assert data[19 * tarfile.BLOCKSIZE:] == bytes(21 * tarfile.BLOCKSIZE)
if kind == 'padding': data += bytes(10240)
if kind == 'bad-tail': data = data[:-1] + b'X'
with gzip.open(out, 'wb') as f: f.write(data)
if kind == 'truncated':
    with open(out, 'rb') as f: data = f.read()
    with open(out, 'wb') as f: f.write(data[:-4])
`;

function run(kind, preview = true) {
  const dir = mkdtempSync(path.join(tmpdir(), 'preview-tar-'));
  try {
    const archive = path.join(dir, 'input.tgz');
    const generated = spawnSync(python, ['-c', makeArchive, archive, kind], { encoding: 'utf8' });
    assert.equal(generated.status, 0, generated.stderr);
    return spawnSync(python, [extractor, ...(preview ? ['--reviewed-preview'] : []), archive, path.join(dir, 'out')], { encoding: 'utf8' });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('accepts small archives containing all frozen roots', () => {
  const result = run('normal');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).files, 3);
});

test('accepts valid 21-block end padding across a record boundary', () => {
  const result = run('record-boundary');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).files, 4);
});

for (const kind of ['extension', 'padding', 'bad-tail', 'truncated', 'outside', 'link']) {
  test(`refuses ${kind}`, () => {
    const result = run(kind);
    assert.ok([3, 4].includes(result.status), result.stderr);
    assert.ok(['archive-entry-rejected', 'package-evidence-failed'].includes(JSON.parse(result.stderr).code));
  });
}

test('legacy extraction still accepts paths outside the Preview roots', () => {
  const result = run('outside', false);
  assert.equal(result.status, 0, result.stderr);
});
