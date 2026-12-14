import ast
from contextlib import chdir, redirect_stdout
from http.client import HTTPConnection
import importlib.util
import io
import os
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch


SCRIPTS = Path(__file__).resolve().parent
FREEZE = SCRIPTS / "freeze-vercel-output.sh"
SPEC = importlib.util.spec_from_file_location("preview_builder", SCRIPTS / "build-reviewed-preview.py")
BUILDER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BUILDER)


class PreviewFreezeTests(unittest.TestCase):
    def exercise_builder(self, *, fail_final_check=False):
        source = "1" * 40
        workflow = "2" * 40
        env = {
            "PATH": "fabricated", "PREVIEW_SOURCE_SHA": source, "GITHUB_ACTIONS": "true",
            "GITHUB_REPOSITORY": BUILDER.REPOSITORY, "GITHUB_REF": BUILDER.REF,
            "GITHUB_REPOSITORY_ID": BUILDER.REPOSITORY_ID,
            "GITHUB_REF_PROTECTED": "true", "GITHUB_EVENT_NAME": "workflow_dispatch",
            "GITHUB_WORKFLOW_SHA": workflow, "GITHUB_SHA": workflow,
            "GITHUB_WORKFLOW_REF": f"{BUILDER.REPOSITORY}/{BUILDER.WORKFLOW}@{BUILDER.REF}",
        }
        commands = []

        def run(*argv, **options):
            commands.append((argv, options.get("cwd")))
            if fail_final_check and argv == ("bash", FREEZE, "check-links", "--reviewed-preview"):
                raise subprocess.CalledProcessError(1, argv)

        def build(_):
            output = Path(".vercel/output")
            output.mkdir()
            (output / "config.json").write_text('{"version": 3}', encoding="utf-8")
            Path(".next").mkdir()
            Path(".next/BUILD_ID").write_text(source, encoding="utf-8")
            return 1

        with TemporaryDirectory() as directory:
            site = Path(directory).resolve()
            with (chdir(site), patch.dict(BUILDER.os.environ, env, clear=True),
                  patch.object(BUILDER.subprocess, "check_output",
                               side_effect=[source, BUILDER.CLI_VERSION]),
                  patch.object(BUILDER, "run", run), patch.object(BUILDER, "build", build),
                  redirect_stdout(io.StringIO())):
                if fail_final_check:
                    with self.assertRaises(subprocess.CalledProcessError):
                        BUILDER.main()
                else:
                    BUILDER.main()
        return site, commands

    def test_final_trusted_link_check_follows_candidate_checks_and_precedes_archive(self):
        site, commands = self.exercise_builder()
        self.assertEqual(commands[-2:], [
            (("bash", FREEZE, "check-links", "--reviewed-preview"), site),
            (("bash", FREEZE, "archive", "--reviewed-preview"), site),
        ])
        self.assertEqual([argv[2] for argv, _ in commands if argv[0] == "bash"],
                         ["stage", "check-links", "archive"])
        self.assertEqual([argv[0] for argv, _ in commands[3:-2]],
                         ["npm", "npm", "node", "node", "node"])

    def test_failed_final_link_check_stops_before_archive(self):
        site, commands = self.exercise_builder(fail_final_check=True)
        self.assertEqual(commands[-1], (("bash", FREEZE, "check-links", "--reviewed-preview"), site))
        self.assertFalse(any(argv == ("bash", FREEZE, "archive", "--reviewed-preview") for argv, _ in commands))

    def test_freeze_uses_isolated_stdlib_python_in_each_branch(self):
        source = FREEZE.read_text(encoding="utf-8")
        blocks = re.findall(r"^ *python3([^\n]*) <<'PY'\n(.*?)^PY$", source, re.MULTILINE | re.DOTALL)
        self.assertEqual(len(blocks), 4)
        for args, body in blocks:
            self.assertEqual(args.split()[:4], ["-I", "-B", "-S", "-"])
            for node in ast.walk(ast.parse(body)):
                if isinstance(node, ast.Import):
                    for imported in node.names:
                        self.assertIn(imported.name.split(".")[0], sys.stdlib_module_names)
                elif isinstance(node, ast.ImportFrom):
                    self.assertEqual(node.level, 0)
                    self.assertIn(node.module.split(".")[0], sys.stdlib_module_names)

    def test_rejecting_api_only_allows_account_probe_as_build_evidence(self):
        def probe(*argv, **_options):
            port = int(argv[2].rsplit(":", 1)[1])
            connection = HTTPConnection("127.0.0.1", port, timeout=2)
            try:
                for route in routes:
                    connection.request("GET", route)
                    response = connection.getresponse()
                    self.assertEqual(response.status, 403)
                    response.read()
            finally:
                connection.close()

        with patch.object(BUILDER, "run", probe):
            routes = ["/v2/user"]
            self.assertEqual(BUILDER.build({}), 1)
            routes = ["/v2/user", "/health"]
            with self.assertRaisesRegex(RuntimeError, "additional project API call"):
                BUILDER.build({})


