import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts' / 'verify-vercel-file-maps.py'
PLACEHOLDER = SCRIPT.parent.parent / '.env.example'

class ReviewedMapTests(unittest.TestCase):
    def run_case(self, destination, source='_mapped/example.txt', placeholder=None, reviewed=True):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            function = root / '.vercel/output/functions/index.func'
            function.mkdir(parents=True)
            (root / '.vercel/output/config.json').write_text('{}', encoding='utf-8')
            mapped = root / '_mapped'
            mapped.mkdir()
            target = root / source
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(b'ordinary' if placeholder is None else placeholder)
            (function / '.vc-config.json').write_text(json.dumps({'filePathMap': {destination: source}}), encoding='utf-8')
            env = dict(os.environ, DEPLOY_DIR=str(root))
            return subprocess.run([sys.executable, '-I', '-B', '-S', str(SCRIPT),
                                   *(['--reviewed-preview'] if reviewed else [])],
                                  env=env, capture_output=True, text=True, check=False)

    def test_ordinary_paths_and_exact_trusted_placeholder_pass(self):
        self.assertEqual(self.run_case('server/chunk.js').returncode, 0)
        result = self.run_case('.env.example', '_mapped/.env.example', PLACEHOLDER.read_bytes())
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_reserved_components_are_refused_at_any_depth_and_case(self):
        for destination in ('.env', 'nested/.ENV.production', 'a/.npmrc/x', 'a/id_rsa',
                            'a/certificate.PEM', 'nested/.netrc', 'a/signer.key'):
            with self.subTest(destination=destination):
                self.assertNotEqual(self.run_case(destination).returncode, 0)

    def test_placeholder_requires_exact_destination_source_and_bytes(self):
        expected = PLACEHOLDER.read_bytes()
        for destination, source, content in (
            ('nested/.env.example', '_mapped/.env.example', expected),
            ('.env.example', '_mapped/example.txt', expected),
            ('.env.example', '_mapped/.env.example', b'different'),
        ):
            with self.subTest(destination=destination, source=source):
                self.assertNotEqual(self.run_case(destination, source, content).returncode, 0)

    def test_reviewed_separator_and_control_characters_are_refused(self):
        for destination in ('folder\\name', 'folder/na\x7fme'):
            with self.subTest(destination=destination):
                self.assertNotEqual(self.run_case(destination).returncode, 0)

    def test_legacy_profile_preserves_previous_mapping_behavior(self):
        self.assertEqual(self.run_case('.env', reviewed=False).returncode, 0)

if __name__ == '__main__':
    unittest.main()
