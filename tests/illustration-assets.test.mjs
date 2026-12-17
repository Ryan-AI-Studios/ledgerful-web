import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { ILLUSTRATIONS, verifyIllustrations } from "../scripts/lib/illustration-assets.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const ILLUSTRATION = ILLUSTRATIONS[0];
const DIR = "public/illustrations";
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
        width: 1400,
        height: 700,
        source: {
          sha256: SOURCE_DIGEST,
          size: 123456,
          width: 1536,
          height: 1024,
          crop: { left: 68, top: 162, width: 1400, height: 700 },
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

Synthetic fixture.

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

async function replaceIllustration(dir, format, bytes) {
  await writeFile(path.join(dir, DIR, `change-reach.${format}`), bytes);
  const manifestPath = path.join(dir, DIR, "manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const entry = manifest.assets[0].files.find((file) => file.format === format);
  entry.sha256 = sha256(bytes);
  entry.size = bytes.length;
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

test("a share-card script mentioning illustrations is reported", async () => {
  const errors = await verify(async (dir) => {
    await mkdir(path.join(dir, "scripts"), { recursive: true });
    await writeFile(path.join(dir, "scripts/generate-og-images.mjs"), "// illustrations\n");
  });
  assertMentions(errors, /share-card script/, "share card");
});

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

test("the repository passes at every commit of this track", async () => {
  assert.deepEqual(await verifyIllustrations(root), []);
});
