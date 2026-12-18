import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { ILLUSTRATIONS, verifyIllustrations } from "../scripts/lib/illustration-assets.mjs";
import { deriveIllustration, renderSvgMaster } from "../scripts/generate-illustrations.mjs";
import { drawChangeReach } from "../scripts/illustrations/draw-change-reach.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const ILLUSTRATION = ILLUSTRATIONS[0];
const DIR = "public/illustrations";
const DRAWING_MASTER = path.join(root, "scripts/illustrations/change-reach.svg");
const SOURCE_DIGEST = sha256(Buffer.from("synthetic retained master"));

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function flatImage(width, height) {
  return sharp({ create: { width, height, channels: 3, background: "#0c1619" } });
}

let imageCache;
function syntheticImages() {
  imageCache ??= (async () => {
    const avif = await flatImage(1400, 700).avif({ quality: 55, effort: 0 }).toBuffer();
    const webp = await flatImage(1400, 700).webp({ quality: 72, effort: 0 }).toBuffer();
    return { avif, webp };
  })();
  return imageCache;
}

const COMPONENT_TEXT = `export function ConceptIllustration() {
  return (
    <figure className="concept-figure">
      <picture>
        <source srcSet="/illustrations/change-reach.avif" type="image/avif" />
        <source srcSet="/illustrations/change-reach.webp" type="image/webp" />
        <img
          loading="lazy"
          decoding="async"
          className="concept-figure-media"
          src="/illustrations/change-reach.webp"
          alt="${ILLUSTRATION.alt}"
          width={1400}
          height={700}
        />
      </picture>
      <figcaption className="concept-figure-caption">
        <strong>${ILLUSTRATION.captionLabel}</strong> ${ILLUSTRATION.captionText}
      </figcaption>
    </figure>
  );
}
`;

const PAGE_TEXT = `import { ConceptIllustration } from "@/components/concept-illustration";

export default function Page() {
  return (
    <main>
      <section className="split-band" id="problem">
        <div className="problem-grid">
          <article>Problem</article>
        </div>
        <ConceptIllustration />
      </section>
      <section className="content-band" id="produces">
        <h2>From change risk to evidence</h2>
      </section>
    </main>
  );
}
`;

const CSS_TEXT = `.concept-figure {
  display: grid;
}

.concept-figure-media {
  display: block;
  width: 100%;
  height: auto;
}

@media print {
  .concept-figure {
    display: none;
  }
}
`;

function manifestText({ avif, webp, evidence = false }) {
  return JSON.stringify({
    schemaVersion: 1,
    kind: "generated-illustration",
    evidence,
    derivedOn: "2026-12-17",
    assets: [
      {
        name: "change-reach",
        generator: { ...ILLUSTRATION.generator },
        width: 1400,
        height: 700,
        source: {
          sha256: SOURCE_DIGEST,
          size: 1982,
          width: 2800,
          height: 1400,
          crop: { left: 0, top: 0, width: 2800, height: 1400 },
          resize: "lanczos3",
        },
        files: [
          {
            path: "illustrations/change-reach.avif",
            format: "avif",
            sha256: sha256(avif),
            size: avif.length,
            encoder: { quality: 55, effort: 6 },
          },
          {
            path: "illustrations/change-reach.webp",
            format: "webp",
            sha256: sha256(webp),
            size: webp.length,
            encoder: { quality: 72, effort: 6 },
          },
        ],
      },
    ],
  }, null, 2) + "\n";
}

function provenanceText({ avif, webp, extra = "" }) {
  return `# Generated artwork provenance

## Generator

Synthetic fixture. ${ILLUSTRATION.generator.method}

## Prompts

Synthetic fixture prompt.

## Selection and edits

No retouching.

## Files

| File | SHA-256 |
|---|---|
| change-reach.avif | ${sha256(avif)} |
| change-reach.webp | ${sha256(webp)} |
| source | ${SOURCE_DIGEST} |

Alt text: ${ILLUSTRATION.alt}

## License and usage

Not reported by the tool. Recorded as reported by the tool; owner to confirm.

## Review record

Synthetic fixture.

${extra}
`;
}

