# Ledgerful Public Ledger Bundle

This bundle is a redacted, cryptographically verifiable export of the Ledgerful
engine's own signed ledger entries.
Entries copied from linked projects are never in this bundle.
The publisher left 7 of this project's own entries out of this bundle.

## Files

- `manifest.json` — publisher identity, entry count, time range, signature
  metadata, an SHA-256 hash of `entries.ndjson`, and (if present) the signed
  chain head.
- `entries.ndjson` — one JSON object per line containing only the allowlisted
  fields.
- `chain_head.json` — thin signed chain head (same shape as `ledgerful export
  head`). Stable public URL after deploy:
  `https://www.ledgerful.dev/ledger/chain_head.json`.
- `verifier.html`, `verifier.js`, and `verifier.css` — offline WebCrypto verifier
  assets. Keep these three files together. The browser verifies the embedded
  manifest signature, the original bytes of `entries.ndjson`, and v1 entry
  signatures. v2 entry signatures require unredacted provenance fields and are
  verified with the local CLI.
- `README.md` — this file.

Browse UI for this bundle lives at `/ledger` on ledgerful.dev (SSG), not as a
bundled `index.html` in this directory.

## Allowlist

Each published entry includes only:

- `tx_id`
- `category`
- `summary`
- `reason`
- `committed_at`
- `author_pseudonym` (HMAC-SHA256 keyed hash of the author)
- `verification_result`
- `risk_level`
- `entry_hash`
- `sig_version` (1 = legacy five-field; 2 = full provenance)
- `signature`
- `public_key`

The following are intentionally redacted: internal IDs, entry type, entity
path, normalized entity, change type, breaking flag, outcome notes, origin,
trace ID, related tickets, raw author, observed flag, and previous chain hash.

## Verification

1. For offline verification, open the local `verifier.html` in Chromium. Choose
   `manifest.json` and `entries.ndjson` from the same bundle, then select
   **Verify files**. The browser reads your selections locally. On the hosted
   page, verification runs automatically using the published files. A browser
   without WebCrypto or Ed25519 support can use the CLI.
2. Checkpoint against the published thin head (local must extend or equal):
   ```powershell
   curl -fsSL -o head.json https://www.ledgerful.dev/ledger/chain_head.json
   ledgerful verify --signatures --against-export .\head.json
   ```
3. Full entry + chain verify against the source ledger:
   `ledgerful verify --signatures --chain`
4. Export: `ledgerful ledger export-public --output <dir> --sign`

If signed, the bundle also contains:

- `manifest.sig` — raw Ed25519 signature over `manifest.json` with `signature`,
  `publicKey` and `publicKeyFingerprint` set to `null`
- `manifest.pub` — raw Ed25519 verifying key

The browser form checks only the selected data and the signature and key
embedded in the manifest. It does not verify the detached signature, detached
key, or separate chain-head file.

## Honest ceiling

This bundle proves the manifest signature and the integrity of entries.ndjson. Legacy v1 entry signatures (sig_version=1) can be re-verified offline over the published five-field payload. v2 entry signatures (sig_version>=2) bind redacted provenance fields (entity, author, origin, …) that are not published — offline entry-sig re-verify is intentionally not claimed for v2; use `ledgerful verify --signatures` against the local ledger. Chain head (when present) is a rollback checkpoint, not a full offline chain walk (prev_hash is redacted). Key identity requires out-of-band fingerprint comparison.

## Bot key

The manifest is signed by a dedicated `ledgerful-ledger-bot` keypair that is
separate from the engine's main signing key. This keeps bundle-key rotation
independent of the engine's signing identity.

## Signed

Yes — `manifest.sig` and `manifest.pub` are present.
