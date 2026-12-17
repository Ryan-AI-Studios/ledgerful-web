# Generated artwork provenance

This file records how the one generated illustration on the site was made. The image is a
generated illustration. It is labelled on the page as "Conceptual illustration, not Ledgerful
output." It is never evidence: it is not product output, it is never placed in `public/product`,
`public/evidence` or the share cards, and it is never registered with the captured-evidence
checks. `scripts/lib/illustration-assets.mjs` enforces this.

Alt text (exact): `Abstract illustration of rounded blocks on a dark background. One larger outlined block has faint rings spreading toward the blocks around it.`

## Generator

- Tool: Codex CLI, `codex-cli 0.177.4`, run as `codex exec` in an empty working directory with the
  `workspace-write` sandbox and JSON event output. The prompt below was the only input.
- How the file was made, from the events log: the agent first requested a draft from its built-in
  image tool (the draft came back at 1672 x 941, below the requested size) and then drew the final
  picture itself with drawing code it wrote (`System.Drawing` from PowerShell) at 3840 x 2160. The
  shipped picture is **rendered by drawing code written by the Codex CLI agent from the prompt
  below; it is not the output of an image-generation model.** The agent saw its own draft before
  drawing, so the draft may have informed the layout.
- Model, as configured for the CLI on the day: `gpt-6.3-astra`. The events log does not report a
  model version for the agent. Self-reported by the tool: the image tool is "OpenAI built-in
  `image_gen`".
- Run date (UTC): 2026-12-17.

## Prompts

Prompt A, used verbatim for candidates 1 to 4 (with the file name `candidate-N.png` substituted):

```
A wide landscape abstract illustration in a flat, matte, paper-cut style with clean edges. No texture, no grain, no noise. Background: solid very dark blue-slate, color #060c0f, with a few slightly lighter slate floor panels in #0c1619 and #142226. Composition: a loose cluster of nine rounded rectangles of different sizes, placed like rooms on a floor plan with clear gaps between them, in muted slate tones (#142226 and #303d41). One rectangle, near the left third of the image, is clearly larger than all the others. It is filled teal (#40b7c4) and drawn with a thick light outline (#78d5e0). Three thin concentric rings in light teal (#78d5e0) spread outward from that larger rectangle, passing behind some neighboring rectangles and fading out before they reach the far right of the image. One small amber dot (#e6b55d) sits on the top corner of the larger rectangle and is the only amber in the image. Leave generous empty margins around the cluster and keep every shape fully inside the frame. Output the largest landscape size you offer, at least 1536 by 1024 pixels. Strictly forbidden anywhere in the image: any text, letters, numbers, symbols, logos, icons, screens, windows, buttons, charts, graphs, tables, code, people, hands, faces, devices, arrows, lines connecting the rectangles, node-and-link diagrams, glow, lens flare, gradients, neon, purple, grids, stripes, repeating patterns, watermarks and signatures. Save the result as candidate-N.png in the current directory.
```

No other prompt was used. Prompt B in the track plan was never sent.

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
| Retained original `candidate-3.png` (kept outside this repository) | `55c3ff2d257b17f461ea77064eab7637d1fae27a25213285d1ab01f6677fd260` | 150065 | 3840 x 2160 |

## License and usage

Output rights: not reported by the tool. The picture is the output of code written by the tool at
our request. Recorded as reported by the tool; owner to confirm.

## Review record

Reviewed by eye by the coordinating session (Claude Fable 5.2) on 2026-12-17. A second-model text
review cannot judge the pixels and is not cited for these criteria.

| Criterion | Result |
| --- | --- |
| AC1 no text or pseudo-text | pass |
| AC2 no logos, UI, people or devices | pass (no reverse image search was possible) |
| AC3 no invented dependency graph | pass |
| AC4 changed block identifiable without colour | pass |
| AC5 palette | pass (99.7% of pixels within tolerance of a design token; amber 0.05%) |
| AC6 legible at small sizes and in both themes | pass (outermost ring faint at 320px) |
| AC7 budgets and metadata | pass (sizes above; metadata absence checked by the guard) |
| AC8 prompt hygiene | pass |
| AC9 alt-text fidelity | pass |

The shipped AVIF and WebP were decoded and viewed next to the cropped original; they match it.