async function writeFixture(dir) {
  const { avif, webp } = await syntheticImages();
  await mkdir(path.join(dir, "src/app"), { recursive: true });
  await mkdir(path.join(dir, "src/components"), { recursive: true });
  await mkdir(path.join(dir, "public/evidence"), { recursive: true });
  await mkdir(path.join(dir, "public/product"), { recursive: true });
  await mkdir(path.join(dir, DIR), { recursive: true });
  await mkdir(path.join(dir, "docs"), { recursive: true });
  await writeFile(path.join(dir, "src/app/page.tsx"), PAGE_TEXT);
  await writeFile(path.join(dir, "src/app/globals.css"), CSS_TEXT);
  await writeFile(path.join(dir, "src/components/concept-illustration.tsx"), COMPONENT_TEXT);
  await writeFile(path.join(dir, DIR, "change-reach.avif"), avif);
  await writeFile(path.join(dir, DIR, "change-reach.webp"), webp);
  await writeFile(path.join(dir, DIR, "manifest.json"), manifestText({ avif, webp }));
  await writeFile(
    path.join(dir, "public/evidence/invoice-capture-provenance.json"),
    JSON.stringify({ schemaVersion: 2, kind: "fixture-capture" }, null, 2) + "\n",
  );
  await writeFile(path.join(dir, "docs/generated-artwork-provenance.md"), provenanceText({ avif, webp }));
}

