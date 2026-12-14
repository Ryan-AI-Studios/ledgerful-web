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
    def put(name, data=b'x', kind=tarfile.REGTYPE, target=''):
        info = tarfile.TarInfo(name)
        info.type, info.linkname = kind, target
        if kind == tarfile.REGTYPE:
            info.size = len(data)
        tar.addfile(info, io.BytesIO(data))
    put('.vercel/output/config.json')
    if kind == 'extension':
        info = tarfile.TarInfo('_mapped/a')
        info.pax_headers = {'comment': 'x' * (1048576 + 1)}
        tar.addfile(info)
    else:
        put('_mapped/a')
    if kind == 'csp-root-file':
        put('.csp')
    elif kind == 'csp-root-link':
        put('.csp', kind=tarfile.SYMTYPE, target='_mapped')
    elif kind != 'csp-missing-root':
        put('.csp', kind=tarfile.DIRTYPE)
    manifest = '.csp/csp-script-hashes.json'
    if kind == 'csp-manifest-directory':
        put(manifest, kind=tarfile.DIRTYPE)
    elif kind == 'csp-manifest-link':
        put(manifest, kind=tarfile.SYMTYPE, target='../_mapped/a')
    elif kind == 'csp-manifest-alias':
        put('.csp/./csp-script-hashes.json')
    elif kind == 'csp-manifest-empty':
        put(manifest, b'')
    elif kind == 'csp-manifest-oversized':
        info = tarfile.TarInfo(manifest)
        info.size = (32 << 20) + 1
        tar.addfile(info, io.BytesIO(bytes(info.size)))
    elif kind not in ('csp-missing-manifest', 'csp-root-file', 'csp-root-link'):
        put(manifest, b'{}')
    if kind == 'csp-extra':
        put('.csp/notes.txt')
    if kind == 'csp-extra-directory':
        put('.csp/notes', kind=tarfile.DIRTYPE)
    if kind == 'record-boundary':
        put('_mapped/edge', b'x' * (11 * tarfile.BLOCKSIZE))
    if kind == 'outside':
        put('outside')
    if kind == 'link':
        put('_mapped/link', kind=tarfile.SYMTYPE, target='a')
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

for (const [kind, diagnostic] of [
  ['csp-missing-root', /missing its CSP directory or manifest/],
  ['csp-missing-manifest', /missing its CSP directory or manifest/],
  ['csp-root-file', /CSP root must be a plain directory/],
  ['csp-root-link', /CSP root must be a plain directory/],
  ['csp-manifest-directory', /CSP manifest must be a bounded regular file/],
  ['csp-manifest-link', /CSP manifest must be a bounded regular file/],
  ['csp-manifest-empty', /CSP manifest must be a bounded regular file/],
  ['csp-manifest-oversized', /CSP manifest must be a bounded regular file/],
  ['csp-manifest-alias', /unexpected reviewed Preview CSP member/],
  ['csp-extra', /unexpected reviewed Preview CSP member/],
  ['csp-extra-directory', /unexpected reviewed Preview CSP member/],
]) {
  test(`reviewed Preview refuses ${kind}`, () => {
    const result = run(kind);
    assert.equal(result.status, 3, result.stderr);
    assert.match(JSON.parse(result.stderr).failure, diagnostic);
  });
}

test('legacy extraction still accepts an additional plain CSP file', () => {
  const result = run('csp-extra', false);
  assert.equal(result.status, 0, result.stderr);
});
