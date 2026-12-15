import contextlib
import io
import json
import os
import pathlib
import stat
import struct
import subprocess
import sys
import tempfile
import unittest
import warnings
import zipfile

SCRIPT = pathlib.Path(__file__).resolve().parents[1] / 'scripts' / 'extract-deployment-artifact.py'


class SealedZipTests(unittest.TestCase):
    def run_zip(self, entries, mode='--sealed-preview', mutate=None, occupied=None):
        with tempfile.TemporaryDirectory() as root:
            archive = pathlib.Path(root, 'test.zip')
            with warnings.catch_warnings(), zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED) as z:
                warnings.simplefilter('ignore')
                for name, content in entries:
                    z.writestr(name, content)
            if mutate:
                data = bytearray(archive.read_bytes())
                mutate(data)
                archive.write_bytes(data)
            out = pathlib.Path(root, 'out')
            if occupied:
                out.mkdir()
                (out / occupied).write_bytes(b'original')
            args = [sys.executable, '-B', str(SCRIPT)]
            if mode:
                args.append(mode)
            result = subprocess.run(args + [str(archive), str(out)], capture_output=True, text=True)
            if occupied:
                self.assertEqual((out / occupied).read_bytes(), b'original')
            return result

    def test_two_exact_files_stored_or_deflated(self):
        r = self.run_zip([('site.tgz', b'archive'), ('reviewed-preview-seal.json', b'{}')])
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.loads(r.stdout)['written'], {'site.tgz': 7, 'reviewed-preview-seal.json': 2})
        a, b = zipfile.ZipInfo('site.tgz'), zipfile.ZipInfo('reviewed-preview-seal.json')
        self.assertEqual(self.run_zip([(a, b'a'), (b, b'{}')]).returncode, 0)

    def test_rejects_empty_missing_extra_and_names(self):
        good = [('site.tgz', b'a'), ('reviewed-preview-seal.json', b'{}')]
        for entries in ([('site.tgz', b''), good[1]], [good[0], ('reviewed-preview-seal.json', b'')],
                        [good[0]], good + [('extra', b'x')], [good[0], good[0]],
                        [('SITE.tgz', b'a'), good[1]], [('./site.tgz', b'a'), good[1]],
                        [('site.tgz/', b''), good[1]]):
            with self.subTest(entries=entries):
                self.assertNotEqual(self.run_zip(entries).returncode, 0)

    def test_rejects_symlink_oversize_and_existing_targets(self):
        link = zipfile.ZipInfo('site.tgz')
        link.create_system = 3
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        good = [('site.tgz', b'a'), ('reviewed-preview-seal.json', b'{}')]
        self.assertNotEqual(self.run_zip([(link, b'x'), good[1]]).returncode, 0)
        self.assertNotEqual(self.run_zip([good[0], (good[1][0], b'x' * ((1 << 20) + 1))]).returncode, 0)
        self.assertNotEqual(self.run_zip(good, occupied='site.tgz').returncode, 0)

    def test_refuses_coerced_central_size_before_extracting(self):
        def oversized(data):
            at = data.index(b'PK\x01\x02')
            struct.pack_into('<I', data, at + 24, (1 << 30) + 1)
        self.assertNotEqual(self.run_zip([('site.tgz', b'a'), ('reviewed-preview-seal.json', b'{}')],
                                         mutate=oversized).returncode, 0)

    def test_refuses_local_method_and_flags_disagreement(self):
        good = [('site.tgz', b'a'), ('reviewed-preview-seal.json', b'{}')]
        for offset, value in ((8, 0), (6, 8)):
            def change(data, offset=offset, value=value):
                struct.pack_into('<H', data, data.index(b'PK\x03\x04') + offset, value)
            with self.subTest(offset=offset):
                self.assertNotEqual(self.run_zip(good, mutate=change).returncode, 0)

    def test_existing_lanes(self):
        self.assertEqual(self.run_zip([('site.tgz', b'a')], mode='--reviewed-preview').returncode, 0)
        self.assertEqual(self.run_zip([('build-raw/', b''), ('build-raw/site.tgz', b'a'),
                                       ('deployment-manifest.json', b'{}')], mode=None).returncode, 0)


if __name__ == '__main__':
    unittest.main()