async function verify(mutate, illustrations = ILLUSTRATIONS) {
  const dir = await mkdtemp(path.join(tmpdir(), "illustration-assets-"));
  try {
    await writeFixture(dir);
    if (mutate) await mutate(dir);
    const errors = await verifyIllustrations(dir, illustrations);
    for (const message of errors) {
      assert.ok(
        message.startsWith("illustrations:"),
        `every message must start with "illustrations:": ${message}`,
      );
    }
    return errors;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function assertMentions(errors, pattern, label) {
  assert.ok(
    errors.some((message) => pattern.test(message)),
    `${label}: expected a message matching ${pattern}, got ${JSON.stringify(errors, null, 2)}`,
  );
}

function assertHasMessage(errors, expected, label) {
  assert.ok(
    errors.includes(expected),
    `${label}: expected the message ${JSON.stringify(expected)}, got ${JSON.stringify(errors, null, 2)}`,
  );
}

async function replaceIllustration(dir, format, bytes) {
  await writeFile(path.join(dir, DIR, `change-reach.${format}`), bytes);
  const manifestPath = path.join(dir, DIR, "manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const entry = manifest.assets[0].files.find((file) => file.format === format);
  entry.sha256 = sha256(bytes);
  entry.size = bytes.length;
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
}

async function editText(dir, relativePath, transform) {
  const file = path.join(dir, relativePath);
  const text = await readFile(file, "utf8");
  await writeFile(file, transform(text));
}

async function editManifest(dir, mutate) {
  const manifestPath = path.join(dir, DIR, "manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  mutate(manifest);
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
}

test("the synthetic baseline is consistent", async () => {
  assert.deepEqual(await verify(), []);
});

test("an absent directory with nothing referencing it passes", async () => {
  const errors = await verify(async (dir) => {
    await rm(path.join(dir, DIR), { recursive: true, force: true });
    await rm(path.join(dir, "src/components/concept-illustration.tsx"));
    await writeFile(
      path.join(dir, "src/app/page.tsx"),
      "export default function Page() {\n  return <main />;\n}\n",
    );
  });
  assert.deepEqual(errors, []);
});

test("an absent directory with the component present is a half-added state", async () => {
  const errors = await verify(async (dir) => {
    await rm(path.join(dir, DIR), { recursive: true, force: true });
  });
  assertMentions(errors, /half-added/, "half-added");
});

test("an extra file in the directory is unexpected", async () => {
  const errors = await verify(async (dir) => {
    await writeFile(path.join(dir, DIR, "notes.txt"), "scratch\n");
  });
  assertMentions(errors, /unexpected entry/, "extra file");
});

test("a missing shipped file is reported", async () => {
  const errors = await verify(async (dir) => {
    await rm(path.join(dir, DIR, "change-reach.webp"));
  });
  assertMentions(errors, /missing/, "missing file");
});

test("a flipped byte in the shipped AVIF breaks the manifest digest", async () => {
  const errors = await verify(async (dir) => {
    const file = path.join(dir, DIR, "change-reach.avif");
    const bytes = Buffer.from(await readFile(file));
    bytes[Math.floor(bytes.length / 2)] ^= 0xff;
    // The flipped-byte case leaves the manifest stale on purpose.
    await writeFile(file, bytes);
  });
  assertMentions(errors, /digest/, "flipped byte");
});

test("wrong dimensions are reported against the pinned size", async () => {
  const errors = await verify(async (dir) => {
    const bytes = await flatImage(1400, 600).avif({ quality: 55, effort: 0 }).toBuffer();
    await replaceIllustration(dir, "avif", bytes);
  });
  assertMentions(errors, /expected 1400x700/, "wrong dimensions");
});

test("a file over a lowered byte budget is reported", async () => {
  const errors = await verify(undefined, [
    { ...ILLUSTRATION, maxBytes: { avif: 1, webp: ILLUSTRATION.maxBytes.webp } },
  ]);
  assertMentions(errors, /over the/, "over budget");
});

test("an EXIF block added to the WebP is reported", async () => {
  const errors = await verify(async (dir) => {
    const bytes = await readFile(path.join(dir, DIR, "change-reach.webp"));
    const withExif = await sharp(bytes)
      .withExif({ IFD0: { Copyright: "x" } })
      .webp({ quality: 72, effort: 0 })
      .toBuffer();
    await replaceIllustration(dir, "webp", withExif);
  });
  assertMentions(errors, /carries metadata/, "exif");
});

test("a content-credentials marker appended to the AVIF is reported", async () => {
  const errors = await verify(async (dir) => {
    const bytes = await readFile(path.join(dir, DIR, "change-reach.avif"));
    await replaceIllustration(dir, "avif", Buffer.concat([bytes, Buffer.from("jumb")]));
  });
  assertMentions(errors, /carries metadata/, "marker");
});

test("a capture registry that mentions illustrations is reported", async () => {
  const errors = await verify(async (dir) => {
    await writeFile(
      path.join(dir, "public/evidence/invoice-capture-provenance.json"),
      JSON.stringify({ schemaVersion: 2, illustrations: [] }, null, 2) + "\n",
    );
  });
  assertMentions(errors, /never registered as evidence/, "capture registry");
});

for (const registry of [
  "public/evidence/invoice-og.json",
  "public/evidence/capture-lines.json",
  "src/components/captured-evidence.ts",
  "src/components/artifact-preview.tsx",
  "src/components/hero-proof.tsx",
  "src/components/evidence-panel.tsx",
]) {
  test(`the capture registry ${registry} may not mention illustrations`, async () => {
    const errors = await verify(async (dir) => {
      const file = path.join(dir, registry);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(
        file,
        registry.endsWith(".json") ? '{\n  "note": "illustrations"\n}\n' : "// illustrations\n",
      );
    });
    assertMentions(errors, /never registered as evidence/, "registry mention");
  });
}

for (const registry of [
  "public/evidence/invoice-capture-provenance.json",
  "public/evidence/invoice-og.json",
  "public/evidence/capture-lines.json",
  "src/components/captured-evidence.ts",
  "src/components/artifact-preview.tsx",
  "src/components/hero-proof.tsx",
  "src/components/evidence-panel.tsx",
]) {
  test(`a capture registry that is a directory instead of a file is reported as unreadable (EISDIR): ${registry}`, async () => {
    const errors = await verify(async (dir) => {
      const file = path.join(dir, registry);
      await rm(file, { force: true });
      await mkdir(file, { recursive: true });
    });
    assertHasMessage(errors, `illustrations: cannot read ${registry}`, "unreadable registry");
  });
}

test("an absent optional capture registry is still allowed", async () => {
  const errors = await verify(async (dir) => {
    await rm(path.join(dir, "public/evidence/invoice-capture-provenance.json"));
  });
  assert.deepEqual(errors, []);
});

test("an illustration copied into public/product is reported", async () => {
  const errors = await verify(async (dir) => {
    await cp(
      path.join(dir, DIR, "change-reach.avif"),
      path.join(dir, "public/product/copied.avif"),
    );
  });
  assertMentions(errors, /byte-identical/, "copied illustration");
});

test("another source file referencing /illustrations/ is reported", async () => {
  const errors = await verify(async (dir) => {
    await writeFile(
      path.join(dir, "src/components/captured-evidence.ts"),
      'export const illustration = "/illustrations/change-reach.avif";\n',
    );
  });
  assertMentions(errors, /is not the concept component/, "source reference");
});

for (const script of ["scripts/generate-og-images.mjs", "scripts/lib/invoice-proof-cards.mjs"]) {
  test(`the share-card script ${script} may not mention illustrations`, async () => {
    const errors = await verify(async (dir) => {
      await mkdir(path.dirname(path.join(dir, script)), { recursive: true });
      await writeFile(path.join(dir, script), "// illustrations\n");
    });
    assertMentions(errors, /share-card script/, "share card");
  });

  test(`a share-card script that is a directory instead of a file is reported as unreadable (EISDIR): ${script}`, async () => {
    const errors = await verify(async (dir) => {
      await mkdir(path.join(dir, script), { recursive: true });
    });
    assertHasMessage(errors, `illustrations: cannot read ${script}`, "unreadable share card");
  });
}

test("a component using evidence-frame is reported", async () => {
  const errors = await verify(async (dir) => {
    const file = path.join(dir, "src/components/concept-illustration.tsx");
    const source = await readFile(file, "utf8");
    await writeFile(file, source.replace('<figure className="concept-figure">', '<figure className="concept-figure" data-note="evidence-frame">'));
  });
  assertMentions(errors, /evidence-frame/, "evidence frame");
});

test("a changed alt text is reported", async () => {
  const errors = await verify(async (dir) => {
    const file = path.join(dir, "src/components/concept-illustration.tsx");
    const source = await readFile(file, "utf8");
    await writeFile(file, source.replace(ILLUSTRATION.alt, "A different description."));
  });
  assertMentions(errors, /alt/, "alt");
});

test("a component placed after the problem section is reported", async () => {
  const errors = await verify(async (dir) => {
    await writeFile(
      path.join(dir, "src/app/page.tsx"),
      PAGE_TEXT.replace("        <ConceptIllustration />\n      </section>", "      </section>\n      <ConceptIllustration />"),
    );
  });
  assertMentions(errors, /#problem|placed/, "placement outside the section");
});

test("two placements of the component are reported", async () => {
  const errors = await verify(async (dir) => {
    await writeFile(
      path.join(dir, "src/app/page.tsx"),
      PAGE_TEXT.replace("        <ConceptIllustration />", "        <ConceptIllustration />\n        <ConceptIllustration />"),
    );
  });
  assertMentions(errors, /placed/, "two placements");
});

test("a missing provenance document is reported", async () => {
  const errors = await verify(async (dir) => {
    await rm(path.join(dir, "docs/generated-artwork-provenance.md"));
  });
  assertMentions(errors, /provenance/, "missing provenance");
});

test("a provenance document naming a user profile path is reported", async () => {
  const errors = await verify(async (dir) => {
    const file = path.join(dir, "docs/generated-artwork-provenance.md");
    const text = await readFile(file, "utf8");
    await writeFile(file, `${text}\nRetained at C:\\Users\\someone\\scratch\\candidate-1.png\n`);
  });
  assertMentions(errors, /provenance/, "profile path");
});

test("a manifest that does not say evidence: false is reported", async () => {
  const errors = await verify(async (dir) => {
    const manifestPath = path.join(dir, DIR, "manifest.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    manifest.evidence = true;
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  });
  assertMentions(errors, /evidence/, "manifest evidence");
});

// --- State (step 1) -------------------------------------------------------

test("an absent directory referenced only by the page is a half-added state", async () => {
  const errors = await verify(async (dir) => {
    await rm(path.join(dir, DIR), { recursive: true, force: true });
    await rm(path.join(dir, "src/components/concept-illustration.tsx"));
  });
  assertMentions(errors, /half-added/, "half-added by the page");
});

test("a directory present with the component deleted while the page uses it is a half-added state", async () => {
  const errors = await verify(async (dir) => {
    await rm(path.join(dir, "src/components/concept-illustration.tsx"));
  });
  assertMentions(errors, /half-added/, "half-added without the component");
});

test("an unreadable home page is reported", async () => {
  const errors = await verify(async (dir) => {
    await rm(path.join(dir, "src/app/page.tsx"));
  });
  assertMentions(errors, /cannot read src\/app\/page\.tsx/, "unreadable page");
});

test("an unreadable source tree is reported", async () => {
  const errors = await verify(async (dir) => {
    await rm(path.join(dir, "src"), { recursive: true, force: true });
  });
  assertMentions(errors, /^illustrations: cannot read src$/, "unreadable src");
});

test("a discovered source file path that is a directory instead of a file is reported as unreadable (EISDIR)", async () => {
  const errors = await verify(async (dir) => {
    await mkdir(path.join(dir, "src/components/notes.css"), { recursive: true });
  });
  assertHasMessage(errors, "illustrations: cannot read src/components/notes.css", "unreadable source file");
});

// --- Manifest (step 5) ----------------------------------------------------

test("a missing manifest is reported", async () => {
  const errors = await verify(async (dir) => {
    await rm(path.join(dir, DIR, "manifest.json"));
  });
  assertMentions(errors, /missing public\/illustrations\/manifest\.json/, "missing manifest");
});

test("a manifest that is not valid JSON is reported", async () => {
  const errors = await verify(async (dir) => {
    await writeFile(path.join(dir, DIR, "manifest.json"), "{\n");
  });
  assertMentions(errors, /is not valid JSON/, "invalid JSON");
});

test("a manifest schemaVersion other than 1 is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.schemaVersion = 2;
    });
  });
  assertMentions(errors, /schemaVersion must be 1/, "schemaVersion");
});

test("a manifest kind other than generated-illustration is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.kind = "capture";
    });
  });
  assertMentions(errors, /kind must be "generated-illustration"/, "manifest kind");
});

