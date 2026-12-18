# Ledgerful brand assets (optimized)

Clean masters live in `masters/`. Sized site outputs are at this folder root.

| Use | Files |
|---|---|
| Header / footer wordmark | `banner-dark-960.webp`, `banner-light-960.webp` (+ `.png`) |
| Header wordmark, compact (<=900px) | `banner-dark-compact.webp`, `banner-light-compact.webp` (+ `.png`) |
| Favicon | `favicon-32*.png`, `icon-*-32.png` |
| Apple touch | `apple-touch-icon.png` / `icon-dark-180.png` |
| High-res icon | `icon-*-512.png` |

**Banners use true alpha** (solid plate backgrounds are chroma-keyed out) so the
wordmark sits on the page canvas. Theme swap is pure CSS in `BrandMark` /
`globals.css` (`html[data-theme="light"]` shows the light wordmark).

The compact header files are made from each theme's keyed 960 banner: the script
crops to the mark's opaque bounding box, scales that mark to 120px tall, and
centres it on a transparent 396x168 canvas (3x of the 132x56 phone box).

Regenerate:

```bash
npm run generate:brand
```

Input priority: `masters/*-master.jpg`, then Desktop `assets/`, then existing
banner PNG as a last resort for re-keying.

## Wordmark master edit (2026-12-18)

At small sizes the final "l" of the original masters read as "i" (a short stem
with a separate amber flag above it). Per the owner's choice (version 2 of a
before/after comparison), `masters/banner-{light,dark}-master.jpg` were replaced
by pixel edits of the previous masters made with the Codex CLI: the final "l" is
a full-height stem matching the "L" and "d" ascenders, and the amber accent is a
small tab attached to the top of that stem. Nothing else in the artwork changed;
the icon masters are untouched. The edit brief, measurements and comparison
sheets are kept in the coordination hub (`conductor/0672-WebDesignSystem/logo-fix/`).
The sized outputs were regenerated with `npm run generate:brand`.
