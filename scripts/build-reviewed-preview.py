"""Build and freeze the admitted website source with local Preview settings."""

from collections import Counter
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
from threading import Lock, Thread

REPOSITORY = "Ryan-AI-Studios/ledgerful-web"
REPOSITORY_ID = "1280786427"
REF = "refs/heads/main"
WORKFLOW = ".github/workflows/vercel-preview-reviewed.yml"
CLI_VERSION = "58.1.0"

PROJECT = {
    "orgId": "team_build_only",
    "projectId": "prj_build_only",
    "settings": {
        "createdAt": 1782510180886,
        "framework": "nextjs",
        "nodeVersion": "24.x",
        "rootDirectory": None,
        "outputDirectory": None,
        "installCommand": None,
        "buildCommand": None,
        "devCommand": None,
        "directoryListing": False,
    },
}


class RejectAPI(BaseHTTPRequestHandler):
    def reject(self):
        category = "account" if self.command == "GET" and self.path == "/v2/user" else "other"
        with self.server.request_lock:
            self.server.requests[category] += 1
        body = b'{"error":{"code":"forbidden","message":"Build proof API sink"}}'
        self.send_response(403)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    do_GET = do_HEAD = do_POST = do_PUT = do_DELETE = do_PATCH = do_OPTIONS = reject

    def log_message(self, _format, *_args):
        pass


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def run(*argv, env, cwd=None, quiet=False):
    subprocess.run(argv, env=env, cwd=cwd, stdin=subprocess.DEVNULL, check=True,
                   stdout=subprocess.DEVNULL if quiet else None)


def build(env):
    # The CLI's project API resolver points at this rejecting loopback endpoint.
    with ThreadingHTTPServer(("127.0.0.1", 0), RejectAPI) as server:
        server.requests = Counter()
        server.request_lock = Lock()
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            api = f"http://127.0.0.1:{server.server_port}"
            run("vercel", "--api", api, "build", env=env)
        finally:
            server.shutdown()
            thread.join()
        with server.request_lock:
            account_probes = server.requests["account"]
            other_requests = server.requests["other"]
        require(account_probes > 0, "startup account check did not reach the API sink")
        require(other_requests == 0, "CLI attempted an additional project API call")
        return account_probes


def main():
    source = os.environ["PREVIEW_SOURCE_SHA"]
    workflow_sha = os.environ["GITHUB_WORKFLOW_SHA"]
    require(
        os.environ.get("GITHUB_ACTIONS") == "true"
        and os.environ.get("GITHUB_REPOSITORY") == REPOSITORY
        and os.environ.get("GITHUB_REPOSITORY_ID") == REPOSITORY_ID
        and os.environ.get("GITHUB_REF") == REF
        and os.environ.get("GITHUB_REF_PROTECTED") == "true"
        and os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
        and os.environ.get("GITHUB_WORKFLOW_REF") == f"{REPOSITORY}/{WORKFLOW}@{REF}"
        and os.environ.get("GITHUB_SHA") == workflow_sha
        and re.fullmatch(r"[0-9a-f]{40}", workflow_sha)
        and re.fullmatch(r"[0-9a-f]{40}", source),
        "wrong protected Preview build context",
    )
    site = Path.cwd()
    freeze = Path(__file__).with_name("freeze-vercel-output.sh").resolve()
    require(not freeze.is_relative_to(site), "freeze helper must be outside the candidate checkout")
    with TemporaryDirectory(prefix="ledgerful-reviewed-preview-") as home:
        env = {
            "PATH": os.environ["PATH"],
            "HOME": home,
            "XDG_CONFIG_HOME": str(Path(home) / ".config"),
            "XDG_STATE_HOME": str(Path(home) / ".local" / "state"),
            "CI": "1",
            "GIT_CONFIG_NOSYSTEM": "1",
            "GITHUB_SHA": source,
            "VERCEL_ENV": "preview",
            "VERCEL_GIT_COMMIT_SHA": source,
            "NEXT_PUBLIC_ALLOW_INDEXING": "false",
            "NEXT_PUBLIC_SITE_URL": "https://www.ledgerful.dev",
            "VERCEL_TELEMETRY_DISABLED": "1",
            "NEXT_TELEMETRY_DISABLED": "1",
            "NO_UPDATE_NOTIFIER": "1",
        }
        head = subprocess.check_output(["git", "rev-parse", "HEAD"], env=env, text=True).strip()
        require(head == source, "website checkout differs from pinned source")
        run("git", "diff", "--exit-code", "HEAD", env=env)
        version = subprocess.check_output(
            ["vercel", "--version"], env=env, stderr=subprocess.STDOUT, text=True
        )
        require(re.search(rf"(?<![\d.]){re.escape(CLI_VERSION)}(?![\d.])", version), "wrong CLI version")

        project = Path(".vercel/project.json")
        project.parent.mkdir()
        project_bytes = (json.dumps(PROJECT, sort_keys=True) + "\n").encode("ascii")
        with project.open("xb") as stream:
            stream.write(project_bytes)

        context = ("node", "scripts/verify-indexing-artifact.mjs", "--target", "preview",
                   "--build-context", "preview-build-context.json",
                   "--allow-indexing-source", "readable")
        run(*context, "--context-only", env=env)
        account_probes = build(env)
        require(project.read_bytes() == project_bytes, "build rewrote the supplied settings")
        require(not any(project.parent.glob(".env*")), "build populated provider environment files")
        config = Path(".vercel/output/config.json").read_bytes()
        require(json.loads(config)["version"] == 3, "unexpected prebuilt output schema")
        require(Path(".next/BUILD_ID").read_text(encoding="utf-8").strip() == source,
                "Next build ID differs from the candidate commit")
        run("bash", freeze, "stage", env=env, cwd=site)
        run("npm", "run", "check:indexing", "--", "--target", "preview", env=env)
        run("npm", "run", "check:bundle-secrets", env=env)
        run(*context, env=env)
        run("node", "scripts/check-csp-output.mjs", "--style-mode", "strict", env=env)
        run("node", "scripts/check-deployment-artifacts.mjs", "--sha", source,
            "--package", ".vercel/output", "--style-mode", "strict", env=env, quiet=True)
        archive = site / "site.tgz"
        require(not archive.exists() and not archive.is_symlink(), "archive output already exists")
        # Keep the trusted link and budget check adjacent to packing.
        run("bash", freeze, "check-links", "--reviewed-preview", env=env, cwd=site)
        run("bash", freeze, "archive", "--reviewed-preview", env=env, cwd=site)

        receipt = {
            "workflow_commit": workflow_sha,
            "source_commit": source,
            "cli_version": CLI_VERSION,
            "settings_sha256": sha256(project_bytes).hexdigest(),
            "output_config_sha256": sha256(config).hexdigest(),
            "startup_account_probes_denied": account_probes,
            "other_cli_project_api_requests": 0,
            "preview_indexing_and_csp": "passed",
            "prebuilt_structure": "passed",
        }
        print(json.dumps(receipt, sort_keys=True))


if __name__ == "__main__":
    main()