test("a manifest derivedOn that is not a date is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.derivedOn = "17 December 2026";
    });
  });
  assertMentions(errors, /derivedOn must be a YYYY-MM-DD date/, "derivedOn");
});

test("a manifest naming another asset is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.assets[0].name = "other";
    });
  });
  assertMentions(errors, /do not match the configured illustrations/, "asset names");
  assertMentions(errors, /has no entry for change-reach/, "missing entry");
});

test("a manifest entry with an invalid source digest is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.assets[0].source.sha256 = "not-a-digest";
    });
  });
  assertMentions(errors, /source\.sha256 must be 64 hex digits/, "source digest");
});

test("a manifest crop outside the source is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.assets[0].source.crop.left = 200;
    });
  });
  assertMentions(errors, /crop lies outside the source/, "crop outside");
});

test("a manifest crop that is not twice as wide as it is tall is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.assets[0].source.crop.height = 600;
    });
  });
  assertMentions(errors, /crop must be twice as wide as it is tall/, "crop ratio");
});

test("a manifest crop with a non-integer field is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.assets[0].source.crop.left = 68.5;
    });
  });
  assertMentions(errors, /crop must have integer left, top, width and height/, "crop integers");
});

test("a manifest crop with zero width and height is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.assets[0].source.crop = { left: 0, top: 0, width: 0, height: 0 };
    });
  });
  assertMentions(errors, /crop must have a positive width and height/, "zero crop");
});

