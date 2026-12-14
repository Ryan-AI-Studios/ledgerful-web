#!/usr/bin/env python3
"""Read the retained deployment artifact with one parser.

The artifact zip must contain exactly `deployment-manifest.json`,
`build-raw/site.tgz` and the `build-raw/` directory, all regular files or
directories. Reading it with `unzip` would leave the entry type to ZipInfo's
per-host rendering, and a symlink entry is materialized by `unzip -q` before
any later inventory walk can refuse it. Here the central directory is trusted
for nothing except names, and the two members are streamed to disk by
`zipfile.open`, so no link, device or traversal entry is ever created.

Usage: extract-deployment-artifact.py [--reviewed-preview] <artifact.zip> <destination>
The reviewed Preview input carries one regular site.tgz member.

Exit: 0 extracted, 3 rejected (member policy), 4 host/filesystem failure.
Both failures print one JSON line on stderr:
{"code": "archive-entry-rejected" | "package-evidence-missing" |
         "package-evidence-failed", "offendingPath": <name|null>,
 "failure": <text>}
"""

import json
import lzma
import os
import stat
import sys
import zipfile
import zlib

EXPECTED_MEMBERS = ("deployment-manifest.json", "build-raw/site.tgz")
EXPECTED_DIRECTORIES = ("build-raw",)
MAX_FILE_BYTES = 1 << 30


def fail(code, message, path=None):
    print(json.dumps({"code": code, "offendingPath": path, "failure": message}),
          file=sys.stderr)
    sys.exit(3)


def host_failure(message):
    print(json.dumps({"code": "package-evidence-failed", "offendingPath": None,
                      "failure": message}), file=sys.stderr)
    sys.exit(4)


def unsafe(name):
    return any(ord(ch) < 0x20 or ord(ch) == 0x7F or ch == "\\" for ch in name)


def member_type_ok(info):
    """A regular file or a directory.

    `archiver` (used by actions/upload-artifact) and FAT writers store
    permission bits without a file-type nibble, so a zero type is a regular
    file. Anything else - a link, a device, a socket - is refused.
    """
    mode = info.external_attr >> 16
    file_type = stat.S_IFMT(mode)
    if info.is_dir():
        return file_type in (0, stat.S_IFDIR)
    return file_type in (0, stat.S_IFREG)


def extract(archive, root, *, reviewed_preview=False):
    expected_members = ("site.tgz",) if reviewed_preview else EXPECTED_MEMBERS
    expected_directories = () if reviewed_preview else EXPECTED_DIRECTORIES
    root = os.path.abspath(root)
    os.makedirs(root, exist_ok=True)
    seen = set()

    with zipfile.ZipFile(archive) as zf:
        for info in zf.infolist():
            name = info.filename
            # zipfile resolves a NUL truncation, a 0x7075 Unicode Path extra
            # field and, on Windows, backslash separators before this point,
            # so a divergence is refused first and reported by its raw name.
            if info.orig_filename != name:
                fail("archive-entry-rejected",
                     f"member name {info.orig_filename!r} disagrees with {name!r}",
                     info.orig_filename)
            if not name:
                fail("archive-entry-rejected", "empty member name")
            if unsafe(name):
                fail("archive-entry-rejected",
                     f"control character or backslash in member name {name!r}", name)
            if name.startswith("/"):
                fail("archive-entry-rejected", f"absolute member path {name!r}", name)
            parts = [part for part in name.split("/") if part not in ("", ".")]
            if not parts:
                fail("archive-entry-rejected", f"member {name!r} has no path", name)
            if any(part == ".." for part in parts):
                fail("archive-entry-rejected", f"traversing member path {name!r}", name)

            key = "/".join(parts)
            directory = info.is_dir()
            if directory:
                if key not in expected_directories:
                    fail("archive-entry-rejected",
                         f"unexpected artifact directory {name!r}", name)
            elif name not in expected_members:
                fail("archive-entry-rejected", f"unexpected artifact member {name!r}", name)
            if key in seen:
                fail("archive-entry-rejected", f"duplicate artifact member {name!r}", name)
            seen.add(key)
            if not member_type_ok(info):
                fail("archive-entry-rejected",
                     f"artifact member {name!r} is not a regular file or directory", name)

        missing = [name for name in expected_members if name not in seen]
        if missing:
            fail("package-evidence-missing",
                 f"artifact is missing {', '.join(missing)}", missing[0])

        written = {}
        for name in expected_members:
            target = os.path.join(root, *name.split("/"))
            os.makedirs(os.path.dirname(target), exist_ok=True)
            size = 0
            with zf.open(name) as source, open(target, "xb" if reviewed_preview else "wb") as out:
                for chunk in iter(lambda: source.read(1 << 20), b""):
                    size += len(chunk)
                    if size > MAX_FILE_BYTES:
                        fail("archive-entry-rejected",
                             f"artifact member {name!r} is too large", name)
                    out.write(chunk)
            written[name] = size

    return written


def main():
    args = sys.argv[1:]
    reviewed_preview = len(args) == 3 and args[0] == "--reviewed-preview"
    if not reviewed_preview and len(args) != 2:
        host_failure("usage: extract-deployment-artifact.py [--reviewed-preview] <artifact.zip> <destination>")
    archive, root = args[-2:]
    if not os.path.isfile(archive):
        host_failure(f"artifact is not a readable file: {archive}")
    try:
        written = extract(archive, root, reviewed_preview=reviewed_preview)
    except (zipfile.BadZipFile, EOFError) as error:
        host_failure(f"artifact could not be parsed: {error}")
    except (ValueError, OSError, RuntimeError, NotImplementedError,
            zlib.error, lzma.LZMAError) as error:
        # A corrupt stream, an encrypted entry or an unsupported method is an
        # unreadable artifact, not a verdict about one member.
        host_failure(f"artifact could not be extracted: {error}")
    print(json.dumps({"written": written}))


if __name__ == "__main__":
    main()
