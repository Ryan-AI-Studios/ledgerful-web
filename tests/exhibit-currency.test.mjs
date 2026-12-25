import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  INVENTORY_PATH,
  SEARCH_GUIDE_CAPTURE_VERSION,
  stringProperties,
  SEARCH_GUIDE_FIXTURE_DIGESTS,
  loadInventory,
  loadLaunchFacts,
  validateExhibitInventory,
  validateReleaseCurrency,
  verifyExhibitCurrency,
  verifyInvoiceDisplayedVersions,
  verifySearchDisplayedVersions,
  verifySearchFixtureDigests,
  verifySocialCardFreshness,
} from "../scripts/lib/exhibit-currency.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Every version comes from the recorded capture, so these tests keep passing
// after a recapture and after a release that has a compatibility review.
const CAPTURED = JSON.parse(
  await readFile(path.join(root, "public/evidence/invoice-capture.json"), "utf8"),
).release.tag;
const later = (tag) => tag.replace(/\d+$/, (patch) => String(Number(patch) + 1));
const NEXT = later(CAPTURED);
const AFTER_NEXT = later(NEXT);

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function readSocialCardState(directory) {
  const receipt = JSON.parse(
    await readFile(path.join(directory, "public/evidence/invoice-capture.json"), "utf8"),
  );
  const ogProvenance = JSON.parse(
    await readFile(path.join(directory, "public/evidence/invoice-og.json"), "utf8"),
  );
  // From the page sources, never from the provenance record being checked.
  const { readInvoiceCardContent } = await import("../scripts/lib/invoice-proof-cards.mjs");
  const expectedCards = (await readInvoiceCardContent(directory, receipt)).cards;
  return { receipt, ogProvenance, expectedCards };
}

async function copyFiles(relativePaths, destination) {
  for (const relativePath of relativePaths) {
    const target = path.join(destination, relativePath);
    await mkdir(path.dirname(target), { recursive: true });
    await cp(path.join(root, relativePath), target, { recursive: true });
  }
}

