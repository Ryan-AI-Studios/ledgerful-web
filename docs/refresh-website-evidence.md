# Refreshing website evidence

`scripts/data/web-exhibits.json` is the offline inventory of evidence-like
exhibits on the website. It stays outside `public/`, is never served, and
references existing receipts and digest tables by path and key instead of
copying every checksum. `scripts/lib/exhibit-currency.mjs` validates the
inventory and the source-bound currency rules; `scripts/check-proof-assets.mjs`
runs those checks with the rest of the proof-asset truth check.

## Exhibit groups

Each group records its owner, classification, sources, original version where
known, consuming pages, evidence references, refresh trigger and any reviewed
compatibility decision.

| Group | Classification | Original version | Currency treatment |
| --- | --- | --- | --- |
| Invoice capture, dashboard pictures and change walkthrough | `current-demonstration` | `v0.2.25` | Compared with the released tag; refresh or review when they differ |
| Search-guide captures | `independent-fixture` | `v0.2.25` | Independent fixture with retained file digests |
| Coding-agent captures | `scripted-capture` | ledgerful `0.2.25`, Claude Code `2.1.352`, codex-cli `0.177.4` | Independent scripted capture; versions come from the fixtures |
| Dashboard derivatives and social cards | `derived-artifact` | `v0.2.25` | Derived from the invoice capture and approved page copy |
| July signed evidence ZIP | `historical-byte-preserved` | `ledgerful 0.1.9` (2026-07-13) | Historical, byte-preserved; no current-release comparison |
| Golden-path timings | `historical-measurement` | `0.1.9` (2026-07-21) | Historical host measurement; no current-release comparison |
| Public ledger sample | `separately-versioned-sample` | allowlist version 2 | Separately versioned bundle with its stated signature limits |
| GitHub Action default, engine override, MCP package and winget observation | `distribution-fact` | see inventory | Independently sourced facts; never force captures to match them |
| Generated illustration | `editorial-artwork` | none | Editorial artwork with the existing manifest and byte checks |

The golden-path and winget records are examples of why there is no universal
"all exhibits must show the current release" rule. Search guides, coding-agent
captures, historical records, distribution observations and artwork keep their
own source versions and triggers.

## Current demonstration and release comparison

For the current invoice demonstration, `scripts/check-proof-assets.mjs` loads
`src/lib/content/launch-facts.ts` with the same local TypeScript transpile
pattern used by `scripts/check-launch-truth.mjs`. It compares
`launchTruth.facts.release.tag` with the captured `release.tag` in
`public/evidence/invoice-capture.json` and
`public/evidence/invoice-capture-provenance.json`.

- If the tags match, no review is needed.
- If the released tag is newer than the captured tag, either refresh the
  capture (new receipts, provenance, displayed excerpts, derivatives, social
  cards and inventory version) or add a reviewed compatibility record to the
  `invoice` group in `scripts/data/web-exhibits.json`. Without a valid record
  the check fails with:
  `invoice: release <new-tag> requires recapture or a compatibility review.`
- A compatibility record must have this shape:

```json
{
  "decision": "compatible",
  "release": "v0.2.26",
  "originalEvidenceDigest": "<sha256 of public/evidence/invoice-capture.json>",
  "scope": "what was reviewed",
  "reviewer": "who reviewed it",
  "rationale": "why the original capture remains compatible"
}
```

`originalEvidenceDigest` is the SHA-256 of the original receipt bytes, the same
value recorded as `RAW_FILE_DIGESTS["invoice-capture.json"]` in
`scripts/lib/capture-evidence.mjs`. The record is tied to that exact release
and digest; the next release needs another review. No real compatibility
review is currently asserted in the inventory (`compatibilityReview: null`).

Keep the original displayed capture version in either case. The invoice
social-card descriptions and change-walkthrough captions must keep naming the
captured version, not the newer launch-facts release. Changing a displayed
version without changing its capture fails with:
`invoice: displayed <shown> differs from captured <captured>.`

## Social cards and search fixtures

