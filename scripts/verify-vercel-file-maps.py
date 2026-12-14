import json
import os
import stat
import sys

root = os.environ["DEPLOY_DIR"]
output_root = os.path.join(root, ".vercel", "output")
mapped_root = os.path.join(root, "_mapped")
prefix = "_mapped/"
offenders = []
referenced = set()
destinations = {}
destination_sources = {}

if not os.path.isdir(output_root):
    offenders.append(f"{output_root}: output tree is missing")
elif not os.path.isfile(os.path.join(output_root, "config.json")):
    offenders.append(f"{output_root}: output config.json is missing")
if os.path.exists(mapped_root) and not os.path.isdir(mapped_root):
    offenders.append(f"{mapped_root}: _mapped is not a directory")


def reject_constant(value):
    raise ValueError(f"non-JSON constant {value}")


for dirpath, dirnames, filenames in os.walk(os.path.join(root, ".vercel", "output")):
    if ".vc-config.json" in dirnames:
        offenders.append(f"{dirpath}/.vc-config.json is a directory")
    if ".vc-config.json" not in filenames:
        continue
    path = os.path.join(dirpath, ".vc-config.json")
    info = os.lstat(path)
    if not stat.S_ISREG(info.st_mode):
        offenders.append(f"{path}: config is not a regular file")
        continue
    try:
        with open(path, encoding="utf-8") as handle:
            parsed = json.loads(handle.read(), parse_constant=reject_constant)
    except ValueError as error:
        offenders.append(f"{path}: {error}")
        continue
    if not isinstance(parsed, dict):
        offenders.append(f"{path}: config is not a JSON object")
        continue
    mapping = parsed.get("filePathMap")
    if mapping is None:
        continue
    if not isinstance(mapping, dict):
        offenders.append(f"{path}: filePathMap is not a JSON object")
        continue
    for destination, source in mapping.items():
        if not isinstance(source, str) or not source.startswith(prefix):
            offenders.append(f"{path}: map source outside the frozen tree: {source!r}")
            continue
        if os.path.isabs(destination) or any(
            part in ("", ".", "..") for part in destination.split("/")
        ):
            offenders.append(f"{path}: unsafe map destination: {destination!r}")
            continue
        if any(ord(ch) < 0x20 or 0x7F <= ord(ch) <= 0x9F for ch in destination):
            offenders.append(f"{path}: control character in destination {destination!r}")
            continue
        destinations.setdefault(dirpath, set()).add(destination)
        destination_sources.setdefault(dirpath, {})[destination] = source
        if any(part in ("", ".", "..") for part in source.split("/")):
            offenders.append(f"{path}: map source is not canonical: {source!r}")
            continue
        referenced.add(source)
        deploy_root = os.environ["DEPLOY_DIR"]
        resolved = os.path.realpath(os.path.join(deploy_root, source))
        mapped_root = os.path.realpath(os.path.join(deploy_root, "_mapped"))
        if os.path.commonpath([mapped_root, resolved]) != mapped_root:
            offenders.append(f"{path}: map source escapes _mapped: {source!r}")
            continue
        if not os.path.isfile(resolved):
            offenders.append(f"{path}: staged source missing: {source!r}")

def ancestors(path):
    parts = path.split("/")
    return ["/".join(parts[: index]) for index in range(1, len(parts))]


for function_dir, declared in destinations.items():
    for destination in declared:
        if os.path.isdir(os.path.join(function_dir, destination)):
            offenders.append(
                f"{function_dir}: destination {destination!r} is an existing directory"
            )
        existing = os.path.join(function_dir, destination)
        staged = os.path.realpath(
            os.path.join(
                os.environ["DEPLOY_DIR"],
                destination_sources.get(function_dir, {}).get(destination, ""),
            )
        )
        if os.path.isfile(existing) and os.path.isfile(staged):
            if os.path.getsize(existing) != os.path.getsize(staged):
                offenders.append(
                    f"{function_dir}: destination {destination!r} already has different bytes"
                )
            else:
                with open(existing, "rb") as have, open(staged, "rb") as want:
                    while True:
                        left = have.read(1 << 20)
                        right = want.read(1 << 20)
                        if left != right:
                            offenders.append(
                                f"{function_dir}: destination {destination!r} already has different bytes"
                            )
                            break
                        if not left:
                            break
        for ancestor in ancestors(destination):
            if ancestor in declared:
                offenders.append(
                    f"{function_dir}: destination {ancestor!r} is a parent of {destination!r}"
                )
                break
            present = os.path.join(function_dir, ancestor)
            if os.path.exists(present) and not os.path.isdir(present):
                offenders.append(
                    f"{function_dir}: destination {destination!r} sits under a file"
                )
                break

if os.path.isdir(mapped_root):
    for dirpath, dirnames, filenames in os.walk(mapped_root):
        for name in filenames:
            staged = os.path.relpath(os.path.join(dirpath, name), root).replace(os.sep, "/")
            if staged not in referenced:
                offenders.append(f"{staged}: staged file is not referenced by a map")

if offenders:
    print("refusing: the artifact still needs files outside itself", file=sys.stderr)
    for offender in offenders[:20]:
        print(f"  {offender}", file=sys.stderr)
    sys.exit(1)
print("artifact is self-contained: every map source is staged inside it")
