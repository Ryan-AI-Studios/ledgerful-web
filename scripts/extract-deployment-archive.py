#!/usr/bin/env python3
"""Validate and extract a retained deployment archive with one parser.

The smoke recomputes the extracted inventory and compares it to the manifest.
Handing the archive to a second parser before extraction would reintroduce a
name-precedence differential (PAX `path`, GNU long names, sparse files), so the
same `TarInfo` objects are validated and extracted. This is modelled on the
deploy-side workflow's inline validator; it is not yet the same file.

Usage: extract-deployment-archive.py [--reviewed-preview] <archive.tgz> <destination>
The reviewed Preview input admits the frozen Vercel and mapping roots
and exactly one CSP manifest inside its explicit directory.

Exit: 0 extracted, 3 rejected by the member policy, 4 host/filesystem failure.
Both failures print one JSON line on stderr:
{"code": "archive-entry-rejected" | "package-evidence-failed",
 "offendingPath": <name|null>, "failure": <text>}
"""

import json
import gzip
import os
import sys
import tarfile
from contextlib import ExitStack

MAX_MEMBERS = 200_000
MAX_FILE_BYTES = 1 << 30
MAX_CSP_MANIFEST_BYTES = 32 << 20
CSP_ROOT = ".csp"
CSP_MANIFEST = CSP_ROOT + "/csp-script-hashes.json"
MAX_TOTAL_BYTES = 4 << 30
# Includes tar headers, extensions and padding, in addition to extracted data.
MAX_DECODED_BYTES = MAX_TOTAL_BYTES + (256 << 20)
MAX_READ_BYTES = 1 << 20
# Two required end blocks can cross a 20-block record boundary.
MAX_TAIL_BYTES = 21 * tarfile.BLOCKSIZE

CODE = "archive-entry-rejected"
OFFENDING = None


def fail(message, path=None):
    global OFFENDING
    OFFENDING = path
    print(json.dumps({"code": CODE, "offendingPath": path, "failure": message}),
          file=sys.stderr)
    sys.exit(3)


def host_failure(message):
    print(json.dumps({"code": "package-evidence-failed", "offendingPath": None,
                      "failure": message}), file=sys.stderr)
    sys.exit(4)


class BoundedDecodedReader:
    """Seekable gzip view with limits that also apply to tar metadata reads."""

    def __init__(self, source):
        self.source = source

    def tell(self):
        return self.source.tell()

    def read(self, size=-1):
        position = self.tell()
        if size < 0 or size > MAX_READ_BYTES or position + size > MAX_DECODED_BYTES:
            raise ValueError("decoded archive read exceeds budget")
        return self.source.read(size)

    def seek(self, offset, whence=0):
        position = self.tell()
        if whence == 0:
            target = offset
        elif whence == 1:
            target = position + offset
        else:
            raise ValueError("decoded archive end-relative seek is forbidden")
        if target < 0 or target > MAX_DECODED_BYTES or target - position > MAX_READ_BYTES:
            raise ValueError("decoded archive seek exceeds budget")
        return self.source.seek(target)


def check_preview_tail(stream, offset):
    stream.seek(offset)
    count = 0
    while True:
        # One extra byte detects excess padding without allocating the tail.
        chunk = stream.read(min(4096, MAX_TAIL_BYTES + 1 - count))
        if not chunk:
            break
        count += len(chunk)
        if count > MAX_TAIL_BYTES or any(chunk):
            host_failure("archive has invalid end-of-archive padding")
    if count < 2 * tarfile.BLOCKSIZE or count % tarfile.BLOCKSIZE:
        host_failure("archive has no end-of-archive marker after its last member")