class ReviewedCspFreezeTests(unittest.TestCase):
    def setUp(self):
        self.source = FREEZE.read_text(encoding="utf-8")
        guard = self.source.split("check_reviewed_csp() {\n", 1)[1].split("\n}\n", 1)[0]
        self.guard = guard.split("<<'PY'\n", 1)[1].split("\nPY", 1)[0]
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.site = Path(temporary.name)
        self.root = self.site / ".csp"
        self.manifest = self.root / "csp-script-hashes.json"

    def guard_result(self):
        return subprocess.run([sys.executable, "-I", "-B", "-S", "-"], input=self.guard,
                              cwd=self.site, capture_output=True, text=True, check=False)

    def test_both_reviewed_freeze_commands_check_csp_before_filesystem_processing(self):
        for phase in ("check-links", "archive"):
            case = self.source.split(f"  {phase})\n", 1)[1]
            self.assertLess(case.index("\ncheck_reviewed_csp\n"), case.index("python3"))
        self.assertIn('if [[ "$reviewed_preview" == 0 ]]', self.source)

    def test_guard_accepts_only_the_regular_bounded_manifest(self):
        self.assertNotEqual(self.guard_result().returncode, 0)
        self.root.mkdir()
        self.assertNotEqual(self.guard_result().returncode, 0)
        self.manifest.write_bytes(b"{}")
        self.assertEqual(self.guard_result().returncode, 0)
        extra = self.root / "notes.txt"
        extra.write_bytes(b"note")
        self.assertNotEqual(self.guard_result().returncode, 0)
        extra.unlink()
        self.manifest.write_bytes(b"")
        self.assertNotEqual(self.guard_result().returncode, 0)
        with self.manifest.open("wb") as stream:
            stream.truncate((32 << 20) + 1)
        self.assertNotEqual(self.guard_result().returncode, 0)
        self.manifest.unlink()
        self.manifest.mkdir()
        self.assertNotEqual(self.guard_result().returncode, 0)

    def test_guard_refuses_a_manifest_with_a_second_hardlink(self):
        self.root.mkdir()
        other = self.site / "fixture.json"
        other.write_bytes(b"{}")
        try:
            os.link(other, self.manifest)
        except OSError as error:
            self.skipTest(f"hardlinks unavailable: {error}")
        self.assertNotEqual(self.guard_result().returncode, 0)

    def test_guard_refuses_symlinked_root_and_manifest(self):
        other = self.site / "inert"
        other.mkdir()
        (other / self.manifest.name).write_bytes(b"{}")
        try:
            self.root.symlink_to(other, target_is_directory=True)
        except OSError as error:
            self.skipTest(f"symlinks unavailable: {error}")
        self.assertNotEqual(self.guard_result().returncode, 0)
        self.root.unlink()
        self.root.mkdir()
        self.manifest.symlink_to(other / self.manifest.name)
        self.assertNotEqual(self.guard_result().returncode, 0)


if __name__ == "__main__":
    unittest.main()