test("a manifest crop with negative width and height is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.assets[0].source.crop = { left: 0, top: 0, width: -2800, height: -1400 };
    });
  });
  assertMentions(errors, /crop must have a positive width and height/, "negative crop");
});

test("the generator refuses a crop that is not positive", async () => {
  const master = await flatImage(1536, 1024).png().toBuffer();
  await assert.rejects(
    () => deriveIllustration({ masterBytes: master, crop: { left: 0, top: 0, width: 0, height: 0 } }),
    /crop must have a positive width and height/,
  );
});

test("a manifest source with non-integer dimensions is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.assets[0].source.width = "2800";
    });
  });
  assertMentions(errors, /source dimensions must be integers/, "source dimensions");
});

test("a manifest entry with only one file is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.assets[0].files = manifest.assets[0].files.filter((file) => file.format === "webp");
    });
  });
  assertMentions(errors, /must record exactly two files/, "file count");
  assertMentions(errors, /has no avif file entry/, "missing format");
});

test("a manifest file path for another asset is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.assets[0].files[0].path = "illustrations/other.avif";
    });
  });
  assertMentions(errors, /path must be illustrations\/change-reach\.avif/, "file path");
});

test("a manifest file digest that is not a sha256 is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.assets[0].files[0].sha256 = "abc";
    });
  });
  assertMentions(errors, /avif sha256 must be 64 hex digits/, "file digest");
});

test("a manifest file size that is not an integer is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.assets[0].files[0].size = "7118";
    });
  });
  assertMentions(errors, /avif size must be an integer/, "file size");
});

test("a manifest encoder that differs from the pinned settings is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.assets[0].files.forEach((file) => {
        if (file.format === "avif") file.encoder.quality = 80;
      });
    });
  });
  assertMentions(errors, /avif encoder does not match the pinned settings/, "encoder mismatch");
});

test("a manifest encoder with an extra key is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.assets[0].files[0].encoder.extra = 1;
    });
  });
  assertMentions(errors, /avif encoder does not match the pinned settings/, "encoder extra key");
});

test("a manifest encoder with reordered keys still passes", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.assets[0].files[0].encoder = { effort: 6, quality: 55 };
    });
  });
  assert.deepEqual(errors, []);
});

test("a manifest width or height that differs from the pinned size is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.assets[0].width = 1200;
      manifest.assets[0].height = 800;
    });
  });
  assertMentions(errors, /width must be 1400/, "manifest width");
  assertMentions(errors, /height must be 700/, "manifest height");
});

