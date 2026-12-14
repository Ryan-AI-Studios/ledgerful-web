#!/usr/bin/env bash
set -euo pipefail
umask 077

if [[ ! "${ARTIFACT_ID:-}" =~ ^[1-9][0-9]{0,15}$ ||
      ! "${ARTIFACT_BYTES:-}" =~ ^[1-9][0-9]{0,9}$ ||
      ! "${ARTIFACT_SHA256:-}" =~ ^[0-9a-f]{64}$ ||
      ! "${PREVIEW_SOURCE_SHA:-}" =~ ^[0-9a-f]{40}$ ||
      ! "${PRODUCER_JOB_ID:-}" =~ ^[1-9][0-9]{0,15}$ ||
      "$ARTIFACT_BYTES" -gt 1074790400 ]]; then
  echo "refusing: invalid reviewed Preview artifact identity" >&2
  exit 1
fi

work=$(mktemp -d "${RUNNER_TEMP:?}/reviewed-preview.XXXXXXXX")
zip="$work/source.zip"
raw="$work/raw"
frozen="$work/frozen"
# The read-only GitHub download may redirect to its signed artifact URL.
# Retain at most the provider-declared number of bytes before parsing the ZIP.
gh api "repos/Ryan-AI-Studios/ledgerful-web/actions/artifacts/$ARTIFACT_ID/zip" |
  env -u GH_TOKEN python3 -I -B -S -c '
from hashlib import sha256
import sys

remaining = int(sys.argv[1])
expected = sys.argv[2]
digest = sha256()
with open(sys.argv[3], "xb") as output:
    while remaining:
        block = sys.stdin.buffer.read(min(remaining, 1 << 20))
        if not block:
            raise SystemExit("refusing: artifact ZIP is shorter than its GitHub record")
        remaining -= len(block)
        digest.update(block)
        output.write(block)
    if sys.stdin.buffer.read(1):
        raise SystemExit("refusing: artifact ZIP is longer than its GitHub record")
if digest.hexdigest() != expected:
    raise SystemExit("refusing: artifact ZIP digest differs from its GitHub record")
' "$ARTIFACT_BYTES" "$ARTIFACT_SHA256" "$zip"
unset GH_TOKEN

reviewed_source="${GITHUB_WORKSPACE:?}/.reviewed-preview-source"
if [[ "$(git -C "$reviewed_source" rev-parse HEAD)" != "$PREVIEW_SOURCE_SHA" ]]; then
  echo "refusing: static source checkout differs from the reviewed SHA" >&2
  exit 1
fi
route_path=src/lib/content/routes.ts
route_mode=$(git -C "$reviewed_source" ls-tree --format='%(objectmode)' "$PREVIEW_SOURCE_SHA" -- "$route_path")
route_object="$PREVIEW_SOURCE_SHA:$route_path"
route_size=$(git -C "$reviewed_source" cat-file -s "$route_object")
if [[ ! "$route_mode" =~ ^100(644|755)$ || ! "$route_size" =~ ^[1-9][0-9]{0,5}$ || "$route_size" -gt 131072 ]]; then
  echo "refusing: reviewed route registry must be a bounded regular Git file" >&2
  exit 1
fi
route_registry="$work/reviewed-routes.ts"
git -C "$reviewed_source" cat-file blob "$route_object" > "$route_registry"

python3 -I -B -S scripts/extract-deployment-artifact.py --reviewed-preview "$zip" "$raw"
sealed="$work/sealed"
mkdir "$sealed"
archive="$sealed/site.tgz"
mv -- "$raw/site.tgz" "$archive"
python3 -I -B -S scripts/extract-deployment-archive.py --reviewed-preview "$archive" "$frozen"
test -d "$frozen/_mapped"
test -f "$frozen/.csp/csp-script-hashes.json"
test -f "$frozen/.vercel/output/config.json"
node scripts/lib/reviewed-preview-package.mjs "$frozen" "$PREVIEW_SOURCE_SHA" "$reviewed_source/public" "$route_registry"
DEPLOY_DIR="$frozen" python3 -I -B -S scripts/verify-vercel-file-maps.py --reviewed-preview
node scripts/check-csp-output.mjs --root "$frozen" --style-mode strict
archive_sum=$(sha256sum -- "$archive")
archive_sha256="${archive_sum%% *}"
indexing="$work/indexing.json"
node scripts/verify-indexing-artifact.mjs --target preview --output "$frozen/.vercel/output" \
  --record "$indexing" --archive-sha256 "$archive_sha256"

receipt="$sealed/reviewed-preview-seal.json"
node --input-type=module - "$frozen" "$archive" "$archive_sha256" "$indexing" "$receipt" <<'NODE'
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { collectInventory, inventoryDigest, sha256File } from "./scripts/lib/deployment-manifest.mjs";
import { requireReviewedPreviewWorkflow } from "./scripts/lib/reviewed-preview-source.mjs";
import { requirePreviewReceiptIds } from "./scripts/lib/reviewed-preview-package.mjs";

const [root, archive, archiveSha256, indexingPath, receiptPath] = process.argv.slice(2);
const env = process.env;
const workflow = requireReviewedPreviewWorkflow(env);
const ids = requirePreviewReceiptIds(env);
const inventory = collectInventory(root);
const indexing = JSON.parse(readFileSync(indexingPath, "utf8"));
if (inventory.length === 0 || indexing.verdict !== "pass"
    || indexing.target !== "preview" || indexing.artifact?.archiveSha256 !== archiveSha256) {
  throw new Error("refusing: incomplete frozen Preview verdict");
}

const receipt = {
  schema: "ledgerful-reviewed-preview-seal-v1",
  target: "preview",
  repository: env.GITHUB_REPOSITORY,
  repositoryId: Number(env.GITHUB_REPOSITORY_ID),
  source: {
    pull: ids.PREVIEW_PULL,
    sha: env.PREVIEW_SOURCE_SHA,
    ref: ids.ref,
    reviewStatusId: ids.PREVIEW_REVIEW_STATUS_ID,
  },
  workflow,
  input: {
    artifactId: String(ids.ARTIFACT_ID),
    artifactBytes: Number(env.ARTIFACT_BYTES),
    artifactSha256: env.ARTIFACT_SHA256,
    jobId: ids.PRODUCER_JOB_ID,
  },
  archive: { name: "site.tgz", bytes: statSync(archive).size, sha256: archiveSha256 },
  inventory: { fileCount: inventory.length, sha256: inventoryDigest(inventory) },
  indexing,
  csp: { styleMode: "strict", manifestSha256: sha256File(join(root, ".csp/csp-script-hashes.json")) },
};
writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + "\n", { flag: "wx" });
console.log(JSON.stringify({
  source: receipt.source, workflow, archive: receipt.archive, inventory: receipt.inventory,
}));
NODE
printf 'archive_path=%s\nreceipt_path=%s\n' "$archive" "$receipt" >> "${GITHUB_OUTPUT:?}"
