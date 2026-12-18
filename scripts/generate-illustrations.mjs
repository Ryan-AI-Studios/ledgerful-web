#!/usr/bin/env node
// Produce the generated illustration derivatives from the retained master:
// either the drawing script's SVG (--svg, rendered to a 2800 x 1400 PNG at
// its intrinsic size with no crop) or a raster master (--master, cropped to
// the reviewed region). Both paths then resize through a PNG buffer to the
// pinned size, encode AVIF and WebP with the pinned settings (no metadata),
// and write the manifest that records the source hash, crop, resize kernel and
// both file digests. The illustration stays under public/illustrations; it is
// never evidence and this script touches nothing else.

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import {
  ILLUSTRATION_DIR,
  ILLUSTRATION_MANIFEST,
  ILLUSTRATIONS,
} from "./lib/illustration-assets.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

// The drawing-script master's intrinsic size, in viewBox units, and the
// density that renders it one-to-one (sharp's base is 72 dpi).
export const SVG_MASTER_WIDTH = 2800;
export const SVG_MASTER_HEIGHT = 1400;
const SVG_MASTER_DENSITY = 72;

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

// Renders the SVG master to a PNG buffer of exactly the master's pixel size.
// sharp rasterises SVG at `density` dots per inch; at 72 a viewBox of
// 2800 x 1400 with matching width and height attributes gives 2800 x 1400
// pixels, so nothing is scaled or resampled here.
export async function renderSvgMaster(
  svgBytes,
  { width = SVG_MASTER_WIDTH, height = SVG_MASTER_HEIGHT, density = SVG_MASTER_DENSITY } = {},
) {
  if (!svgBytes || svgBytes.length === 0) {
    throw new Error("SVG master text is required");
  }
  const pngBuffer = await sharp(Buffer.from(svgBytes), { failOn: "error", density }).png().toBuffer();
  const meta = await sharp(pngBuffer, { failOn: "error" }).metadata();
  if (meta.width !== width || meta.height !== height) {
    throw new Error(`SVG master rendered ${meta.width}x${meta.height}, expected ${width}x${height}`);
  }
  return pngBuffer;
}

export async function deriveIllustration({
  masterBytes,
  sourceBytes = masterBytes,
  crop,
  illustration = ILLUSTRATIONS[0],
  derivedOn = todayUtc(),
}) {
  if (!masterBytes || masterBytes.length === 0) {
    throw new Error("master image bytes are required");
  }
  if (!sourceBytes || sourceBytes.length === 0) {
    throw new Error("source bytes are required");
  }
  if (typeof derivedOn !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(derivedOn)) {
    throw new Error(`--derived-on must be a YYYY-MM-DD date, got ${derivedOn}`);
  }
  const generator = illustration.generator ?? {};
  for (const key of ["tool", "version", "method"]) {
    if (typeof generator[key] !== "string" || generator[key].length === 0) {
      throw new Error(`the illustration generator ${key} is required`);
    }
  }
  const master = await sharp(masterBytes, { failOn: "error" }).metadata();
  if (!master.width || !master.height) {
    throw new Error("master image has no pixel dimensions");
  }
  for (const key of ["left", "top", "width", "height"]) {
    if (!Number.isInteger(crop?.[key])) {
      throw new Error(`crop ${key} must be an integer`);
    }
  }
  if (crop.width <= 0 || crop.height <= 0) {
    throw new Error(`crop must have a positive width and height, got ${crop.width}x${crop.height}`);
  }
  if (
    crop.left < 0 ||
    crop.top < 0 ||
    crop.left + crop.width > master.width ||
    crop.top + crop.height > master.height
  ) {
    throw new Error(
      `crop ${crop.left},${crop.top},${crop.width},${crop.height} lies outside the ${master.width}x${master.height} master`,
    );
  }
  if (crop.width !== 2 * crop.height) {
    throw new Error(`crop must be twice as wide as it is tall, got ${crop.width}x${crop.height}`);
  }

  // Same intermediate as generate-proof-derivatives.mjs: a PNG buffer, then encode.
  const pngBuffer = await sharp(masterBytes, { failOn: "error" })
    .extract({ left: crop.left, top: crop.top, width: crop.width, height: crop.height })
    .resize(illustration.width, illustration.height, { kernel: "lanczos3" })
    .png()
    .toBuffer();
  const intermediate = await sharp(pngBuffer).metadata();
  if (intermediate.width !== illustration.width || intermediate.height !== illustration.height) {
    throw new Error(
      `intermediate: expected ${illustration.width}x${illustration.height}, got ${intermediate.width}x${intermediate.height}`,
    );
  }

  const dir = path.join(ROOT, ILLUSTRATION_DIR);
  await mkdir(dir, { recursive: true });

  const files = [];
  for (const format of ["avif", "webp"]) {
    const encoderArgs = illustration.encoders[format];
    const pipeline = sharp(pngBuffer);
    const outputBytes = await (format === "avif"
      ? pipeline.avif(encoderArgs)
      : pipeline.webp(encoderArgs)
    ).toBuffer();
    const outMeta = await sharp(outputBytes, { failOn: "error" }).metadata();
    if (outMeta.width !== illustration.width || outMeta.height !== illustration.height) {
      throw new Error(`${illustration.asset}.${format}: unexpected derivative dimensions`);
    }
    if (outMeta.exif || outMeta.xmp || outMeta.iptc) {
      throw new Error(`${illustration.asset}.${format}: derivative carries metadata`);
    }
    const outputPath = path.join(dir, `${illustration.asset}.${format}`);
    await writeFile(outputPath, outputBytes);
    files.push({
      path: `illustrations/${illustration.asset}.${format}`,
      format,
      sha256: sha256(outputBytes),
      size: outputBytes.length,
      encoder: { quality: encoderArgs.quality, effort: encoderArgs.effort },
    });
  }

  const source = {
    sha256: sha256(sourceBytes),
    size: sourceBytes.length,
    width: master.width,
    height: master.height,
    crop: { left: crop.left, top: crop.top, width: crop.width, height: crop.height },
    resize: "lanczos3",
  };

  const manifest = {
    schemaVersion: 1,
    kind: "generated-illustration",
    evidence: false,
    derivedOn,
    assets: [
      {
        name: illustration.asset,
        generator: {
          tool: generator.tool,
          version: generator.version,
          method: generator.method,
        },
        width: illustration.width,
        height: illustration.height,
        source,
        files,
      },
    ],
  };
  const manifestPath = path.join(ROOT, ILLUSTRATION_MANIFEST);
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");

  return { source, files, manifestPath };
}

