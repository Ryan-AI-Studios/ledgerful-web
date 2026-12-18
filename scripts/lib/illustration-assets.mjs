// illustration-assets.mjs
//
// Pinned strings, dimensions, budgets and the guard for the one generated
// editorial illustration (public/illustrations, never public/product or
// public/evidence). verifyIllustrations keeps a generated illustration
// separate from captured evidence: before the directory exists it passes only
// when nothing references it, once it exists it must be complete and
// consistent, and no capture registry, share card or other source file may
// register it.
//
// verifyIllustrations never throws. Every message it returns starts with
// "illustrations:"; an empty array means the state is consistent.

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

export const ILLUSTRATION_DIR = "public/illustrations";
export const ILLUSTRATION_MANIFEST = "public/illustrations/manifest.json";
export const ILLUSTRATION_PROVENANCE_DOC = "docs/generated-artwork-provenance.md";
export const CONCEPT_COMPONENT = "src/components/concept-illustration.tsx";

export const ILLUSTRATIONS = Object.freeze([
  Object.freeze({
    asset: "change-reach",
    width: 1400,
    height: 700,
    maxBytes: Object.freeze({ avif: 80000, webp: 120000 }),
    encoders: Object.freeze({
      avif: Object.freeze({ quality: 55, effort: 6 }),
      webp: Object.freeze({ quality: 72, effort: 6 }),
    }),
    generator: Object.freeze({
      tool: "ledgerful-web drawing script",
      version: "scripts/illustrations/draw-change-reach.mjs",
      method:
        "drawn by a deterministic drawing script kept in this repository; no image-generation tool or image model was used",
    }),
    alt: "Abstract illustration of rounded blocks on a dark background. One larger outlined block has faint rings spreading toward the blocks around it.",
    captionLabel: "Conceptual illustration, not Ledgerful output.",
    captionText: "A change in one module can reach other modules.",
  }),
]);

const CAPTURE_REGISTRIES = [
  "public/evidence/invoice-capture-provenance.json",
  "public/evidence/invoice-og.json",
  "public/evidence/capture-lines.json",
  "src/components/captured-evidence.ts",
  "src/components/artifact-preview.tsx",
  "src/components/hero-proof.tsx",
  "src/components/evidence-panel.tsx",
];

const SHARE_CARD_SCRIPTS = [
  "scripts/generate-og-images.mjs",
  "scripts/lib/invoice-proof-cards.mjs",
];

const PROVENANCE_HEADINGS = [
  "## Generator",
  "## Prompts",
  "## Selection and edits",
  "## Files",
  "## License and usage",
  "## Review record",
];

const METADATA_MARKERS = ["c2pa", "jumb", "caBX"];
const FORBIDDEN_COMPONENT_TERMS = [
  "evidence-frame",
  "terminal-window",
  "ArtifactPreview",
  "captured-evidence",
];
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".css"]);
const IMAGE_EXTENSIONS = new Set([".png", ".webp", ".avif", ".jpg", ".jpeg"]);
const DIGEST_PATTERN = /^[0-9a-f]{64}$/;
const PERSONAL_PATH_PATTERN = /(?:[A-Za-z]:[\\/]Users[\\/]|[\\/]Users[\\/]|\/home\/)/i;

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function readText(filePath) {
  try {
    return await readFile(filePath, "utf8");
  } catch {
    return null;
  }
}

// Reads a file that may legitimately be absent. An absent file (ENOENT) is
// still allowed and returns null, but a path that exists and cannot be read
// (a directory, a permission error, anything else) is reported as
// "cannot read <path>" so the guard fails closed instead of looking at an
// empty string or skipping the file.
async function readOrReport(filePath, relativePath, errors, options = { encoding: "utf8" }) {
  try {
    return await readFile(filePath, options);
  } catch (error) {
    if (error?.code !== "ENOENT") {
      errors.push(`illustrations: cannot read ${relativePath}`);
    }
    return null;
  }
}

// Walks the source tree. A directory that cannot be read is reported through
// the caller's error list when one is supplied, so an unreadable tree fails
// closed instead of looking like "nothing references it". An entry named like a
// source file that is not a readable file (for example a directory named
// notes.css) is still returned, so the caller's read reports it instead of the
// walk stepping over it.
async function walkSourceFiles(dir, errors = null, relative = (filePath) => filePath) {
  const found = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    if (errors) errors.push(`illustrations: cannot read ${relative(dir)}`);
    return found;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const isSourceName = SOURCE_EXTENSIONS.has(path.extname(entry.name));
    if (entry.isDirectory()) {
      if (isSourceName) {
        found.push(full);
      } else {
        found.push(...(await walkSourceFiles(full, errors, relative)));
      }
    } else if (isSourceName) {
      found.push(full);
    }
  }
  return found;
}

