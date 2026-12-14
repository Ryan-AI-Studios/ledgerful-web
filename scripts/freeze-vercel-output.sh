#!/usr/bin/env bash

# Stage and freeze a Vercel output tree from the current project root.
# The inline Python uses only the standard library and runs in isolation.
usage() {
    printf "%s\n" "Usage: freeze-vercel-output.sh stage|check-links|archive [--reviewed-preview]" >&2
    exit 2
}

reviewed_preview=0
if [[ $# -eq 2 && "$2" == "--reviewed-preview" && ("$1" == "check-links" || "$1" == "archive") ]]; then
    reviewed_preview=1
elif [[ $# -ne 1 ]]; then
    usage
fi

check_reviewed_csp() {
    if [[ "$reviewed_preview" == 0 ]]; then
        return
    fi
    python3 -I -B -S - <<'PY'
import os
import stat

root = ".csp"
name = "csp-script-hashes.json"
def reparse(info):
    return getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT


try:
    directory = os.lstat(root)
    if not stat.S_ISDIR(directory.st_mode) or reparse(directory):
        raise ValueError("expected a real .csp directory")
    with os.scandir(root) as entries:
        entry = next(entries, None)
        if entry is None or entry.name != name or next(entries, None) is not None:
            raise ValueError("expected only csp-script-hashes.json in .csp")
    info = os.lstat(os.path.join(root, name))
    if (not stat.S_ISREG(info.st_mode) or reparse(info) or info.st_nlink != 1
            or not 0 < info.st_size <= (32 << 20)):
        raise ValueError("expected a bounded, singly linked regular csp-script-hashes.json")
except (OSError, ValueError) as error:
    raise SystemExit(f"refusing reviewed Preview CSP contents: {error}") from None
PY
}

case "${1-}" in
  stage)
set -euo pipefail
# Fresh staging every run: a stale file here would ship in the
# archive and in Vercel's walk.
rm -rf _mapped
python3 -I -B -S - <<'PY'
import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile

MAX_FILE_BYTES = 1 << 30
MAX_MAPPED_BYTES = 4 << 30
MAPPED = "_mapped"
ALLOWED_PREFIXES = ("node_modules/", ".next/", "public/", "src/")
ALLOWED_ROOT_FILES = {"package.json", ".env.example"}

for candidate in (".vercel", ".vercel/output", ".vercel/output/functions"):
    if os.path.islink(candidate):
        print(f"refusing: {candidate} is a symlink", file=sys.stderr)
        sys.exit(1)
if os.path.islink("node_modules"):
    print("refusing: node_modules is a symlink", file=sys.stderr)
    sys.exit(1)

root = os.path.realpath(".vercel/output")
project = os.path.realpath(".")
failures = []


def reject_constant(value):
    raise ValueError(f"non-JSON constant {value}")


def inside(base, path):
    return os.path.commonpath([base, os.path.abspath(path)]) == base


def symlink_in_path(base, path):
    current = os.path.abspath(base)
    for part in os.path.relpath(os.path.abspath(path), current).split(os.sep):
        if part in ("", "."):
            continue
        current = os.path.join(current, part)
        if os.path.islink(current):
            return current
    return None


CREDENTIAL_NAMES = {
    ".npmrc",
    ".netrc",
    ".git-credentials",
    "id_rsa",
    "id_ed25519",
}
CREDENTIAL_SUFFIXES = (".pem", ".key", ".p12", ".pfx", ".keystore")


def original_source(source):
    prefix = f"{MAPPED}/"
    return source[len(prefix):] if source.startswith(prefix) else source


def ancestor_paths(path):
    parts = path.split("/")
    return ["/".join(parts[: index ]) for index in range(1, len(parts))]


def allowed_source(source):
    name = source.rsplit("/", 1)[-1]
    if name.startswith(".env") and source != ".env.example":
        return False
    if name in CREDENTIAL_NAMES or name.endswith(CREDENTIAL_SUFFIXES):
        return False
    if source in ALLOWED_ROOT_FILES:
        return True
    return any(source.startswith(prefix) for prefix in ALLOWED_PREFIXES)


def read_config(config_path):
    config_stat = os.lstat(config_path)
    if stat.S_ISLNK(config_stat.st_mode):
        raise ValueError("config is a symlink")
    if not stat.S_ISREG(config_stat.st_mode):
        raise ValueError("config is not a regular file")
    with open(config_path, encoding="utf-8") as handle:
        parsed = json.loads(handle.read(), parse_constant=reject_constant)
    if not isinstance(parsed, dict):
        raise ValueError("config is not a JSON object")
    return parsed


def write_config(config_path, config):
    descriptor, temporary = tempfile.mkstemp(
        dir=os.path.dirname(config_path), prefix=".vc-config.", suffix=".tmp"
    )
    with os.fdopen(descriptor, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(config, handle, indent=2, allow_nan=False)
        handle.write("\n")
    os.replace(temporary, config_path)


# The committed placeholder is the only dotenv-shaped file allowed.
placeholder = subprocess.run(
    ["git", "show", "HEAD:.env.example"],
    capture_output=True,
    text=False,
    check=False,
)
placeholder_bytes = placeholder.stdout if placeholder.returncode == 0 else None

# 1. Collect the unique sources and validate each one.
sources = {}
hardlinked = set()
declared_destinations = {}
configs = 0
for dirpath, dirnames, filenames in os.walk(os.path.join(root, "functions")):
    if ".vc-config.json" in dirnames:
        failures.append(f"{dirpath}/.vc-config.json is a directory")
        continue
    if ".vc-config.json" not in filenames:
        continue
    config_path = os.path.join(dirpath, ".vc-config.json")
    try:
        config = read_config(config_path)
    except ValueError as error:
        failures.append(f"{config_path}: {error}")
        continue
    if "filePathMap" not in config:
        continue
    mapping = config.get("filePathMap")
    if not isinstance(mapping, dict):
        failures.append(f"{config_path}: filePathMap is not a JSON object")
        continue
    configs += 1
    for destination, source in mapping.items():
        if not isinstance(destination, str) or not isinstance(source, str):
            failures.append(f"{config_path}: non-string mapping entry")
            continue
        if os.path.isabs(destination) or ".." in destination.split("/"):
            failures.append(f"{config_path}: unsafe destination {destination!r}")
            continue
        if any(part in ("", ".") for part in destination.split("/")):
            failures.append(f"{config_path}: destination is not a canonical path: {destination!r}")
            continue
        destination_path = os.path.join(dirpath, destination)
        if os.path.isdir(destination_path):
            failures.append(f"{config_path}: destination collides with a directory: {destination!r}")
            continue
        parent_collision = False
        ancestor = os.path.dirname(destination_path)
        while ancestor and ancestor != dirpath and ancestor.startswith(dirpath):
            if os.path.exists(ancestor) and not os.path.isdir(ancestor):
                parent_collision = True
                break
            ancestor = os.path.dirname(ancestor)
        if parent_collision:
            failures.append(
                f"{config_path}: destination parent is not a directory: {destination!r}"
            )
            continue
        declared = declared_destinations.setdefault(dirpath, set())
        if destination in declared:
            failures.append(f"{config_path}: duplicate destination {destination!r}")
            continue
        if any(part in ("", ".", "..") for part in destination.split("/")):
            failures.append(f"{config_path}: destination is not canonical: {destination!r}")
            continue
        if any(ord(ch) < 0x20 or 0x7F <= ord(ch) <= 0x9F for ch in destination):
            failures.append(f"{config_path}: control character in destination {destination!r}")
            continue
        if any(ancestor in declared for ancestor in ancestor_paths(destination)):
            failures.append(
                f"{config_path}: destination is nested under another destination: {destination!r}"
            )
            continue
        declared.add(destination)
        if os.path.isabs(source) or ".." in source.split("/"):
            failures.append(f"{config_path}: unsafe source {source!r}")
            continue
        source = original_source(source)
        if any(part in ("", ".", "..") for part in source.split("/")):
            failures.append(f"{config_path}: source is not a canonical path: {source!r}")
            continue
        if not allowed_source(source):
            failures.append(f"{config_path}: source is not an allowed build file: {source!r}")
            continue

        try:
            source_real = os.path.realpath(os.path.join(project, source), strict=True)
        except OSError as error:
            failures.append(f"{config_path}: source {source!r}: {error}")
            continue
        if not inside(project, source_real):
            failures.append(f"{config_path}: source escapes the project: {source!r}")
            continue
        if not os.path.isfile(source_real):
            failures.append(f"{config_path}: source is not a regular file: {source!r}")
            continue
        resolved_relative = os.path.relpath(source_real, project).replace(os.sep, "/")
        if not allowed_source(resolved_relative):
            failures.append(
                f"{config_path}: source resolves to a blocked path: {resolved_relative!r}"
            )
            continue
        if source == ".env.example" and resolved_relative != ".env.example":
            failures.append(
                f"{config_path}: .env.example resolves to {resolved_relative!r}"
            )
            continue
        if resolved_relative == ".env.example":
            try:
                if placeholder_bytes is None:
                    failures.append(
                        f"{config_path}: .env.example has no committed placeholder"
                    )
                    continue
                if os.path.getsize(source_real) > len(placeholder_bytes):
                    failures.append(
                        f"{config_path}: .env.example differs from the committed placeholder"
                    )
                    continue
                with open(source_real, "rb") as handle:
                    if handle.read(len(placeholder_bytes) + 1) != placeholder_bytes:
                        failures.append(
                            f"{config_path}: .env.example differs from the committed placeholder"
                        )
                        continue
            except OSError as error:
                failures.append(f"{config_path}: .env.example: {error}")
                continue
        size = os.path.getsize(source_real)
        if size > MAX_FILE_BYTES:
            failures.append(f"{config_path}: source is too large: {source!r}")
            continue
        # A hardlinked source is allowed only when its bytes are the
        # committed blob at that path: the real Next build hardlinks
        # public assets, and a link to an untracked secret must still
        # be refused. Compare in bounded chunks after the size check.
        if os.stat(source_real).st_nlink > 1:
            tracked_size = subprocess.run(
                ["git", "cat-file", "-s", f"HEAD:{source}"],
                capture_output=True,
                text=True,
                check=False,
            )
            if tracked_size.returncode != 0 or tracked_size.stdout.strip() != str(size):
                failures.append(
                    f"{config_path}: hardlinked source is not the committed blob: {source!r}"
                )
                continue
            reader = subprocess.Popen(
                ["git", "cat-file", "blob", f"HEAD:{source}"],
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
            )
            matches = True
            try:
                with open(source_real, "rb") as handle:
                    while True:
                        left = handle.read(1 << 20)
                        right = reader.stdout.read(1 << 20)
                        if left != right:
                            matches = False
                            break
                        if not left:
                            break
            finally:
                reader.stdout.close()
                reader.wait()
            if not matches or reader.returncode != 0:
                failures.append(
                    f"{config_path}: hardlinked source is not the committed blob: {source!r}"
                )
                continue
            hardlinked.add(source)
        if os.path.isfile(destination_path):
            if os.path.getsize(destination_path) != os.path.getsize(source_real):
                failures.append(
                    f"{config_path}: destination already has different bytes: {destination!r}"
                )
                continue
            differs = False
            with open(destination_path, "rb") as have, open(source_real, "rb") as want:
                while True:
                    left = have.read(1 << 20)
                    right = want.read(1 << 20)
                    if left != right:
                        differs = True
                        break
                    if not left:
                        break
            if differs:
                failures.append(
                    f"{config_path}: destination already has different bytes: {destination!r}"
                )
                continue
        sources[source] = source_real

# A destination that is a parent of another is caught by checking
# each entry's ancestors against the whole set: O(destinations x
# depth), not the quadratic pair check (693,090 entries).
for function_dir, destinations in declared_destinations.items():
    for destination in destinations:
        for ancestor in ancestor_paths(destination):
            if ancestor in destinations:
                failures.append(
                    f"{function_dir}: destination {ancestor!r} is a parent of {destination!r}"
                )
                break

# 2. Stage each unique source once, preserving its mode.
mapped_root = os.path.join(project, MAPPED)
os.makedirs(mapped_root, exist_ok=True)
total = 0
for source, source_real in sources.items():
    size = os.path.getsize(source_real)
    total += size
    if total > MAX_MAPPED_BYTES:
        failures.append("mapped sources exceed the total byte budget")
        break
    destination = os.path.join(mapped_root, source)
    if not inside(mapped_root, destination):
        failures.append(f"mapped destination escapes the staging root: {source!r}")
        continue
    os.makedirs(os.path.dirname(destination), exist_ok=True)
    shutil.copy2(source_real, destination)
    os.chmod(destination, os.stat(source_real).st_mode & 0o777)
    if source in hardlinked:
        # Re-verify the copy: the validation above closed the file,
        # and a write through another link could have changed it.
        reader = subprocess.Popen(
            ["git", "cat-file", "blob", f"HEAD:{source}"],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
        )
        matches = True
        try:
            with open(destination, "rb") as handle:
                while True:
                    left = handle.read(1 << 20)
                    right = reader.stdout.read(1 << 20)
                    if left != right:
                        matches = False
                        break
                    if not left:
                        break
        finally:
            reader.stdout.close()
            reader.wait()
        if not matches or reader.returncode != 0:
            failures.append(f"staged copy is not the committed blob: {source!r}")
            continue

# 3. Rewrite each map's source value to the staged copy.
rewritten_entries = 0
for dirpath, dirnames, filenames in os.walk(os.path.join(root, "functions")):
    if ".vc-config.json" not in filenames:
        continue
    config_path = os.path.join(dirpath, ".vc-config.json")
    try:
        config = read_config(config_path)
    except ValueError as error:
        failures.append(f"{config_path}: {error}")
        continue
    mapping = config.get("filePathMap")
    if not isinstance(mapping, dict):
        continue
    rewritten = dict(config)
    rewritten_map = dict(mapping)
    failed = False
    for destination, source in mapping.items():
        original = original_source(source)
        staged = f"{MAPPED}/{original}"
        if original not in sources:
            failures.append(f"{config_path}: source was not staged: {original!r}")
            failed = True
            continue
        rewritten_map[destination] = staged
        rewritten_entries += 1
    if failed:
        continue
    rewritten["filePathMap"] = rewritten_map
    if rewritten != config:
        write_config(config_path, rewritten)

# 4. Every map must now point into the staging tree.
for dirpath, dirnames, filenames in os.walk(root):
    if ".vc-config.json" in dirnames:
        failures.append(f"{dirpath}/.vc-config.json is a directory")
    if ".vc-config.json" not in filenames:
        continue
    config_path = os.path.join(dirpath, ".vc-config.json")
    try:
        config = read_config(config_path)
    except ValueError as error:
        failures.append(f"{config_path}: {error}")
        continue
    if "filePathMap" not in config:
        continue
    mapping = config["filePathMap"]
    if not isinstance(mapping, dict):
        failures.append(f"{config_path}: filePathMap is not a JSON object")
        continue
    for destination, source in mapping.items():
        if not isinstance(destination, str):
            failures.append(f"{config_path}: non-string destination")
            continue
        if os.path.isabs(destination) or any(
            part in ("", ".", "..") for part in destination.split("/")
        ):
            failures.append(f"{config_path}: destination is not canonical: {destination!r}")
            continue
        if any(ord(ch) < 0x20 or 0x7F <= ord(ch) <= 0x9F for ch in destination):
            failures.append(f"{config_path}: control character in destination {destination!r}")
            continue
        if not isinstance(source, str) or not source.startswith(f"{MAPPED}/"):
            failures.append(f"{config_path}: unmapped source {source!r}")
            continue
        if ".." in source.split("/"):
            failures.append(f"{config_path}: traversing source {source!r}")
            continue
        stripped = source[len(MAPPED) + 1:]
        if stripped not in sources:
            failures.append(f"{config_path}: source was not staged by this run: {source!r}")
            continue
        staged = os.path.join(project, source)
        if not os.path.isfile(staged):
            failures.append(f"{config_path}: staged source missing: {source!r}")

if failures:
    print("refusing: the build output cannot be made self-contained", file=sys.stderr)
    for failure in failures:
        print(f"  {failure}", file=sys.stderr)
    sys.exit(1)
print(
    f"staged {len(sources)} unique sources for {rewritten_entries} map entries across {configs} configs"
)
PY
    ;;
  check-links)
set -euo pipefail
# Vercel's output can alias a function directory with a symlink (for
# example `functions/x.rsc.func -> x.func`). The deploy-side extractor
# in `deploy-prebuilt.yml` refuses symlinks and hardlinks, as 0612
# section 3.2 requires, so the archive must contain neither. Reject a
# link that dangles, loops or points outside the output first, then
# dereference while packing so aliases are materialized as files.
check_reviewed_csp
python3 -I -B -S - "$reviewed_preview" <<'PY'
import os
import sys

output = ".vercel/output"
# The output tree must be the one inside this checkout. A symlink at
# either level would move the containment boundary to its target and
# let files outside the build tree be archived as regular members.
for candidate in (".vercel", output):
    if os.path.islink(candidate):
        print(f"refusing: {candidate} is a symlink", file=sys.stderr)
        sys.exit(1)
root = os.path.realpath(output)
roots = [root]
if os.path.islink("_mapped"):
    print("refusing: _mapped is a symlink", file=sys.stderr)
    sys.exit(1)
if os.path.isdir("_mapped"):
    roots.append(os.path.realpath("_mapped"))
if sys.argv[1] == "1":
    roots.append(os.path.realpath(".csp"))
checkout = os.path.realpath(os.getcwd())
if os.path.commonpath([checkout, root]) != checkout:
    print(f"refusing: {output} resolves outside the checkout", file=sys.stderr)
    sys.exit(1)
if not os.path.isdir(root):
    print("refusing: .vercel/output is not a directory", file=sys.stderr)
    sys.exit(1)
failures = []

# 1. Every link must resolve, strictly, to something inside the
#    output. strict=True turns a dangling link and a direct
#    link-to-link loop into an OSError instead of a silent path.
for tree in roots:
    for dirpath, dirnames, filenames in os.walk(tree, followlinks=False):
        for name in dirnames + filenames:
            path = os.path.join(dirpath, name)
            if not os.path.islink(path):
                continue
            try:
                target = os.path.realpath(path, strict=True)
            except OSError as error:
                failures.append(f"{path}: {error}")
                continue
            if os.path.commonpath([tree, target]) != tree:
                failures.append(f"{path}: target escapes the output tree")

# 2. No directory cycle, which tar --dereference cannot detect: it
#    would recurse through `self -> .` or `a/to_b -> ../b` until the
#    path length or the disk gives out. The same walk adds up what
#    dereferencing will actually materialize: a chain of alias
#    directories multiplies the tree at every level, and the archive
#    budgets only apply after packing, so an acyclic DAG can exhaust
#    the runner first.
#
#    Each canonical directory's own totals are memoized, so the walk
#    stays O(directories + links); a parent sums one contribution per
#    edge, which is exactly what tar will copy for that alias.
MAX_MEMBERS = 200_000
MAX_FILE_BYTES = 1 << 30
MAX_TOTAL_BYTES = 4 << 30

class Budget(Exception):
    pass

visiting = set()
memo = {}

def totals(directory):
    real = os.path.realpath(directory)
    if real in visiting:
        raise Budget(f"{directory}: directory cycle through {real}")
    if real in memo:
        return memo[real]
    visiting.add(real)
    # The directory itself is an archive member, so an empty alias
    # chain still costs one member per materialized path.
    members = 1
    size = 0
    with os.scandir(directory) as entries:
        for entry in entries:
            try:
                if entry.is_dir(follow_symlinks=True):
                    child_members, child_size = totals(entry.path)
                    members += child_members
                    size += child_size
                elif entry.is_file(follow_symlinks=True):
                    child_size = entry.stat(follow_symlinks=True).st_size
                    if child_size > MAX_FILE_BYTES:
                        raise Budget(f"{entry.path}: file is too large ({child_size} bytes)")
                    members += 1
                    size += child_size
                else:
                    raise Budget(f"{entry.path}: unsupported entry type")
            except OSError as error:
                raise Budget(f"{entry.path}: {error}")
    visiting.discard(real)
    if members > MAX_MEMBERS:
        raise Budget(f"dereferencing exceeds the member budget ({members} members)")
    if size > MAX_TOTAL_BYTES:
        raise Budget(f"dereferencing exceeds the total byte budget ({size} bytes)")
    memo[real] = (members, size)
    return members, size

if not failures:
    try:
        materialized_members = 0
        materialized_bytes = 0
        for tree in roots:
            members, size = totals(tree)
            materialized_members += members
            materialized_bytes += size
    except Budget as error:
        failures.append(str(error))
    else:
        if materialized_members > 200_000:
            failures.append(
                f"the archive would exceed the member budget ({materialized_members} members)"
            )
        elif materialized_bytes > (4 << 30):
            failures.append(
                f"the archive would exceed the byte budget ({materialized_bytes} bytes)"
            )
        else:
            print(
                f"output materializes {materialized_members} members, {materialized_bytes} bytes"
            )

if failures:
    print("refusing: links in the build output cannot be materialized", file=sys.stderr)
    for failure in failures:
        print(f"  {failure}", file=sys.stderr)
    sys.exit(1)
PY
    ;;
  archive)
set -euo pipefail
check_reviewed_csp
export LC_ALL=C
test -d .vercel/output || { echo "no prebuilt output produced" >&2; exit 1; }

# tar streams the tree; gzip -n keeps the wall clock out of the gzip
# header, so the archive is a function of the tree. --dereference and
# --hard-dereference materialize links as regular files.
#
# The three top-level roots are passed explicitly: a `.` member would
# be an archive root entry the deploy-side extractor rejects.
# The project-root layout: the output tree, the staged sources, and
# the CSP manifest the output's headers were built from. The manifest
# is not served (Vercel reads only `.vercel/output`), but it lets the
# deploy re-run the CSP gate against the shipped pages.
test -d _mapped || { echo "no staged sources produced" >&2; exit 1; }
test -f .csp/csp-script-hashes.json || { echo "no CSP manifest produced" >&2; exit 1; }
# Vercel's packer applies the process umask when it repacks the tree,
# so normalize the frozen modes to what it will upload.
python3 -I -B -S - <<'PY'
import os
import stat

mask = 0o022
for root in (".vercel/output", "_mapped", ".csp"):
    os.chmod(root, stat.S_IMODE(os.lstat(root).st_mode) & 0o777 & ~mask)
    for dirpath, dirnames, filenames in os.walk(root):
        for name in dirnames + filenames:
            target = os.path.join(dirpath, name)
            if os.path.islink(target):
                continue
            mode = stat.S_IMODE(os.lstat(target).st_mode)
            os.chmod(target, mode & 0o777 & ~mask)
PY
tar --dereference --hard-dereference \
  --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner \
  -cf - .vercel/output _mapped .csp | gzip -n > site.tgz
    ;;
  *)
    usage
    ;;
esac