async function withInvoiceDisplayFixture(run) {
  const dir = await mkdtemp(path.join(tmpdir(), "ledgerful-display-currency-"));
  try {
    await copyFiles([
      "src/lib/content/navigation.ts",
      "src/lib/content/change-review.ts",
      "src/app/page.tsx",
      "src/app/trust/page.tsx",
      "src/app/editions/page.tsx",
      "src/app/install/page.tsx",
      "src/app/architecture/page.tsx",
      "public/evidence/invoice-capture.json",
      "public/evidence/verify-executed.json",
    ], dir);
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("inventory covers the eight exhibit groups with bound paths and references", async () => {
  const inventory = await loadInventory(root);
  assert.equal(inventory.schemaVersion, 1);
  assert.deepEqual(
    inventory.groups.map((group) => group.id).sort(),
    [
      "coding-agents",
      "distribution-facts",
      "generated-illustration",
      "invoice",
      "public-ledger-sample",
      "search-guide",
      "soc2-zip",
      "social-cards",
    ],
  );
  assert.ok(
    !path.resolve(root, INVENTORY_PATH).startsWith(`${path.join(root, "public")}${path.sep}`),
    "the inventory must stay outside public assets",
  );
  const errors = await validateExhibitInventory(root, inventory, {
    launchModule: await loadLaunchFacts(root),
    requireTestFixtures: true,
  });
  assert.deepEqual(errors, []);
});

test("current checked-in exhibits pass displayed-version, digest and release currency checks", async () => {
  const { receipt, ogProvenance, expectedCards } = await readSocialCardState(root);
  const errors = await verifyExhibitCurrency(root, {
    launchModule: await loadLaunchFacts(root),
    receipt,
    ogProvenance,
    expectedCards,
  });
  assert.deepEqual(errors, []);
});

test("inventory validation rejects missing groups and unresolved evidence keys", async () => {
  const inventory = await loadInventory(root);
  const launchModule = await loadLaunchFacts(root);

  const missingGroup = structuredClone(inventory);
  missingGroup.groups = missingGroup.groups.filter((group) => group.id !== "soc2-zip");
  const missingErrors = await validateExhibitInventory(root, missingGroup, {
    launchModule,
    requireTestFixtures: true,
  });
  assert.ok(missingErrors.includes("inventory: missing exhibit group soc2-zip."));

  const badReference = structuredClone(inventory);
  badReference.groups
    .find((group) => group.id === "invoice")
    .evidence.push({ path: "public/evidence/invoice-capture.json", key: "release.missing" });
  const referenceErrors = await validateExhibitInventory(root, badReference, {
    launchModule,
    requireTestFixtures: true,
  });
  assert.ok(
    referenceErrors.includes(
      "inventory: evidence reference key not found: public/evidence/invoice-capture.json#release.missing",
    ),
  );
});

test("changing a social-card caption to the next release without changing its capture fails", async () => {
  await withInvoiceDisplayFixture(async (dir) => {
    assert.deepEqual(
      await verifyInvoiceDisplayedVersions(dir, { capturedTag: CAPTURED }),
      [],
    );
    const pagePath = path.join(dir, "src/app/install/page.tsx");
    const page = await readFile(pagePath, "utf8");
    assert.ok(page.includes(`Ledgerful ${CAPTURED}`));
    await writeFile(pagePath, page.replace(`Ledgerful ${CAPTURED}`, `Ledgerful ${NEXT}`));
    assert.deepEqual(
      await verifyInvoiceDisplayedVersions(dir, { capturedTag: CAPTURED }),
      [`invoice: displayed ${NEXT} differs from captured ${CAPTURED}.`],
    );
  });
});

test("changing a change-walkthrough caption to the next release without changing its capture fails", async () => {
  await withInvoiceDisplayFixture(async (dir) => {
    const dataPath = path.join(dir, "src/lib/content/change-review.ts");
    const source = await readFile(dataPath, "utf8");
    const original = "caption: `Output from ${captureVersion} on the sample invoice-service repo.`";
    assert.ok(source.includes(original));
    await writeFile(
      dataPath,
      source.replace(
        original,
        `caption: "Output from ${NEXT} on the sample invoice-service repo."`,
      ),
    );
    assert.deepEqual(
      await verifyInvoiceDisplayedVersions(dir, { capturedTag: CAPTURED }),
      [`invoice: displayed ${NEXT} differs from captured ${CAPTURED}.`],
    );
  });
});

test("advancing launch facts alone requires recapture or a compatibility review", async () => {
  const inventory = await loadInventory(root);
  inventory.groups.find((group) => group.id === "invoice").compatibilityReview = null;
  const receiptBytes = await readFile(path.join(root, "public/evidence/invoice-capture.json"));
  const launchTruth = structuredClone((await loadLaunchFacts(root)).launchTruth);
  launchTruth.facts.release.tag = NEXT;

  const errors = validateReleaseCurrency({
    inventory,
    launchTruth,
    capturedTag: CAPTURED,
    originalEvidenceDigest: sha256(receiptBytes),
  });
  assert.deepEqual(errors, [
    `invoice: release ${NEXT} requires recapture or a compatibility review.`,
  ]);
});

test("a valid compatibility decision passes for the exact new release with original capture labels retained", async () => {
  const inventory = await loadInventory(root);
  const receiptBytes = await readFile(path.join(root, "public/evidence/invoice-capture.json"));
  const digest = sha256(receiptBytes);
  const reviewed = structuredClone(inventory);
  const invoice = reviewed.groups.find((group) => group.id === "invoice");
  invoice.compatibilityReview = {
    decision: "compatible",
    release: NEXT,
    originalEvidenceDigest: digest,
    scope: "Invoice capture, dashboard pictures, change walkthrough, dashboard derivatives and social cards",
    reviewer: "Synthetic fixture reviewer (not a real review)",
    rationale: "Synthetic fixture proving the schema accepts a review tied to this exact release and digest.",
  };
  const launchTruth = structuredClone((await loadLaunchFacts(root)).launchTruth);
  launchTruth.facts.release.tag = NEXT;

  assert.deepEqual(
    validateReleaseCurrency({
      inventory: reviewed,
      launchTruth,
      capturedTag: CAPTURED,
      originalEvidenceDigest: digest,
    }),
    [],
  );
  // The original displayed capture label remains, not the newer release tag.
  assert.deepEqual(
    await verifyInvoiceDisplayedVersions(root, { capturedTag: CAPTURED }),
    [],
  );
  assert.deepEqual(
    validateReleaseCurrency({
      inventory: reviewed,
      launchTruth: { facts: { release: { tag: NEXT } } },
      capturedTag: NEXT,
      originalEvidenceDigest: digest,
    }),
    [`invoice: ${NEXT} is the captured release; remove the old compatibility review.`],
  );
  // A later release triggers another review.
  assert.deepEqual(
    validateReleaseCurrency({
      inventory: reviewed,
      launchTruth: { facts: { release: { tag: AFTER_NEXT } } },
      capturedTag: CAPTURED,
      originalEvidenceDigest: digest,
    }),
    [`invoice: release ${AFTER_NEXT} requires recapture or a compatibility review.`],
  );
  // A review tied to the wrong digest or missing fields is not accepted.
  for (const mutate of [
    (review) => { review.originalEvidenceDigest = "0".repeat(64); },
    (review) => { review.reviewer = ""; },
    (review) => { review.decision = "approved"; },
  ]) {
    const invalid = structuredClone(reviewed);
    mutate(invalid.groups.find((group) => group.id === "invoice").compatibilityReview);
    assert.deepEqual(
      validateReleaseCurrency({
        inventory: invalid,
        launchTruth,
        capturedTag: CAPTURED,
        originalEvidenceDigest: digest,
      }),
      [`invoice: release ${NEXT} requires recapture or a compatibility review.`],
    );
  }
});

test("search-guide fixture bytes are bound to retained digests", async () => {
  assert.equal(Object.keys(SEARCH_GUIDE_FIXTURE_DIGESTS).length, 7);
  assert.deepEqual(await verifySearchFixtureDigests(root), []);

  const dir = await mkdtemp(path.join(tmpdir(), "ledgerful-search-digests-"));
  try {
    await copyFiles(["tests/fixtures/search-guide"], dir);
    const fixture = path.join(dir, "tests/fixtures/search-guide/14-regex.txt");
    await writeFile(fixture, `${await readFile(fixture, "utf8")}tampered\n`);
    assert.deepEqual(await verifySearchFixtureDigests(dir), [
      "search-guide: fixture 14-regex.txt digest differs from the retained digest.",
    ]);
    await copyFiles(["tests/fixtures/search-guide"], dir);
    // A version bump across all text files changes the pinned release too.
    const release = path.join(dir, "tests/fixtures/search-guide/captured-release.txt");
    await writeFile(release, `ledgerful ${later(SEARCH_GUIDE_CAPTURE_VERSION)}\n`);
    assert.deepEqual(await verifySearchFixtureDigests(dir), [
      "search-guide: fixture captured-release.txt digest differs from the retained digest.",
      `search-guide: captured-release.txt does not name ${SEARCH_GUIDE_CAPTURE_VERSION}.`,
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("changing a search-guide caption to the next release fails against its independent capture", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "ledgerful-search-caption-"));
  try {
    await copyFiles(["src/lib/content/search.ts"], dir);
    const sourcePath = path.join(dir, "src/lib/content/search.ts");
    const source = await readFile(sourcePath, "utf8");
    const caption = (await stringProperties(source, "caption"))
      .find(({ value }) => value.includes(SEARCH_GUIDE_CAPTURE_VERSION));
    await writeFile(
      sourcePath,
      source.slice(0, caption.start) +
        caption.text.replace(SEARCH_GUIDE_CAPTURE_VERSION, later(SEARCH_GUIDE_CAPTURE_VERSION)) +
        source.slice(caption.end),
    );
    assert.deepEqual(
      await verifySearchDisplayedVersions(dir, { originalVersion: SEARCH_GUIDE_CAPTURE_VERSION }),
      [`search-guide: displayed ${later(SEARCH_GUIDE_CAPTURE_VERSION)} differs from captured ${SEARCH_GUIDE_CAPTURE_VERSION}.`],
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("retaining an old OG PNG after changing its source fails as stale", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "ledgerful-social-cards-"));
  try {
    await copyFiles([
      "src/lib/content/navigation.ts",
      "src/app/page.tsx",
      "src/app/trust/page.tsx",
      "src/app/editions/page.tsx",
      "src/app/install/page.tsx",
      "src/app/architecture/page.tsx",
      "public/evidence/scan-impact.txt",
      "public/evidence/doctor.txt",
      "public/evidence/invoice-capture.json",
      "public/evidence/invoice-og.json",
      "public/og/home.png",
      "public/og/trust.png",
      "public/og/pricing.png",
      "public/og/install.png",
      "public/og/architecture.png",
    ], dir);
    const { receipt, ogProvenance, expectedCards } = await readSocialCardState(dir);
    assert.deepEqual(
      await verifySocialCardFreshness(dir, { receipt, ogProvenance, expectedCards }),
      [],
    );
    const pagePath = path.join(dir, "src/app/page.tsx");
    const page = await readFile(pagePath, "utf8");
    const heading = "What else could this change affect?";
    assert.ok(page.includes(heading));
    await writeFile(pagePath, page.replace(heading, `${heading} Updated`));
    // Read the cards again from the edited page, as the check does.
    const { readInvoiceCardContent } = await import("../scripts/lib/invoice-proof-cards.mjs");
    const updatedCards = (await readInvoiceCardContent(dir, receipt)).cards;
    assert.deepEqual(
      await verifySocialCardFreshness(dir, { receipt, ogProvenance, expectedCards: updatedCards }),
      ["home.png: social card is stale for the approved source and copy."],
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a computed or missing social-card description fails instead of matching a later one", async () => {
  for (const alt of [
    "`Ledgerful ${release.tag}`",
    "description",
    `"Ledgerful ${CAPTURED}" + "-rc.1"`,
    `"Ledgerful ${CAPTURED}"\n + suffix`,
    `\`Ledgerful ${CAPTURED}\``,
  ]) {
    await withInvoiceDisplayFixture(async (dir) => {
      const file = path.join(dir, "src/app/trust/page.tsx");
      const source = await readFile(file, "utf8");
      const start = source.indexOf("openGraph:");
      const changed = source.slice(0, start) +
        source.slice(start).replace(/alt:\s*"[^"]*"/, () => `alt: ${alt}`) +
        `\nconst later = { images: [{ alt: "Ledgerful ${CAPTURED}" }] };\n`;
      assert.notEqual(changed.indexOf(`alt: ${alt}`), -1);
      await writeFile(file, changed);
      assert.deepEqual(await verifyInvoiceDisplayedVersions(dir, { capturedTag: CAPTURED }), [
        "invoice: src/app/trust/page.tsx has no openGraph image description.",
      ]);
    });
  }
});

test("a comment or another object does not stand in for the card's own description", async () => {
  await withInvoiceDisplayFixture(async (dir) => {
    const file = path.join(dir, "src/app/trust/page.tsx");
    const source = await readFile(file, "utf8");
    const stale = source.replace(`Ledgerful ${CAPTURED}`, `Ledgerful ${NEXT}`);
    assert.notEqual(stale, source);
    const image = `{ images: [{ alt: "Ledgerful ${CAPTURED}" }] }`;
    for (const changed of [
      `// openGraph: ${image}\n${stale}`,
      `const draft = { openGraph: ${image} };\n${stale}`,
      stale.replace(/(\s)alt:/, `$1/* alt: "Ledgerful ${CAPTURED}", */ alt:`),
    ]) {
      await writeFile(file, changed);
      assert.deepEqual(await verifyInvoiceDisplayedVersions(dir, { capturedTag: CAPTURED }), [
        `invoice: displayed ${NEXT} differs from captured ${CAPTURED}.`,
      ]);
    }
  });
});

test("an empty capture list or a prerelease label fails", async () => {
  await withInvoiceDisplayFixture(async (dir) => {
    const file = path.join(dir, "src/lib/content/change-review.ts");
    const source = await readFile(file, "utf8");
    await writeFile(file, source.replace(/changeReviewCaptures\b/g, "renamedCaptures"));
    assert.match(
      (await verifyInvoiceDisplayedVersions(dir, { capturedTag: CAPTURED })).join(),
      /changeReviewCaptures is missing or empty/,
    );
    await writeFile(file, source);
    const page = path.join(dir, "src/app/trust/page.tsx");
    const pageSource = await readFile(page, "utf8");
    const described = (text) => {
      const changed = pageSource.replace(`Ledgerful ${CAPTURED}`, `Ledgerful ${text}`);
      assert.notEqual(changed, pageSource);
      return changed;
    };
    for (const label of [`${CAPTURED}-rc.1`, `${CAPTURED}+build.1`, `${CAPTURED}.1`, `${CAPTURED}-rc_1`, NEXT]) {
      await writeFile(page, described(label));
      assert.deepEqual(await verifyInvoiceDisplayedVersions(dir, { capturedTag: CAPTURED }), [
        `invoice: displayed ${label} differs from captured ${CAPTURED}.`,
      ]);
    }
    // Another tool's version in a description fails too, as the refresh guide says.
    await writeFile(page, described(`${CAPTURED} on Node 22.4.0`));
    assert.deepEqual(await verifyInvoiceDisplayedVersions(dir, { capturedTag: CAPTURED }), [
      `invoice: displayed 22.4.0 differs from captured ${CAPTURED}.`,
    ]);
    for (const mark of [".", ":", ","]) {
      await writeFile(page, described(`${CAPTURED}${mark}`));
      assert.deepEqual(await verifyInvoiceDisplayedVersions(dir, { capturedTag: CAPTURED }), []);
    }
  });
});

test("blank pins, blank dates and paths outside the checkout fail", async () => {
  const launchModule = await loadLaunchFacts(root);
  const errorsAfter = async (id, change, options = {}) => {
    const inventory = await loadInventory(root);
    change(inventory.groups.find((group) => group.id === id));
    return (await verifyExhibitCurrency(root, { inventory, launchModule, ...options })).join("\n");
  };
  assert.match(
    await errorsAfter("generated-illustration", (group) => { group.originalVersion = "v0.2.20"; }),
    /generated-illustration has no captured release/,
  );
  // Relabelling the search guide needs new fixtures, not two edited labels.
  assert.match(
    await errorsAfter("search-guide", (group) => {
      group.originalVersion = later(SEARCH_GUIDE_CAPTURE_VERSION);
    }),
    /originalVersion must be v[\d.]+, the release of the retained fixtures/,
  );
  for (const pin of ["actionUsagePin", "actionGuideLinkPin"]) {
    for (const value of ["", undefined]) {
      assert.match(
        await errorsAfter("distribution-facts", (group) => { group.facts[pin] = value; }),
        new RegExp(`${pin} must be a full commit id`),
      );
    }
  }
  // Each pin must be the one its own link uses, not just any commit on the page.
  for (const [pin, own, other] of [
    ["actionUsagePin", /Action usage pin differs/, /Action guide link pin differs/],
    ["actionGuideLinkPin", /Action guide link pin differs/, /Action usage pin differs/],
  ]) {
    const errors = await errorsAfter("distribution-facts", ({ facts }) => { facts[pin] = "a".repeat(40); });
    assert.match(errors, own);
    assert.doesNotMatch(errors, other);
  }
  assert.match(
    await errorsAfter("distribution-facts", ({ facts }) => {
      facts.actionUsagePin = facts.actionGuideLinkPin = "b".repeat(40);
    }),
    /Action usage pin differs[\s\S]*Action guide link pin differs/,
  );
  assert.match(
    await errorsAfter("soc2-zip", (group) => { group.originalDate = ""; }),
    /soc2-zip original version or date differs/,
  );
  assert.match(
    await errorsAfter("public-ledger-sample", (group) => { delete group.generatedAt; }),
    /generatedAt differs/,
  );
  assert.match(
    await errorsAfter(
      "invoice",
      (group) => { group.evidence.push({ path: "tests/../../outside.json" }); },
      { requireTestFixtures: false },
    ),
    /escapes the checkout/,
  );
});

test("dated changelog, original ZIP and verified Action default are preserved", async () => {
  const inventory = await loadInventory(root);
  const errors = await validateExhibitInventory(root, inventory, {
    launchModule: await loadLaunchFacts(root),
    requireTestFixtures: true,
  });
  assert.deepEqual(errors, []);

  const changelog = await readFile(path.join(root, "src/lib/content/changelog.ts"), "utf8");
  assert.match(changelog, /date: "2026-12-18"[\s\S]*?Launch facts refreshed for v0\.2\.25/);
  const actionPage = await readFile(
    path.join(root, "src/app/docs/github-action/page.tsx"),
    "utf8",
  );
  assert.match(actionPage, /Ryan-AI-Studios\/ledgerful-action@7f58755c2f71527fd8f53c8af955c0f16d4da3c4/);
  assert.match(actionPage, /ledgerful-action\/tree\/7f58755c2f71527fd8f53c8af955c0f16d4da3c4/);
  const docsPages = await readFile(path.join(root, "src/lib/content/docs-pages.ts"), "utf8");
  assert.match(docsPages, /defaultValue: "v0\.2\.26"/);
});
