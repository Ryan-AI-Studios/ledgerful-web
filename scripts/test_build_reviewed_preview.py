import ast
from contextlib import chdir, redirect_stdout
import importlib.util
import io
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
            "GITHUB_REF_PROTECTED": "true", "GITHUB_EVENT_NAME": "workflow_dispatch",
            "GITHUB_WORKFLOW_SHA": workflow, "GITHUB_SHA": workflow,
            "GITHUB_WORKFLOW_REF": f"{BUILDER.REPOSITORY}/{BUILDER.WORKFLOW}@{BUILDER.REF}",
        }
        commands = []

        def run(*argv, **options):
            commands.append((argv, options.get("cwd")))
            if fail_final_check and argv == ("bash", FREEZE, "check-links"):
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
            (("bash", FREEZE, "check-links"), site),
            (("bash", FREEZE, "archive"), site),
        ])
        self.assertEqual([argv[2] for argv, _ in commands if argv[0] == "bash"],
                         ["stage", "check-links", "archive"])
        self.assertEqual([argv[0] for argv, _ in commands[3:-2]],
                         ["npm", "npm", "node", "node", "node"])

    def test_failed_final_link_check_stops_before_archive(self):
        site, commands = self.exercise_builder(fail_final_check=True)
        self.assertEqual(commands[-1], (("bash", FREEZE, "check-links"), site))
        self.assertFalse(any(argv == ("bash", FREEZE, "archive") for argv, _ in commands))

    def test_freeze_uses_isolated_stdlib_python_in_each_branch(self):
        source = FREEZE.read_text(encoding="utf-8")
        blocks = re.findall(r"^python3([^\n]*) <<'PY'\n(.*?)^PY$", source, re.MULTILINE | re.DOTALL)
        self.assertEqual(len(blocks), 3)
        for args, body in blocks:
            self.assertEqual(args.split(), ["-I", "-B", "-S", "-"])
            for node in ast.walk(ast.parse(body)):
                if isinstance(node, ast.Import):
                    for imported in node.names:
                        self.assertIn(imported.name.split(".")[0], sys.stdlib_module_names)
                elif isinstance(node, ast.ImportFrom):
                    self.assertEqual(node.level, 0)
                    self.assertIn(node.module.split(".")[0], sys.stdlib_module_names)


if __name__ == "__main__":
    unittest.main()
