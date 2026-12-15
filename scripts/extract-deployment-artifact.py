#!/usr/bin/env python3
"""Read the retained deployment artifact with one parser.

The artifact zip must contain exactly `deployment-manifest.json`,
`build-raw/site.tgz` and the `build-raw/` directory, all regular files or
directories. Reading it with `unzip` would leave the entry type to ZipInfo's
per-host rendering, and a symlink entry is materialized by `unzip -q` before
any later inventory walk can refuse it. Here the central directory is trusted
for nothing except names, and the two members are streamed to disk by
`zipfile.open`, so no link, device or traversal entry is ever created.

Usage: extract-deployment-artifact.py [--reviewed-preview|--sealed-preview] <artifact.zip> <destination>
The reviewed Preview input carries one regular site.tgz member.

Exit: 0 extracted, 3 rejected (member policy), 4 host/filesystem failure.
Both failures print one JSON line on stderr:
{"code": "archive-entry-rejected" | "package-evidence-missing" |
         "package-evidence-failed", "offendingPath": <name|null>,
 "failure": <text>}
"""

import json
from contextlib import ExitStack
import lzma
import os
import stat
import struct
import sys
import zipfile
import zlib

EXPECTED_MEMBERS = ("deployment-manifest.json", "build-raw/site.tgz")
EXPECTED_DIRECTORIES = ("build-raw",)
MAX_FILE_BYTES = 1 << 30
MAX_SEAL_RECEIPT_BYTES = 1 << 20
MAX_SEALED_ZIP_BYTES = (1 << 30) + (1 << 20)
MAX_SEALED_CENTRAL_BYTES = 128 << 10


def preflight_sealed(raw):
    """Bound zipfile's central-directory allocation before parsing entries."""
    size = os.fstat(raw.fileno()).st_size
    if size <= 0 or size > MAX_SEALED_ZIP_BYTES:
        host_failure("sealed ZIP size exceeds budget")
    end = zipfile._EndRecData(raw)
    if (end is None or end[zipfile._ECD_DISK_NUMBER] != 0
                or end[zipfile._ECD_DISK_START] != 0
                or end[zipfile._ECD_ENTRIES_THIS_DISK] != 2
                or end[zipfile._ECD_ENTRIES_TOTAL] != 2
                or not 0 < end[zipfile._ECD_SIZE] <= MAX_SEALED_CENTRAL_BYTES
                or end[zipfile._ECD_OFFSET] < 0
                or end[zipfile._ECD_OFFSET] + end[zipfile._ECD_SIZE] > end[zipfile._ECD_LOCATION]
            or end[zipfile._ECD_LOCATION] + 22 + end[zipfile._ECD_COMMENT_SIZE] != size):
        host_failure("sealed ZIP directory is invalid or exceeds budget")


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


def extract(archive, root, *, reviewed_preview=False, sealed_preview=False):
    expected_members = (("site.tgz", "reviewed-preview-seal.json") if sealed_preview else
                        ("site.tgz",) if reviewed_preview else EXPECTED_MEMBERS)
    expected_directories = () if reviewed_preview or sealed_preview else EXPECTED_DIRECTORIES
    root = os.path.abspath(root)
    os.makedirs(root, exist_ok=True)
    seen = set()

    with ExitStack() as stack:
        if sealed_preview:
            raw = stack.enter_context(open(archive, 'rb'))
            preflight_sealed(raw)
            zf = stack.enter_context(zipfile.ZipFile(raw))
        else:
            zf = stack.enter_context(zipfile.ZipFile(archive))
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
            if sealed_preview:
                limit = MAX_SEAL_RECEIPT_BYTES if name == "reviewed-preview-seal.json" else MAX_FILE_BYTES
                if (directory or info.file_size <= 0 or info.file_size > limit
                        or info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
                        or info.flag_bits & 1):
                    fail("archive-entry-rejected", f"invalid sealed member metadata {name!r}", name)
                raw.seek(info.header_offset)
                local = raw.read(30)
                if len(local) != 30:
                    fail("archive-entry-rejected", f"truncated local header {name!r}", name)
                signature, _, flags, method, _, _, _, _, _, name_size, extra_size = struct.unpack('<4s5H3I2H', local)
                if (signature != b'PK\x03\x04' or flags != info.flag_bits or method != info.compress_type
                        or info.header_offset + 30 + name_size + extra_size > os.fstat(raw.fileno()).st_size):
                    fail("archive-entry-rejected", f"local header differs for {name!r}", name)

        missing = [name for name in expected_members if name not in seen]
        if missing:
            fail("package-evidence-missing",
                 f"artifact is missing {', '.join(missing)}", missing[0])

        written = {}
        for name in expected_members:
            target = os.path.join(root, *name.split("/"))
            os.makedirs(os.path.dirname(target), exist_ok=True)
            size = 0
            limit = MAX_SEAL_RECEIPT_BYTES if sealed_preview and name == "reviewed-preview-seal.json" else MAX_FILE_BYTES
            with zf.open(name) as source, open(target, "xb" if reviewed_preview or sealed_preview else "wb") as out:
                for chunk in iter(lambda: source.read(1 << 20), b""):
                    size += len(chunk)
                    if size > limit:
                        fail("archive-entry-rejected",
                             f"artifact member {name!r} is too large", name)
                    out.write(chunk)
            written[name] = size

    return written


def main():
    args = sys.argv[1:]
    reviewed_preview = len(args) == 3 and args[0] == "--reviewed-preview"
    sealed_preview = len(args) == 3 and args[0] == "--sealed-preview"
    if not reviewed_preview and not sealed_preview and len(args) != 2:
        host_failure("usage: extract-deployment-artifact.py [--reviewed-preview|--sealed-preview] <artifact.zip> <destination>")
    archive, root = args[-2:]
    if not os.path.isfile(archive):
        host_failure(f"artifact is not a readable file: {archive}")
    try:
        written = extract(archive, root, reviewed_preview=reviewed_preview, sealed_preview=sealed_preview)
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