The four social-card descriptions that name a capture version (home,
`/editions`, `/install`, `/trust`) are checked against the actual invoice
capture release tag; any other version number in those descriptions, or in the change-walkthrough
and search-guide captions, also fails. Name another tool's version in the page
text instead.
The five card PNGs must match the approved source and copy from the page
sources and capture files. Retaining an old PNG after changing its source
fails with:
`<card>.png: social card is stale for the approved source and copy.`

The generator writes each PNG and its fingerprint in `invoice-og.json`
together. The check compares the two; it does not render the card again,
because fonts differ between machines. Editing a fingerprint by hand to fit an
old PNG would therefore pass. Never do that, and treat a changed fingerprint
without a changed PNG, or a changed PNG nobody looked at, as a review failure.

The link check knows from the extension what each file must be answered with
(`FILE_TYPES` in `scripts/lib/internal-links.mjs`). For a download, the file
name in the `download` attribute counts first, so give a download without an
extension in its address one there, for example `download="report.html"`.

Regenerate cards with `npm run generate:og` and derivatives with the existing
derivative generator only after the capture and page copy are settled.

The search-guide fixture copies in `tests/fixtures/search-guide/` are checked
against the retained SHA-256 table in
`scripts/lib/exhibit-currency.mjs#SEARCH_GUIDE_FIXTURE_DIGESTS`, in addition to
the existing line-selection tests in `tests/search-guide-captures.test.mjs`.
When recapturing the search guide, replace the fixture files, name the release
in `captured-release.txt`, update
`searchCaptures` and its captions in `src/lib/content/search.ts`, and replace
the retained digest table and `SEARCH_GUIDE_CAPTURE_VERSION` together. Never
change the version on its own.

`scripts/check-capture-hygiene.mjs` rejects any release older than the current
one, except in the exact labels that
`readCapturedLabels` in `scripts/lib/exhibit-currency.mjs` returns. A new page
that names a captured version needs an entry there and a check of that version
in the same module. Its other exceptions are listed at the top of the script:
wording that dates a claim, raw capture files, older changelog entries and the
former package versions 0.1.10 and up.

## Refresh workflow

1. Update the source capture, fixture, sample or distribution fact. Never edit
   a historical ZIP or measurement in place.
2. Update the consuming page copy only where the source actually changed.
   Keep historical labels and dates separate from current-release claims.
3. Update the inventory's `originalVersion` (or structured version fields),
   source paths and evidence references.
   When `launch-facts.ts` moves to a new release, update the
   `distribution-facts` group in the same change, replace or clear an older
   `compatibilityReview`, and update the release pinned in
   `tests/launch-truth.test.mjs`.
   A new invoice capture also has a release, run and digests pinned in
   `scripts/check-proof-assets.mjs` and `tests/capture-evidence-parity.test.mjs`.
   Update those only after the new capture has been checked on its own.
4. For a newer release without recapture, add a human-reviewed
   `compatibilityReview` with the exact release, receipt digest, scope,
   reviewer and rationale.
5. Run the offline checks:
   `node --test tests/exhibit-currency.test.mjs` and the normal proof-asset
   truth check in CI. Do not use the checks to infer pixel accuracy from a
   matching hash.

Links to other sites do not gate a merge, because a site may block automated
visitors. Before a release, start the CI workflow by hand with
`check_external_links` and read the result: an HTTP 403 or 429 usually means
the visitor was blocked, a 404 means the link is broken.

## What needs a person

A reviewer must inspect the actual pixels and cropped social cards, confirm
that excerpts convey the same meaning as their sources, and approve any
compatibility decision. A record's `scope` should name the pages inspected and
its `rationale` any limitations. Public readback remains a
separate, authorized step.

These checks catch honest mistakes: a version changed without a new capture, a
card not regenerated, a route or link that broke. They do not detect somebody
who disguises a change on purpose, for example by rewriting a file together
with its recorded digest. A reviewer must read the difference for that.

These offline checks do not add a screenshot generator, rewrite evidence
storage, expire captures by age, relabel captures automatically, compare
encoder bytes across platforms, check external URL availability, or replace
the existing rendered, digest and signature checks. Search-fixture digests
pin the copies retained in this checkout because the original external capture
set is not present here; the Action pins are checked against the linked guide
source only, not by network access.