def extract(archive, root, *, reviewed_preview=False):
    root = os.path.abspath(root)
    os.makedirs(root, exist_ok=True)
    seen = set()
    file_keys = set()
    directories = set()
    files = 0
    total = 0
    directory_modes = []

    with ExitStack() as stack:
        if reviewed_preview:
            decoded = stack.enter_context(gzip.open(archive, "rb"))
            stream = BoundedDecodedReader(decoded)
            tf = stack.enter_context(tarfile.open(fileobj=stream, mode="r:"))
        else:
            tf = stack.enter_context(tarfile.open(archive, "r:gz"))
        for member in tf:
            name = member.name
            if not name:
                fail("empty member name")
            if any(ord(ch) < 0x20 or ord(ch) == 0x7F or ch == "\\" for ch in name):
                fail(f"control character or backslash in member name {name!r}", name)
            if name.startswith("/"):
                fail(f"absolute member path {name!r}", name)

            parts = [part for part in name.split("/") if part not in ("", ".")]
            if not parts:
                fail(f"member {name!r} has no path", name)
            if any(part == ".." for part in parts):
                fail(f"traversing member path {name!r}", name)
            if os.name == "nt" and any(":" in part for part in parts):
                # Windows would read C:foo as drive-relative and stream:name as
                # an alternate data stream, both outside the member's own name.
                fail(f"member {name!r} contains a drive or stream separator", name)

            key = "/".join(parts)
            if reviewed_preview:
                if name != key:
                    fail(f"noncanonical reviewed Preview member path {name!r}", name)
                if key == CSP_ROOT or key.startswith(CSP_ROOT + "/"):
                    if key not in (CSP_ROOT, CSP_MANIFEST):
                        fail(f"unexpected reviewed Preview CSP member {name!r}", name)
                    if key == CSP_ROOT and (not member.isdir() or member.size != 0):
                        fail("reviewed Preview CSP root must be a plain directory", name)
                    if key == CSP_MANIFEST and (
                        member.type not in (tarfile.REGTYPE, tarfile.AREGTYPE)
                        or not 0 < member.size <= MAX_CSP_MANIFEST_BYTES
                    ):
                        fail("reviewed Preview CSP manifest must be a bounded regular file", name)
                elif not any(key == base or key.startswith(base + "/") for base in (".vercel/output", "_mapped")):
                    fail(f"member {name!r} is outside the frozen Preview roots", name)
            if member.issparse():
                fail(f"sparse member {name!r}", name)
            if any(key.lower().startswith("gnu.sparse.") for key in member.pax_headers):
                fail(f"sparse PAX header on {name!r}", name)
            pax_path = member.pax_headers.get("path")
            if pax_path is not None:
                if any(ord(ch) < 0x20 or ord(ch) == 0x7F or ch == "\\" for ch in pax_path):
                    fail(f"control character or backslash in PAX path {pax_path!r}", name)
                # tarfile strips the trailing slash from a directory name.
                if pax_path.rstrip("/") != name or (pax_path.endswith("/") and not member.isdir()):
                    fail(f"PAX path {pax_path!r} disagrees with member name {name!r}", name)
            if member.type not in (tarfile.REGTYPE, tarfile.AREGTYPE, tarfile.DIRTYPE):
                fail(f"member {name!r} is not a plain file or directory", name)
            if key in seen:
                fail(f"duplicate member {key!r}", key)
            # Decide file/directory collisions by member key, not by whichever
            # OS error a later write happens to raise.
            parents = {"/".join(parts[:index]) for index in range(1, len(parts))}
            below = parents & file_keys
            if below:
                fail(f"member {name!r} is below existing file {max(below, key=len)!r}", name)
            if not member.isdir() and key in directories:
                fail(f"member {name!r} collides with an existing directory {key!r}", key)
            seen.add(key)
            directories.update(parents)
            (directories if member.isdir() else file_keys).add(key)
            if len(seen) > MAX_MEMBERS:
                fail("archive has too many members")

            target = os.path.join(root, *parts)
            try:
                escapes = os.path.commonpath([root, os.path.abspath(target)]) != root
            except ValueError:
                # A drive-relative member cannot be placed under the root.
                fail(f"member {name!r} is not on the extraction root", name)
            if escapes:
                fail(f"member {name!r} escapes the extraction root", name)

            if member.isdir():
                try:
                    os.makedirs(target, exist_ok=True)
                except (FileExistsError, NotADirectoryError) as error:
                    fail(f"member {name!r} collides with an existing member: {error}", name)
                directory_modes.append((target, (member.mode & 0o777) | 0o700))
                continue

            if member.size < 0:
                fail(f"member {name!r} declares a negative size", name)
            if member.size > MAX_FILE_BYTES:
                fail(f"member {name!r} is too large ({member.size} bytes)", name)
            try:
                os.makedirs(os.path.dirname(target), exist_ok=True)
            except (FileExistsError, NotADirectoryError) as error:
                fail(f"member {name!r} collides with an existing member: {error}", name)
            source = tf.extractfile(member)
            if source is None:
                fail(f"member {name!r} has no content", name)

            written = 0
            with source, open(target, "wb") as out:
                for chunk in iter(lambda: source.read(1 << 20), b""):
                    written += len(chunk)
                    if written > MAX_FILE_BYTES:
                        fail(f"member {name!r} exceeds the per-file budget", name)
                    total += len(chunk)
                    if total > MAX_TOTAL_BYTES:
                        fail("archive exceeds the total extraction budget", name)
                    out.write(chunk)
            if written != member.size:
                fail(f"member {name!r} wrote {written} bytes but declared {member.size}", name)
            os.chmod(target, (member.mode & 0o777) | 0o600)
            files += 1

        # Iteration stops quietly at a damaged header, so re-read from where
        # the last member ended: a real end-of-archive block is all zeros.
        if reviewed_preview:
            if not {CSP_ROOT, CSP_MANIFEST}.issubset(seen):
                fail("reviewed Preview archive is missing its CSP directory or manifest")
            check_preview_tail(tf.fileobj, tf.offset)
        else:
            tf.fileobj.seek(tf.offset)
            block = tf.fileobj.read(tarfile.BLOCKSIZE)
            remainder = tf.fileobj.read()
            if (block != b"\0" * tarfile.BLOCKSIZE or len(remainder) < tarfile.BLOCKSIZE
                    or remainder.strip(b"\0")):
                host_failure("archive has no end-of-archive marker after its last member")

    for target, mode in sorted(directory_modes,
                               key=lambda item: item[0].count(os.sep), reverse=True):
        os.chmod(target, mode)
    return files, len(seen), total


def main():
    args = sys.argv[1:]
    reviewed_preview = len(args) == 3 and args[0] == "--reviewed-preview"
    if not reviewed_preview and len(args) != 2:
        host_failure("usage: extract-deployment-archive.py [--reviewed-preview] <archive.tgz> <destination>")
    archive, root = args[-2:]
    if not os.path.isfile(archive):
        host_failure(f"archive is not a readable file: {archive}")
    try:
        files, members, total = extract(archive, root, reviewed_preview=reviewed_preview)
    except (tarfile.TarError, EOFError) as error:
        # A damaged archive is an evidence failure, not a verdict about one entry.
        host_failure(f"archive could not be parsed: {error}")
    except (ValueError, OSError) as error:
        # Disk full, permissions or a name too long: the evidence could not be
        # read or written, which is not a verdict about the archive.
        host_failure(f"archive could not be extracted: {error}")
    if files == 0:
        fail("archive contains no files")
    print(json.dumps({"members": members, "files": files, "bytes": total}))


if __name__ == "__main__":
    main()
