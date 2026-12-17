# Generated artwork provenance

This file records how the one generated illustration on the site was made. The image is a
generated illustration. It is labelled on the page as "Conceptual illustration, not Ledgerful
output." It is never evidence: it is not product output, it is never placed in `public/product`,
`public/evidence` or the share cards, and it is never registered with the captured-evidence
checks. `scripts/lib/illustration-assets.mjs` enforces this.

Alt text (exact): `Abstract illustration of rounded blocks on a dark background. One larger outlined block has faint rings spreading toward the blocks around it.`

## Generator

The shipped picture was rendered by drawing code written by the Codex CLI agent from the prompt; not the output of an image-generation model.

What is known, and from where:

- Tool and version: Codex CLI, `codex-cli 0.177.4` (read with `codex --version` on the day; the
  events log does not state a version).
- How it was run (coordinator's record of the command; the events log does not show it):
  `codex exec --skip-git-repo-check -C <empty working directory> -s workspace-write --json` with
  Prompt A below as the argument and standard input closed.
- What the events log for candidate 3 shows, in order: the agent read its local image-generation
  skill document (which names a built-in `image_gen` tool); it opened a 1672 x 941 draft image
  from the Codex generated-images store, measuring its size and one pixel (the log has no
  image-view step and no image-tool call item, so the prompt that produced that draft is not
  recorded and cannot be recovered); it said the draft was below the requested size and that it
  would draw the shapes directly; it then ran drawing code it wrote (`System.Drawing` from
  PowerShell) and saved the 3840 x 2160 file.
- So the prompt record is complete for the prompt we sent and incomplete for whatever the agent
  passed to its own image tool for the discarded draft. The draft may have informed the layout.
- Agent model: `gpt-6.3-astra`, read from the CLI's configuration file on the day. Not confirmed by
  the events log, which reports no model.
- The other three candidates were made the same way, except that one used a different drawing
  method (a PNG encoder written in Node). None of them is shipped.
- Run date (UTC): 2026-12-17.

## Prompts

Prompt A, used verbatim for candidates 1 to 4 (with the file name `candidate-N.png` substituted):

```
A wide landscape abstract illustration in a flat, matte, paper-cut style with clean edges. No texture, no grain, no noise. Background: solid very dark blue-slate, color #060c0f, with a few slightly lighter slate floor panels in #0c1619 and #142226. Composition: a loose cluster of nine rounded rectangles of different sizes, placed like rooms on a floor plan with clear gaps between them, in muted slate tones (#142226 and #303d41). One rectangle, near the left third of the image, is clearly larger than all the others. It is filled teal (#40b7c4) and drawn with a thick light outline (#78d5e0). Three thin concentric rings in light teal (#78d5e0) spread outward from that larger rectangle, passing behind some neighboring rectangles and fading out before they reach the far right of the image. One small amber dot (#e6b55d) sits on the top corner of the larger rectangle and is the only amber in the image. Leave generous empty margins around the cluster and keep every shape fully inside the frame. Output the largest landscape size you offer, at least 1536 by 1024 pixels. Strictly forbidden anywhere in the image: any text, letters, numbers, symbols, logos, icons, screens, windows, buttons, charts, graphs, tables, code, people, hands, faces, devices, arrows, lines connecting the rectangles, node-and-link diagrams, glow, lens flare, gradients, neon, purple, grids, stripes, repeating patterns, watermarks and signatures. Save the result as candidate-N.png in the current directory.
```

No other prompt was sent by us. Prompt B in the track plan was never sent. See Generator above for the draft prompt that is not recorded.

## Selection and edits

- Four candidates were made (the cap was six). All four were drawn by code as described above.
- Candidate 3 was chosen: its rings visibly pass behind the neighbouring blocks at every size
  checked, and it passed all nine acceptance criteria.
- Edits: crop rectangle left 0, top 120, width 3840, height 1920 of the 3840 x 2160 original;
  resize to 1400 x 700 with the lanczos3 kernel; encode to AVIF (quality 55, effort 6) and WebP
  (quality 72, effort 6) with no metadata. No retouching.
- Made by `scripts/generate-illustrations.mjs`; recorded in `public/illustrations/manifest.json`.

## Files

| File | SHA-256 | Bytes | Pixels |
| --- | --- | --- | --- |
| `public/illustrations/change-reach.avif` | `f8b4ef205b88c0f7eea4a694148b95dd7f14bd65a9308d58a649281a8f37e6a5` | 7118 | 1400 x 700 |
| `public/illustrations/change-reach.webp` | `95703cdc31f6dbdf18442f9ffd4d81d093b09feb90a3f48e2d5f43ee7c746cb5` | 9236 | 1400 x 700 |
| Retained original `candidate-3.png` (kept outside git in the hub track folder `0671-WebGeneratedArtwork/originals/`) | `55c3ff2d257b17f461ea77064eab7637d1fae27a25213285d1ab01f6677fd260` | 150065 | 3840 x 2160 |

## License and usage

Output rights: not reported by the tool. The picture is the output of code written by the tool at
our request. Recorded as reported by the tool; owner to confirm.

## Review record

Reviewed by eye by the coordinating session (Claude Fable 5.2) on 2026-12-17. A second-model text
review cannot judge the pixels and is not cited for these criteria.

| Criterion | Result |
| --- | --- |
| AC1 no text or pseudo-text | pass (all four quadrants viewed at 100%) |
| AC2 no logos, UI, people or devices | pass (no reverse image search was possible) |
| AC3 no invented dependency graph | pass |
| AC4 changed block identifiable without colour | pass |
| AC5 palette | pass (99.7% of pixels within tolerance of a design token; amber 0.05%) |
| AC6 legible at small sizes and in both themes | pass (outermost ring faint at 320px) |
| AC7 budgets and metadata | pass (sizes above; metadata absence checked by the guard) |
| AC8 prompt hygiene | pass |
| AC9 alt-text fidelity | pass |

The shipped AVIF and WebP were decoded and viewed next to the cropped original; they match it.
