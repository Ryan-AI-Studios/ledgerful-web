#!/usr/bin/env node
// draw-change-reach.mjs
//
// The complete record of the change-reach illustration: a drawing script, and
// nothing else. It reads no file, uses no clock, no randomness, no network, no
// image-generation tool and no image model; every coordinate, size and colour below is a fixed
// constant. drawChangeReach() returns the SVG master text; running this file
// with --write stores exactly that text at scripts/illustrations/
// change-reach.svg (LF, trailing newline), which is the byte-identical master
// that scripts/generate-illustrations.mjs renders to the shipped files.
//
// Composition: a near-black field; faint larger blocks behind the cluster for
// depth; three thin concentric rings; a loose cluster of rounded blocks in the
// dark slate tokens spread around the centre-left; one larger block in the
// brand teal with a lighter outline and one small amber dot on its top-right
// corner. All colours are the dark-theme design tokens as sRGB hex, so the
// picture uses the site palette and nothing else.

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const VIEWPORT = Object.freeze({ width: 2800, height: 1400 });

// Dark-theme tokens from src/app/globals.css, as sRGB hex.
export const PALETTE = Object.freeze({
  canvas: "#060c0f",
  surfaceRaised: "#0c1619",
  surfaceStrong: "#142226",
  rule: "#303d41",
  brand: "#40b7c4",
  brandStrong: "#78d5e0",
  amber: "#e6b55d",
});

// Centre of the rings and of the larger block, in viewBox units.
const CENTRE = Object.freeze({ x: 975, y: 690 });

// Faint larger blocks behind the cluster, for depth.
const DEPTH_BLOCKS = Object.freeze([
  Object.freeze({ x: 330, y: 130, width: 860, height: 540, radius: 30, fill: PALETTE.surfaceRaised, opacity: 1 }),
  Object.freeze({ x: 300, y: 420, width: 660, height: 470, radius: 28, fill: PALETTE.surfaceStrong, opacity: 0.45 }),
  Object.freeze({ x: 1490, y: 230, width: 900, height: 830, radius: 36, fill: PALETTE.surfaceRaised, opacity: 0.9 }),
  Object.freeze({ x: 1960, y: 620, width: 440, height: 400, radius: 26, fill: PALETTE.surfaceStrong, opacity: 0.55 }),
  Object.freeze({ x: 1180, y: 900, width: 520, height: 360, radius: 26, fill: PALETTE.surfaceRaised, opacity: 0.6 }),
]);

// Three thin rings spreading out from the larger block; they fade with radius.
const RINGS = Object.freeze([
  Object.freeze({ radius: 380, opacity: 0.3 }),
  Object.freeze({ radius: 510, opacity: 0.2 }),
  Object.freeze({ radius: 640, opacity: 0.13 }),
]);

// The cluster: rounded blocks in the muted dark slate tones.
const CLUSTER_BLOCKS = Object.freeze([
  Object.freeze({ x: 600, y: 250, width: 300, height: 200, radius: 30, fill: PALETTE.rule, opacity: 1 }),
  Object.freeze({ x: 1090, y: 270, width: 420, height: 170, radius: 30, fill: PALETTE.surfaceStrong, opacity: 1 }),
  Object.freeze({ x: 1760, y: 330, width: 430, height: 240, radius: 34, fill: PALETTE.surfaceStrong, opacity: 1 }),
  Object.freeze({ x: 420, y: 520, width: 170, height: 280, radius: 26, fill: PALETTE.surfaceStrong, opacity: 1 }),
  Object.freeze({ x: 1410, y: 520, width: 270, height: 340, radius: 32, fill: PALETTE.rule, opacity: 1 }),
  Object.freeze({ x: 1760, y: 700, width: 460, height: 230, radius: 34, fill: PALETTE.surfaceStrong, opacity: 1 }),
  Object.freeze({ x: 560, y: 1010, width: 270, height: 180, radius: 28, fill: PALETTE.surfaceStrong, opacity: 1 }),
  Object.freeze({ x: 940, y: 1010, width: 350, height: 210, radius: 30, fill: PALETTE.rule, opacity: 1 }),
  Object.freeze({ x: 430, y: 850, width: 200, height: 150, radius: 24, fill: PALETTE.surfaceStrong, opacity: 1 }),
]);

// The one larger block the picture is about: brand fill, lighter outline.
const FOCUS_BLOCK = Object.freeze({
  x: 690,
  y: 510,
  width: 580,
  height: 380,
  radius: 44,
  fill: PALETTE.brand,
  outline: PALETTE.brandStrong,
  outlineWidth: 8,
});

// One small amber dot on the focus block's top-right corner.
const AMBER_DOT = Object.freeze({ cx: 1268, cy: 512, radius: 20 });

function rect(shape) {
  const attributes = [
    `x="${shape.x}"`,
    `y="${shape.y}"`,
    `width="${shape.width}"`,
    `height="${shape.height}"`,
    `rx="${shape.radius}"`,
    `ry="${shape.radius}"`,
    `fill="${shape.fill}"`,
  ];
  if (shape.opacity !== undefined) attributes.push(`opacity="${shape.opacity}"`);
  if (shape.outline !== undefined) {
    attributes.push(`stroke="${shape.outline}"`);
    attributes.push(`stroke-width="${shape.outlineWidth}"`);
  }
  return `<rect ${attributes.join(" ")} />`;
}

function ring({ radius, opacity }) {
  return `<circle cx="${CENTRE.x}" cy="${CENTRE.y}" r="${radius}" fill="none" stroke="${PALETTE.brandStrong}" stroke-width="2" opacity="${opacity}" />`;
}

function dot({ cx, cy, radius }) {
  return `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="${PALETTE.amber}" />`;
}

export function drawChangeReach() {
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEWPORT.width} ${VIEWPORT.height}" width="${VIEWPORT.width}" height="${VIEWPORT.height}">`,
    `  <rect x="0" y="0" width="${VIEWPORT.width}" height="${VIEWPORT.height}" fill="${PALETTE.canvas}" />`,
  ];
  for (const shape of DEPTH_BLOCKS) lines.push(`  ${rect(shape)}`);
  for (const shape of RINGS) lines.push(`  ${ring(shape)}`);
  for (const shape of CLUSTER_BLOCKS) lines.push(`  ${rect(shape)}`);
  lines.push(`  ${rect(FOCUS_BLOCK)}`);
  lines.push(`  ${dot(AMBER_DOT)}`);
  lines.push("</svg>");
  return lines.join("\n") + "\n";
}

export async function main(argv = process.argv.slice(2)) {
  if (argv.length !== 1 || argv[0] !== "--write") {
    throw new Error("usage: node scripts/illustrations/draw-change-reach.mjs --write");
  }
  const outputPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "change-reach.svg");
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, drawChangeReach(), "utf8");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