test("a manifest generator that differs from the pinned one is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.assets[0].generator.tool = "other-cli";
    });
  });
  assertMentions(errors, /generator/, "generator mismatch");
});

test("a manifest without a generator object is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      delete manifest.assets[0].generator;
    });
  });
  assertMentions(errors, /generator/, "missing generator");
});

// --- Shipped files (step 6) ----------------------------------------------

test("a shipped file that is not the declared format is reported", async () => {
  const errors = await verify(async (dir) => {
    await replaceIllustration(dir, "avif", Buffer.from("this is not an avif file"));
  });
  assertMentions(errors, /is not a valid avif file/, "format signature");
  assertMentions(errors, /could not be decoded/, "decode");
});

test("a shipped file whose size differs from the manifest is reported", async () => {
  const errors = await verify(async (dir) => {
    await editManifest(dir, (manifest) => {
      manifest.assets[0].files[0].size += 1;
    });
  });
  assertMentions(errors, /size does not match the manifest/, "manifest size");
});

test("an unreadable shipped file is reported instead of throwing", async () => {
  const errors = await verify(async (dir) => {
    const file = path.join(dir, DIR, "change-reach.avif");
    await rm(file);
    await mkdir(file, { recursive: true });
  });
  assertMentions(errors, /could not be read/, "unreadable file");
});

test("a public/illustrations path that is not a directory is reported instead of throwing", async () => {
  const errors = await verify(async (dir) => {
    const file = path.join(dir, DIR);
    await rm(file, { recursive: true, force: true });
    await writeFile(file, "not a directory\n");
  });
  assertMentions(errors, /illustration directory check could not finish/, "contained step failure");
});

// --- Capture directories (step 7) ----------------------------------------

test("a nested copy of an illustration under public/evidence is reported", async () => {
  const errors = await verify(async (dir) => {
    await mkdir(path.join(dir, "public/evidence/sub"), { recursive: true });
    await cp(
      path.join(dir, DIR, "change-reach.avif"),
      path.join(dir, "public/evidence/sub/copied.avif"),
    );
  });
  assertMentions(errors, /public\/evidence\/sub\/copied\.avif is byte-identical/, "nested copy");
});

test("a capture file path that is a directory instead of a file is reported as unreadable (EISDIR)", async () => {
  const errors = await verify(async (dir) => {
    await mkdir(path.join(dir, "public/evidence/copied.avif"), { recursive: true });
  });
  assert.deepEqual(errors, ["illustrations: cannot read public/evidence/copied.avif"]);
});

test("a capture directory that is a file instead of a directory is reported as unreadable (ENOTDIR)", async () => {
  const errors = await verify(async (dir) => {
    await rm(path.join(dir, "public/product"), { recursive: true, force: true });
    await writeFile(path.join(dir, "public/product"), "not a directory\n");
  });
  assert.deepEqual(errors, ["illustrations: cannot read public/product"]);
});

// --- Provenance document (step 8) ----------------------------------------

for (const heading of [
  "## Generator",
  "## Prompts",
  "## Selection and edits",
  "## Files",
  "## License and usage",
  "## Review record",
]) {
  test(`a provenance document missing the heading ${heading} is reported`, async () => {
    const errors = await verify(async (dir) => {
      await editText(dir, "docs/generated-artwork-provenance.md", (text) =>
        text.split(heading).join("## Other"),
      );
    });
    assertMentions(errors, /provenance/, `missing heading ${heading}`);
  });
}

test("a provenance document that does not quote the alt text is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "docs/generated-artwork-provenance.md", (text) =>
      text.replace(ILLUSTRATION.alt, "A different description."),
    );
  });
  assertMentions(errors, /does not quote the pinned alt text/, "provenance alt");
});

test("a provenance document that omits the source digest is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "docs/generated-artwork-provenance.md", (text) =>
      text.replace(SOURCE_DIGEST, "0".repeat(64)),
    );
  });
  assertMentions(errors, /does not record the source sha256/, "provenance source digest");
});

test("a provenance document that omits a shipped digest is reported", async () => {
  const { avif } = await syntheticImages();
  const errors = await verify(async (dir) => {
    await editText(dir, "docs/generated-artwork-provenance.md", (text) =>
      text.replace(sha256(avif), "1".repeat(64)),
    );
  });
  assertMentions(errors, /does not record the sha256 of change-reach\.avif/, "provenance file digest");
});

test("a provenance document that omits the generator method sentence is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "docs/generated-artwork-provenance.md", (text) =>
      text.replace(ILLUSTRATION.generator.method, "rendered somehow"),
    );
  });
  assertMentions(errors, /does not record the generator method sentence/, "provenance method");
});

