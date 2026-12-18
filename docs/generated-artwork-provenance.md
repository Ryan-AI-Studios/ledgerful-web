# Generated artwork provenance

This file records how the one generated illustration on the site was made. The image is a
generated illustration. It is labelled on the page as "Conceptual illustration, not Ledgerful
output." It is never evidence: it is not product output, it is never placed in `public/product`,
`public/evidence` or the share cards, and it is never registered with the captured-evidence
checks. `scripts/lib/illustration-assets.mjs` enforces this.

Alt text (exact): `Abstract illustration of rounded blocks on a dark background. One larger outlined block has faint rings spreading toward the blocks around it.`

## Generator

The shipped picture is drawn by a deterministic drawing script kept in this repository; no image-generation tool or image model was used.
`sharp` is used only to rasterise the SVG; it does not generate the picture.

The whole record is that script. `scripts/illustrations/draw-change-reach.mjs` exports
`drawChangeReach()`, which returns the SVG master text with a `viewBox` of `0 0 2800 1400`. It
reads no file, uses no clock, no randomness, no network, no image-generation tool and no image
model: every coordinate, size and colour is a fixed constant in the file. The picture is built only from
`<rect>` and `<circle>` elements with solid fills, solid strokes and `opacity`; there is no text,
no logo, no image reference, no script and no gradient.

How to reproduce it, exactly:

1. `node scripts/illustrations/draw-change-reach.mjs --write` writes
   `scripts/illustrations/change-reach.svg` (LF, trailing newline). The file is byte-identical to
   what `drawChangeReach()` returns; `tests/illustration-assets.test.mjs` asserts it.
2. `node scripts/generate-illustrations.mjs --svg scripts/illustrations/change-reach.svg --derived-on 2026-12-18`
   renders the SVG master with sharp at density 72, which is its intrinsic size of 2800 x 1400
   pixels with no scaling, then runs the pinned pipeline: a PNG intermediate, resize to 1400 x 700
   with the lanczos3 kernel, AVIF (quality 55, effort 6) and WebP (quality 72, effort 6) with no
   metadata. It writes `public/illustrations/change-reach.avif`,
   `public/illustrations/change-reach.webp` and `public/illustrations/manifest.json`.

Re-running `node scripts/generate-illustrations.mjs --svg scripts/illustrations/change-reach.svg --derived-on 2026-12-18` reproduces the committed AVIF, WebP and manifest byte for byte (checked 2026-12-18 on Windows).

The SVG master is kept at `scripts/illustrations/change-reach.svg`, not under `public/`, so it is
not served. The manifest records its SHA-256 as `source.sha256`, the full-frame crop
`0,0,2800,1400`, and the SHA-256 and size of each shipped file.

### Withdrawn earlier version

The first version of this picture was drawn by code that the Codex CLI agent wrote and ran outside
the project, after looking at a draft found in the Codex generated-images store, whose prompt was not
recorded. The owner chose on 2026-12-17 to replace it with drawing code kept in the project, so the
record would have no gap.

## Prompts

No prompt was sent to an image-generation tool or image model for the shipped picture: its complete description is
the drawing script above, whose constants lay out every shape and colour. The withdrawn earlier
version is described under Generator; its draft prompt was not recorded and is not used.

## Selection and edits

- Composition: a near-black field; faint larger dark blocks behind the cluster for depth; three
  thin concentric teal rings; a loose cluster of nine rounded blocks in the muted dark slate tones
  spread around the centre-left; one larger brand-teal block with a lighter outline; one small
  amber dot on its top-right corner. No text.
- Colours are the dark-theme design tokens as sRGB hex: canvas `#060c0f`, surface-raised `#0c1619`,
  surface-strong `#142226`, rule `#303d41`, brand `#40b7c4`, brand-strong `#78d5e0`, amber
  `#e6b55d` (the only amber in the picture).
- The master is used full frame: crop `0,0,2800,1400` (exactly 2:1), resize to 1400 x 700 with the
  lanczos3 kernel, encode to AVIF (quality 55, effort 6) and WebP (quality 72, effort 6) with no
  metadata. No retouching.
- Made by `scripts/generate-illustrations.mjs`; recorded in `public/illustrations/manifest.json`.

## Files

| File | SHA-256 | Bytes | Pixels |
| --- | --- | --- | --- |
| `scripts/illustrations/change-reach.svg` (master) | `f05b5d3889696838a934ffa4dd3edf3b62a484fb1443a1e1dcc4cc6ec4c845d0` | 1982 | 2800 x 1400 |
| `public/illustrations/change-reach.avif` | `2522eeba995dac784b4b4c623fa1a08be3e1c640578fc34fffa86c0fc632b5d4` | 5469 | 1400 x 700 |
| `public/illustrations/change-reach.webp` | `77fae3385e0d7cfd1577d0d329b86a7470b246ad24b848a3c34613f5d409704f` | 5974 | 1400 x 700 |

## License and usage

No tool reported any licence terms for the withdrawn picture ("not reported"). The current picture
is produced by the project's own drawing script in this repository. Recorded as reported by the
tool; owner to confirm.

## Review record

Reviewed by eye by the coordinating session on 2026-12-18, on the 1400 x 700 preview and the
2800 x 1400 master.

| Criterion | Result |
| --- | --- |
| AC1 no text or pseudo-text | pass (no text element exists in the drawing) |
| AC2 no logos, UI, people or devices | pass (only rounded rectangles, circles and fields) |
| AC3 no invented dependency graph | pass (no connecting lines, no nodes) |
| AC4 changed block identifiable without colour | pass (the larger block has a lighter outline) |
| AC5 palette | pass (every fill and stroke is a dark-theme token; amber is the dot only) |
| AC6 legible at small sizes and in both themes | at 375 px the inner rings are distinguishable; the outermost ring is faint |
| AC7 budgets and metadata | pass (sizes above, under the 80,000 and 120,000 byte budgets; metadata absence checked by the guard) |
| AC8 prompt hygiene | pass (no prompt, no image-generation tool, no image model) |
| AC9 alt-text fidelity | pass (rounded blocks, dark background, one larger outlined block, faint rings) |