// Walks a capture tree (public/product, public/evidence) recursively, so a
// nested copy of an illustration is found too. An absent tree is allowed; a
// tree that cannot be read is reported through the caller's error list. An
// entry named like an image that is not a readable file is still returned, so
// the caller's read reports it.
async function walkImageFiles(dir, errors = null, relative = (filePath) => filePath) {
  const found = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (errors && error?.code !== "ENOENT") {
      errors.push(`illustrations: cannot read ${relative(dir)}`);
    }
    return found;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const isImageName = IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase());
    if (entry.isDirectory()) {
      if (isImageName) {
        found.push(full);
      } else {
        found.push(...(await walkImageFiles(full, errors, relative)));
      }
    } else if (isImageName) {
      found.push(full);
    }
  }
  return found;
}

function attr(tag, name) {
  return tag.match(new RegExp(String.raw`\b${name}="([^"]*)"`))?.[1];
}

function isInteger(value) {
  return Number.isInteger(value);
}

// Runs one numbered step; a surprise inside a step is reported as an
// illustrations: message instead of escaping the function.
async function step(errors, label, body) {
  try {
    await body();
  } catch (error) {
    errors.push(`illustrations: ${label} check could not finish (${error?.message ?? String(error)})`);
  }
}

export async function verifyIllustrations(root, illustrations = ILLUSTRATIONS) {
  const errors = [];
  const relative = (filePath) => path.relative(root, filePath).split(path.sep).join("/");
  const at = (relativePath) => path.join(root, relativePath);
  // The same file can be met by more than one step; report each message once.
  const finish = () => [...new Set(errors)];

  const dirPath = at(ILLUSTRATION_DIR);
  const componentPath = at(CONCEPT_COMPONENT);
  const dirExists = existsSync(dirPath);
  const componentExists = existsSync(componentPath);

  // 1. State.
  let pageUses = false;
  await step(errors, "home page state", async () => {
    const pageText = await readText(at("src/app/page.tsx"));
    if (pageText === null) {
      errors.push("illustrations: cannot read src/app/page.tsx");
    }
    pageUses = pageText !== null && pageText.includes("ConceptIllustration");
  });
  if (!dirExists && (componentExists || pageUses)) {
    errors.push(
      "illustrations: half-added state (the component or page references illustrations but public/illustrations is absent)",
    );
  } else if (dirExists && !componentExists && pageUses) {
    errors.push(
      "illustrations: half-added state (the page uses the concept component but src/components/concept-illustration.tsx is absent)",
    );
  }

  // 2. Source closure (always).
  await step(errors, "source closure", async () => {
    const rootSources = await walkSourceFiles(at("src"), errors, relative);
    for (const file of rootSources) {
      const relativePath = relative(file);
      if (relativePath === CONCEPT_COMPONENT) continue;
      const text = await readOrReport(file, relativePath, errors);
      if (text !== null && text.includes("/illustrations/")) {
        errors.push(
          `illustrations: ${relativePath} references /illustrations/ but is not the concept component`,
        );
      }
    }
    for (const script of SHARE_CARD_SCRIPTS) {
      const text = await readOrReport(at(script), script, errors);
      if (text !== null && text.includes("illustrations")) {
        errors.push(`illustrations: share-card script ${script} references illustrations`);
      }
    }
  });

  // 3. Capture registries (always).
  await step(errors, "capture registries", async () => {
    for (const registry of CAPTURE_REGISTRIES) {
      const text = await readOrReport(at(registry), registry, errors);
      if (text !== null && text.includes("illustrations")) {
        errors.push(
          `illustrations: ${registry} mentions illustrations; illustrations are never registered as evidence`,
        );
      }
    }
  });

  if (!dirExists) return finish();

  // 4. Directory closure.
  const present = new Set();
  await step(errors, "illustration directory", async () => {
    const expected = new Set(["manifest.json"]);
    for (const illustration of illustrations) {
      expected.add(`${illustration.asset}.avif`);
      expected.add(`${illustration.asset}.webp`);
    }
    const entries = await readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile()) present.add(entry.name);
      if (!entry.isFile() || !expected.has(entry.name)) {
        errors.push(`illustrations: unexpected entry ${entry.name}`);
      }
    }
    for (const name of expected) {
      if (!present.has(name)) errors.push(`illustrations: missing ${name}`);
    }
  });

  // 5. Manifest.
  let manifest = null;
  await step(errors, "manifest", async () => {
    const text = await readText(at(ILLUSTRATION_MANIFEST));
    if (text === null) {
      errors.push(`illustrations: missing ${ILLUSTRATION_MANIFEST}`);
      return;
    }
    try {
      manifest = JSON.parse(text);
    } catch {
      errors.push(`illustrations: ${ILLUSTRATION_MANIFEST} is not valid JSON`);
      return;
    }
    if (manifest.schemaVersion !== 1) {
      errors.push("illustrations: manifest schemaVersion must be 1");
    }
    if (manifest.kind !== "generated-illustration") {
      errors.push('illustrations: manifest kind must be "generated-illustration"');
    }
    if (manifest.evidence !== false) {
      errors.push("illustrations: manifest must record evidence: false");
    }
    if (typeof manifest.derivedOn !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(manifest.derivedOn)) {
      errors.push("illustrations: manifest derivedOn must be a YYYY-MM-DD date");
    }
    const assets = Array.isArray(manifest.assets) ? manifest.assets : [];
    const expectedNames = illustrations.map((illustration) => illustration.asset);
    const recordedNames = assets.map((entry) => entry?.name);
    if (JSON.stringify([...recordedNames].sort()) !== JSON.stringify([...expectedNames].sort())) {
      errors.push(
        `illustrations: manifest assets (${recordedNames.join(", ")}) do not match the configured illustrations (${expectedNames.join(", ")})`,
      );
    }
    for (const illustration of illustrations) {
      const entry = assets.find((candidate) => candidate?.name === illustration.asset);
      if (!entry) {
        errors.push(`illustrations: manifest has no entry for ${illustration.asset}`);
        continue;
      }
      const generator = entry.generator ?? {};
      const expectedGenerator = illustration.generator ?? {};
      if (
        generator.tool !== expectedGenerator.tool ||
        generator.version !== expectedGenerator.version ||
        generator.method !== expectedGenerator.method
      ) {
        errors.push(
          `illustrations: manifest ${illustration.asset} generator must name the pinned tool, version and method`,
        );
      }
      if (entry.width !== illustration.width) {
        errors.push(`illustrations: manifest ${illustration.asset} width must be ${illustration.width}`);
      }
      if (entry.height !== illustration.height) {
        errors.push(`illustrations: manifest ${illustration.asset} height must be ${illustration.height}`);
      }
      const source = entry.source ?? {};
      if (!DIGEST_PATTERN.test(String(source.sha256 ?? ""))) {
        errors.push(`illustrations: manifest ${illustration.asset} source.sha256 must be 64 hex digits`);
      }
      if (isInteger(source.width) && isInteger(source.height)) {
        const crop = source.crop ?? {};
        const cropKeys = ["left", "top", "width", "height"];
        if (cropKeys.every((key) => isInteger(crop[key]))) {
          if (crop.width <= 0 || crop.height <= 0) {
            errors.push(
              `illustrations: manifest ${illustration.asset} crop must have a positive width and height`,
            );
          }
          if (
            crop.left < 0 ||
            crop.top < 0 ||
            crop.left + crop.width > source.width ||
            crop.top + crop.height > source.height
          ) {
            errors.push(`illustrations: manifest ${illustration.asset} crop lies outside the source`);
          }
          if (crop.width !== 2 * crop.height) {
            errors.push(`illustrations: manifest ${illustration.asset} crop must be twice as wide as it is tall`);
          }
        } else {
          errors.push(
            `illustrations: manifest ${illustration.asset} crop must have integer left, top, width and height`,
          );
        }
      } else {
        errors.push(`illustrations: manifest ${illustration.asset} source dimensions must be integers`);
      }
      const files = Array.isArray(entry.files) ? entry.files : [];
      if (files.length !== 2) {
        errors.push(`illustrations: manifest ${illustration.asset} must record exactly two files`);
      }
      for (const format of ["avif", "webp"]) {
        const file = files.find((candidate) => candidate?.format === format);
        if (!file) {
          errors.push(`illustrations: manifest ${illustration.asset} has no ${format} file entry`);
          continue;
        }
        if (file.path !== `illustrations/${illustration.asset}.${format}`) {
          errors.push(
            `illustrations: manifest ${illustration.asset} ${format} path must be illustrations/${illustration.asset}.${format}`,
          );
        }
        if (!DIGEST_PATTERN.test(String(file.sha256 ?? ""))) {
          errors.push(`illustrations: manifest ${illustration.asset} ${format} sha256 must be 64 hex digits`);
        }
        if (!isInteger(file.size)) {
          errors.push(`illustrations: manifest ${illustration.asset} ${format} size must be an integer`);
        }
        const encoder = file.encoder;
        const expectedEncoder = illustration.encoders[format];
        const encoderKeys =
          encoder && typeof encoder === "object" && !Array.isArray(encoder) ? Object.keys(encoder) : [];
        const encoderMatches =
          encoderKeys.length === Object.keys(expectedEncoder).length &&
          encoderKeys.every(
            (key) =>
              Object.prototype.hasOwnProperty.call(expectedEncoder, key) &&
              encoder[key] === expectedEncoder[key],
          );
        if (!encoderMatches) {
          errors.push(
            `illustrations: manifest ${illustration.asset} ${format} encoder does not match the pinned settings`,
          );
        }
      }
    }
  });

  const manifestFile = (asset, format) =>
    manifest?.assets
      ?.find((entry) => entry?.name === asset)
      ?.files?.find((file) => file?.format === format) ?? null;

  // 6. Per shipped file.
  const shippedDigests = new Set();
  await step(errors, "shipped files", async () => {
    for (const illustration of illustrations) {
      for (const format of ["avif", "webp"]) {
        const name = `${illustration.asset}.${format}`;
        const relativePath = `${ILLUSTRATION_DIR}/${name}`;
        const filePath = at(relativePath);
        if (!existsSync(filePath)) continue;
        let bytes;
        try {
          bytes = await readFile(filePath);
        } catch (error) {
          errors.push(`illustrations: ${relativePath} could not be read (${error?.message ?? String(error)})`);
          continue;
        }
        const digest = sha256(bytes);
        shippedDigests.add(digest);
        const recorded = manifestFile(illustration.asset, format);
        if (recorded && recorded.sha256 !== digest) {
          errors.push(`illustrations: ${relativePath} digest does not match the manifest`);
        }
        if (recorded && recorded.size !== bytes.length) {
          errors.push(`illustrations: ${relativePath} size does not match the manifest`);
        }
        const max = illustration.maxBytes?.[format];
        if (typeof max === "number" && bytes.length > max) {
          errors.push(`illustrations: ${relativePath} is ${bytes.length} bytes, over the ${max} budget`);
        }
        // Raw-byte marker scan first, so a corrupt file still reports.
        const text = bytes.toString("latin1");
        const markers = METADATA_MARKERS.filter((marker) => text.includes(marker));
        const signature = format === "avif"
          ? text.slice(4, 8) === "ftyp" && (text.slice(8, 12) === "avif" || text.slice(8, 12) === "avis")
          : text.slice(0, 4) === "RIFF" && text.slice(8, 12) === "WEBP";
        if (!signature) {
          errors.push(`illustrations: ${relativePath} is not a valid ${format} file`);
        }
        let meta = null;
        try {
          meta = await sharp(bytes, { failOn: "error" }).metadata();
        } catch {
          errors.push(`illustrations: ${relativePath} could not be decoded`);
        }
        const metadataFields = [];
        if (meta) {
          if (meta.width !== illustration.width || meta.height !== illustration.height) {
            errors.push(
              `illustrations: ${relativePath} expected ${illustration.width}x${illustration.height}, got ${meta.width}x${meta.height}`,
            );
          }
          if (meta.exif) metadataFields.push("exif");
          if (meta.xmp) metadataFields.push("xmp");
          if (meta.iptc) metadataFields.push("iptc");
        }
        if (metadataFields.length > 0 || markers.length > 0) {
          const found = [...metadataFields, ...markers.map((marker) => `marker ${marker}`)];
          errors.push(`illustrations: ${relativePath} carries metadata (${found.join(", ")})`);
        }
      }
    }
  });

  // 7. No copied-in evidence.
  await step(errors, "capture directories", async () => {
    for (const dir of ["public/product", "public/evidence"]) {
      for (const filePath of await walkImageFiles(at(dir), errors, relative)) {
        const relativePath = relative(filePath);
        const bytes = await readOrReport(filePath, relativePath, errors, {});
        if (bytes === null) continue;
        if (shippedDigests.has(sha256(bytes))) {
          errors.push(`illustrations: ${relativePath} is byte-identical to an illustration`);
        }
      }
    }
  });

  // 8. Provenance document.
  await step(errors, "provenance document", async () => {
    const text = await readText(at(ILLUSTRATION_PROVENANCE_DOC));
    if (text === null) {
      errors.push(`illustrations: provenance document ${ILLUSTRATION_PROVENANCE_DOC} is missing`);
      return;
    }
    const problems = [];
    for (const heading of PROVENANCE_HEADINGS) {
      if (!text.includes(heading)) problems.push(`is missing the heading "${heading}"`);
    }
    for (const illustration of illustrations) {
      const method = illustration.generator?.method;
      if (typeof method === "string" && !text.includes(method)) {
        problems.push(`does not record the generator method sentence for ${illustration.asset}`);
      }
      if (!text.includes(illustration.alt)) {
        problems.push(`does not quote the pinned alt text for ${illustration.asset}`);
      }
      const sourceDigest = manifest?.assets?.find((entry) => entry?.name === illustration.asset)?.source?.sha256;
      if (typeof sourceDigest === "string" && !text.includes(sourceDigest)) {
        problems.push(`does not record the source sha256 for ${illustration.asset}`);
      }
      for (const format of ["avif", "webp"]) {
        const recorded = manifestFile(illustration.asset, format);
        const digest = recorded?.sha256 ?? (existsSync(at(`${ILLUSTRATION_DIR}/${illustration.asset}.${format}`))
          ? sha256(await readFile(at(`${ILLUSTRATION_DIR}/${illustration.asset}.${format}`)))
          : null);
        if (digest && !text.includes(digest)) {
          problems.push(`does not record the sha256 of ${illustration.asset}.${format}`);
        }
      }
    }
    if (PERSONAL_PATH_PATTERN.test(text)) {
      problems.push("names a user profile path");
    }
    for (const problem of problems) {
      errors.push(`illustrations: provenance ${ILLUSTRATION_PROVENANCE_DOC} ${problem}`);
    }
  });

  // 9. Component contract (only when the component exists).
  if (componentExists) {
    await step(errors, "concept component", async () => {
      const source = (await readText(componentPath)) ?? "";
      const pictures = [...source.matchAll(/<picture\b[^>]*>[\s\S]*?<\/picture>/g)].map((match) => match[0]);
      if (pictures.length !== 1) {
        errors.push("illustrations: the concept component must contain exactly one <picture> block");
      }
      const picture = pictures[0] ?? "";
      const sourceMatches = [...picture.matchAll(/<source\b[^>]*\/>/g)];
      const sourceTags = sourceMatches.map((match) => match[0]);
      const imageMatches = [...picture.matchAll(/<img\b[^>]*\/>/g)];
      const imageTags = imageMatches.map((match) => match[0]);
      for (const illustration of illustrations) {
        const expectedAvif = `/illustrations/${illustration.asset}.avif`;
        const expectedWebp = `/illustrations/${illustration.asset}.webp`;
        const ordered = sourceTags.length === 2 &&
          attr(sourceTags[0], "srcSet") === expectedAvif &&
          attr(sourceTags[0], "type") === "image/avif" &&
          attr(sourceTags[1], "srcSet") === expectedWebp &&
          attr(sourceTags[1], "type") === "image/webp";
        if (!ordered) {
          errors.push(
            `illustrations: the concept component picture must offer AVIF then WebP for ${illustration.asset}`,
          );
        }
        if (imageTags.length !== 1) {
          errors.push(`illustrations: the concept component must contain exactly one <img> element`);
          continue;
        }
        const [image] = imageTags;
        const sourcesBeforeImage =
          sourceMatches.length === 2 &&
          sourceMatches.every((match) => match.index < imageMatches[0].index);
        if (!sourcesBeforeImage) {
          errors.push(
            "illustrations: the concept component picture must put both <source> elements before <img>",
          );
        }
        const hasDimension = (name, value) => new RegExp(String.raw`\b${name}=\{${value}\}`).test(image);
        if (
          attr(image, "src") !== expectedWebp ||
          attr(image, "alt") !== illustration.alt ||
          attr(image, "loading") !== "lazy" ||
          attr(image, "decoding") !== "async" ||
          attr(image, "className") !== "concept-figure-media" ||
          !hasDimension("width", illustration.width) ||
          !hasDimension("height", illustration.height) ||
          /\bstyle\s*=|\{\s*\.\.\./.test(picture)
        ) {
          errors.push(
            `illustrations: the concept component img source, alt, class, loading, decoding, dimensions or inline style differ from the pinned ${illustration.asset} contract`,
          );
        }
        if (!picture.includes(`srcSet="${expectedAvif}"`) || !picture.includes(`srcSet="${expectedWebp}"`)) {
          errors.push(`illustrations: the concept component picture must reference the ${illustration.asset} files`);
        }
      }
      const figure = source.match(/<figure\b[^>]*>/);
      if (!figure || attr(figure[0], "className") !== "concept-figure") {
        errors.push('illustrations: the concept component picture must sit in <figure className="concept-figure">');
      } else if (picture) {
        const figureStart = source.indexOf(figure[0]);
        const figureEnd = source.indexOf("</figure>", figureStart);
        const pictureStart = source.indexOf(picture);
        if (figureEnd < 0 || pictureStart < figureStart || pictureStart > figureEnd) {
          errors.push('illustrations: the concept component picture must sit inside <figure className="concept-figure">');
        }
      }
      const captionTags = [...source.matchAll(/<figcaption\b[^>]*>[\s\S]*?<\/figcaption>/g)].map((match) => match[0]);
      const captionOpen = [...source.matchAll(/<figcaption\b[^>]*>/g)].map((match) => match[0]);
      if (captionTags.length !== 1 || attr(captionOpen[0] ?? "", "className") !== "concept-figure-caption") {
        errors.push(
          'illustrations: the concept component must contain one <figcaption className="concept-figure-caption">',
        );
      } else {
        const [caption] = captionTags;
        for (const illustration of illustrations) {
          if (!caption.includes(illustration.captionLabel) || !caption.includes(illustration.captionText)) {
            errors.push(
              `illustrations: the concept figure caption must carry the pinned label and text for ${illustration.asset}`,
            );
          }
        }
      }
      for (const term of FORBIDDEN_COMPONENT_TERMS) {
        if (source.includes(term)) {
          errors.push(`illustrations: the concept component must not use ${term}`);
        }
      }
      const css = await readText(at("src/app/globals.css"));
      if (css === null) {
        errors.push("illustrations: src/app/globals.css is missing");
      } else {
        if (!css.includes(".concept-figure-media")) {
          errors.push("illustrations: src/app/globals.css has no .concept-figure-media rule");
        }
        if (!/@media print\s*\{\s*\.concept-figure\s*\{\s*display:\s*none/.test(css)) {
          errors.push("illustrations: src/app/globals.css must hide .concept-figure in print");
        }
      }
    });

    // 10. Page contract (only when the component exists).
    await step(errors, "home page", async () => {
      const relativePath = "src/app/page.tsx";
      const page = await readText(at(relativePath));
      if (page === null) {
        errors.push(`illustrations: ${relativePath} is missing`);
        return;
      }
      if (!/import\s*\{\s*ConceptIllustration\s*\}\s*from\s*"@\/components\/concept-illustration"/.test(page)) {
        errors.push(
          `illustrations: ${relativePath} does not import ConceptIllustration from "@/components/concept-illustration"`,
        );
      }
      const placements = [...page.matchAll(/<ConceptIllustration\s*\/>/g)];
      if (placements.length === 0) {
        errors.push("illustrations: the concept component is not placed");
      } else if (placements.length > 1) {
        errors.push(`illustrations: the concept component is placed ${placements.length} times`);
      } else {
        const problemIndex = page.indexOf('id="problem"');
        const sectionEnd = problemIndex < 0 ? -1 : page.indexOf("</section>", problemIndex);
        const placementIndex = placements[0].index ?? -1;
        if (problemIndex < 0 || sectionEnd < 0 || placementIndex < problemIndex || placementIndex > sectionEnd) {
          errors.push("illustrations: the concept component is placed outside the #problem section");
        }
      }
      const pageSources = [
        ...(await walkSourceFiles(at("src/app"))),
        ...(await walkSourceFiles(at("src/components"))),
      ];
      for (const file of pageSources) {
        const filePath = relative(file);
        if (filePath === CONCEPT_COMPONENT || filePath === relativePath) continue;
        const text = await readText(file);
        if (text !== null && text.includes("ConceptIllustration")) {
          errors.push(`illustrations: ${filePath} references ConceptIllustration outside the home page`);
        }
      }
    });
  }

  return finish();
}