for (const pathForm of ["C:/Users/someone/", "\\Users\\someone\\", "/Users/someone/", "/home/someone/"]) {
  test(`a provenance document naming the user path form ${pathForm} is reported`, async () => {
    const errors = await verify(async (dir) => {
      await editText(dir, "docs/generated-artwork-provenance.md", (text) =>
        `${text}\nRetained at ${pathForm}scratch/candidate-1.png\n`,
      );
    });
    assertMentions(errors, /names a user profile path/, "profile path form");
  });
}

// --- Component (step 9) --------------------------------------------------

test("a component without a picture block is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "src/components/concept-illustration.tsx", (text) =>
      text.replace(/      <picture>[\s\S]*?<\/picture>\n/, ""),
    );
  });
  assertMentions(errors, /exactly one <picture> block/, "no picture");
  assertMentions(errors, /exactly one <img> element/, "no image");
});

test("a component with two picture blocks is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "src/components/concept-illustration.tsx", (text) => {
      const picture = text.match(/      <picture>[\s\S]*?<\/picture>\n/)[0];
      return text.replace(picture, picture + picture);
    });
  });
  assertMentions(errors, /exactly one <picture> block/, "two pictures");
});

test("a component offering WebP before AVIF is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "src/components/concept-illustration.tsx", (text) =>
      text.replace(
        '        <source srcSet="/illustrations/change-reach.avif" type="image/avif" />\n        <source srcSet="/illustrations/change-reach.webp" type="image/webp" />',
        '        <source srcSet="/illustrations/change-reach.webp" type="image/webp" />\n        <source srcSet="/illustrations/change-reach.avif" type="image/avif" />',
      ),
    );
  });
  assertMentions(errors, /must offer AVIF then WebP/, "source order");
});

test("a component whose img comes before the source elements is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "src/components/concept-illustration.tsx", (text) => {
      const sourceLines =
        '        <source srcSet="/illustrations/change-reach.avif" type="image/avif" />\n' +
        '        <source srcSet="/illustrations/change-reach.webp" type="image/webp" />\n';
      return text
        .replace(sourceLines, "")
        .replace("        />\n      </picture>", `        />\n${sourceLines}      </picture>`);
    });
  });
  assert.deepEqual(errors, [
    "illustrations: the concept component picture must put both <source> elements before <img>",
  ]);
});

test("a component whose img class changed is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "src/components/concept-illustration.tsx", (text) =>
      text.replace('className="concept-figure-media"', 'className="figure-media"'),
    );
  });
  assertMentions(errors, /img source, alt, class, loading, decoding, dimensions/, "img class");
});

test("a component whose loading is not lazy is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "src/components/concept-illustration.tsx", (text) =>
      text.replace('loading="lazy"', 'loading="eager"'),
    );
  });
  assertMentions(errors, /img source, alt, class, loading, decoding, dimensions/, "loading");
});

test("a component without decoding is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "src/components/concept-illustration.tsx", (text) =>
      text.replace('          decoding="async"\n', ""),
    );
  });
  assertMentions(errors, /img source, alt, class, loading, decoding, dimensions/, "decoding");
});

test("a component whose img width changed is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "src/components/concept-illustration.tsx", (text) =>
      text.replace("width={1400}", "width={1200}"),
    );
  });
  assertMentions(errors, /img source, alt, class, loading, decoding, dimensions/, "img width");
});

test("a component whose img height changed is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "src/components/concept-illustration.tsx", (text) =>
      text.replace("height={700}", "height={600}"),
    );
  });
  assertMentions(errors, /img source, alt, class, loading, decoding, dimensions/, "img height");
});

test("a component with an inline style is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "src/components/concept-illustration.tsx", (text) =>
      text.replace('          loading="lazy"', '          loading="lazy"\n          style={{ border: 0 }}'),
    );
  });
  assertMentions(errors, /inline style/, "inline style");
});

test("a component that does not reference the illustration files is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "src/components/concept-illustration.tsx", (text) =>
      text.replace('srcSet="/illustrations/change-reach.avif"', 'srcSet="/illustrations/other.avif"'),
    );
  });
  assertMentions(errors, /must reference the change-reach files/, "asset files");
});

test("a component without the concept figure class is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "src/components/concept-illustration.tsx", (text) =>
      text.replace('<figure className="concept-figure">', '<figure className="concept-figurex">'),
    );
  });
  assertMentions(errors, /sit in <figure className="concept-figure">/, "figure class");
});