function parseCrop(value) {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error("--crop is required as left,top,width,height");
  }
  const parts = value.split(",").map((part) => Number(part.trim()));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) {
    throw new Error(`--crop must be four integers, got ${value}`);
  }
  const [left, top, width, height] = parts;
  return { left, top, width, height };
}

async function main(argv = process.argv.slice(2)) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === "--master" || flag === "--svg" || flag === "--crop" || flag === "--derived-on") {
      options[flag.slice(2)] = argv[index + 1];
      index += 1;
    } else {
      throw new Error(`unknown argument: ${flag}`);
    }
  }
  if (options.master && options.svg) {
    throw new Error("--master and --svg are exclusive; give exactly one master");
  }
  if (!options.master && !options.svg) {
    throw new Error("--master <absolute path> or --svg <path> is required");
  }
  const derivedOn = options["derived-on"] ?? todayUtc();
  let masterBytes;
  let sourceBytes;
  let crop;
  if (options.svg) {
    // The drawing script's SVG is the source of record: its bytes are hashed
    // into the manifest, and it is rendered at its intrinsic size so the crop
    // is the full 2800 x 1400 frame.
    sourceBytes = await readFile(options.svg);
    masterBytes = await renderSvgMaster(sourceBytes);
    crop = options.crop
      ? parseCrop(options.crop)
      : { left: 0, top: 0, width: SVG_MASTER_WIDTH, height: SVG_MASTER_HEIGHT };
  } else {
    if (!path.isAbsolute(options.master)) {
      throw new Error(`--master must be an absolute path, got ${options.master}`);
    }
    masterBytes = await readFile(options.master);
    sourceBytes = masterBytes;
    crop = parseCrop(options.crop);
  }
  const { files, manifestPath } = await deriveIllustration({
    masterBytes,
    sourceBytes,
    crop,
    illustration: ILLUSTRATIONS[0],
    derivedOn,
  });
  for (const file of files) {
    console.log(
      `[generate-illustrations] ${ILLUSTRATIONS[0].asset}.${file.format} ${file.size} bytes sha256 ${file.sha256}`,
    );
  }
  console.log(`[generate-illustrations] wrote ${path.relative(ROOT, manifestPath)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