test("a component whose picture sits outside the figure is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "src/components/concept-illustration.tsx", (text) => {
      const picture = text.match(/      <picture>[\s\S]*?<\/picture>\n/)[0];
      return text.replace(picture, "").replace("    </figure>", `    </figure>\n${picture}`);
    });
  });
  assertMentions(errors, /sit inside <figure className="concept-figure">/, "picture outside figure");
});

test("a component without the caption class is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "src/components/concept-illustration.tsx", (text) =>
      text.replace('className="concept-figure-caption"', 'className="caption"'),
    );
  });
  assertMentions(errors, /one <figcaption className="concept-figure-caption">/, "caption class");
});

test("a component whose caption label changed is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "src/components/concept-illustration.tsx", (text) =>
      text.replace(ILLUSTRATION.captionLabel, "A different label."),
    );
  });
  assertMentions(errors, /caption must carry the pinned label and text/, "caption label");
});

test("a component without the print rule is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "src/app/globals.css", (text) =>
      text.replace(/@media print \{[\s\S]*?\n\}\n/, ""),
    );
  });
  assertMentions(errors, /must hide \.concept-figure in print/, "print rule");
});

test("a component without the media rule is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "src/app/globals.css", (text) =>
      text.replace(".concept-figure-media {\n  display: block;\n  width: 100%;\n  height: auto;\n}\n\n", ""),
    );
  });
  assertMentions(errors, /has no \.concept-figure-media rule/, "media rule");
});

test("a component without globals.css is reported", async () => {
  const errors = await verify(async (dir) => {
    await rm(path.join(dir, "src/app/globals.css"));
  });
  assertMentions(errors, /globals\.css is missing/, "missing css");
});

// --- Page (step 10) ------------------------------------------------------

test("a page that does not import the component is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "src/app/page.tsx", (text) =>
      text.replace('import { ConceptIllustration } from "@/components/concept-illustration";\n\n', ""),
    );
  });
  assertMentions(errors, /does not import ConceptIllustration/, "page import");
});

test("a page that does not place the component is reported", async () => {
  const errors = await verify(async (dir) => {
    await editText(dir, "src/app/page.tsx", (text) =>
      text.replace("        <ConceptIllustration />\n", ""),
    );
  });
  assertMentions(errors, /is not placed/, "page placement");
});

test("a page whose component is missing is reported", async () => {
  const errors = await verify(async (dir) => {
    await rm(path.join(dir, "src/app/page.tsx"));
  });
  assertMentions(errors, /page\.tsx is missing/, "missing page");
});

test("another source file using ConceptIllustration is reported", async () => {
  const errors = await verify(async (dir) => {
    await writeFile(
      path.join(dir, "src/components/other.tsx"),
      "export const other = ConceptIllustration;\n",
    );
  });
  assertMentions(errors, /outside the home page/, "other file");
});

// --- Drawing script (the master's complete record) -----------------------

test("the committed SVG master is exactly the drawing script's output", async () => {
  const committed = await readFile(DRAWING_MASTER);
  assert.deepEqual(committed, Buffer.from(drawChangeReach(), "utf8"));
});

test("the SVG master contains no image, reference, script, text or external URL", async () => {
  const text = await readFile(DRAWING_MASTER, "utf8");
  for (const forbidden of ["<image", "href=", "<script", "<text", "url("]) {
    assert.ok(!text.includes(forbidden), `the SVG master must not contain ${forbidden}`);
  }
});

test("the drawing script returns identical text on every call", () => {
  assert.equal(drawChangeReach(), drawChangeReach());
});

test("the drawing script's output renders to exactly 2800 x 1400", async () => {
  const png = await renderSvgMaster(Buffer.from(drawChangeReach(), "utf8"));
  const meta = await sharp(png, { failOn: "error" }).metadata();
  assert.equal(meta.width, 2800);
  assert.equal(meta.height, 1400);
});

test("the manifest records the committed SVG as the master source", async () => {
  const svg = await readFile(DRAWING_MASTER);
  const manifest = JSON.parse(await readFile(path.join(root, DIR, "manifest.json"), "utf8"));
  const source = manifest.assets[0].source;
  assert.equal(source.sha256, sha256(svg));
  assert.equal(source.size, svg.length);
  assert.deepEqual(source.crop, { left: 0, top: 0, width: 2800, height: 1400 });
});

test("the repository passes at every commit of this track", async () => {
  assert.deepEqual(await verifyIllustrations(root), []);
});
