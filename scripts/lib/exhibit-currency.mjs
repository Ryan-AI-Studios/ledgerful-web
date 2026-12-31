// exhibit-currency.mjs
//
// Offline inventory and currency checks for the public website exhibits.
// The inventory lives in scripts/data/web-exhibits.json (outside public/).
// It references existing receipts and digest tables by path and key instead
// of duplicating checksums. Source-bound checks compare displayed capture
// versions, retained fixture digests and the current release tag without
// editing any historical exhibit or label.

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

export const INVENTORY_PATH = "scripts/data/web-exhibits.json";

// Retained digests for the checked-in search-guide fixture copies. The
// original capture set is not part of this
// checkout, so these digests pin the bytes retained here, together with the
// release they were captured with. Change both only when recapturing.
export const SEARCH_GUIDE_CAPTURE_VERSION = "v0.2.28";
export const SEARCH_GUIDE_FIXTURE_DIGESTS = Object.freeze({
  // Names the release in the pinned files too, so new labels need new files.
  "captured-release.txt": "61506eb728c8ffe1686e93b61da9d8ffd1eb45882beda9e1099b5113c9a6c669",
  "08-first-search-empty-index.txt":
    "3856103e44129ab60cc04842d92745398b02039107e55a3c547d0da7b84c92af",
  "14-regex.txt": "8e29b643d67d2f7bbea913ea56f37b62656dcba84fd02c93009e6495c65748b0",
  "22-stale-search.txt": "507b5f659364d777875007cc3ecde5ee152d25ca76077ee6d2773da5491bc0df",
  "24-auto-index.txt": "7d4c78c4864f4d3907d8a66bbf346bd0e793a53f0ca7c414d5e5d6f0cea37962",
  "33-ledger-search.txt": "b942008cc32f0cc0c909caf777419663792399c2f075a9bca551185b50e2092a",
  "35-code-search-of-decision.txt":
    "59eea5726e742542324b92f399ff3615354360d1620b97f59ab065569e6cf0b9",
});

const REQUIRED_GROUPS = Object.freeze({
  invoice: "current-demonstration",
  "search-guide": "independent-fixture",
  "coding-agents": "scripted-capture",
  "social-cards": "derived-artifact",
  "soc2-zip": "historical-byte-preserved",
  "public-ledger-sample": "separately-versioned-sample",
  "distribution-facts": "distribution-fact",
  demo: "current-demonstration",
});

const CLASSIFICATIONS = new Set(Object.values(REQUIRED_GROUPS));
const DIGEST_PATTERN = /^[0-9a-f]{64}$/;

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function nonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function resolvesInsideRoot(root, relativePath) {
  if (!nonEmptyString(relativePath) || path.isAbsolute(relativePath)) return false;
  const resolved = path.resolve(root, relativePath);
  const relative = path.relative(root, resolved);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function isSkippableTestPath(relativePath, requireTestFixtures) {
  if (requireTestFixtures) return false;
  const normalized = path.posix.normalize(String(relativePath).replaceAll("\\", "/"));
  return normalized === "tests" || normalized.startsWith("tests/");
}

function jsonPath(value, key) {
  let current = value;
  for (const part of String(key).split(".")) {
    if (current === null || current === undefined || !(part in Object(current))) {
      return { found: false, value: undefined };
    }
    current = current[part];
  }
  return { found: true, value: current };
}

function symbolExistsInSource(source, symbol) {
  const escaped = symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const declaration = new RegExp(
    String.raw`\b(?:export\s+)?(?:async\s+)?(?:const|let|var|function|class)\s+${escaped}\b`,
  );
  const exportList = new RegExp(String.raw`\bexport\s*\{[^}]*\b${escaped}\b`);
  return declaration.test(source) || exportList.test(source);
}

async function transpileTypeScript(source) {
  try {
    const imported = await import("typescript");
    const ts = imported.default ?? imported;
    const compiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        resolveJsonModule: true,
      },
    });
    return compiled.outputText;
  } catch (error) {
    if (error?.code !== "ERR_MODULE_NOT_FOUND") throw error;
  }
  const { stripTypeScriptTypes } = await import("node:module");
  return stripTypeScriptTypes(source, { mode: "transform" });
}

export async function loadLaunchFacts(root) {
  // Same local transpile-and-import pattern as scripts/check-launch-truth.mjs.
  const sourceFile = path.join(root, "src/lib/content/launch-facts.ts");
  const source = await readFile(sourceFile, "utf8");
  const outputText = await transpileTypeScript(source);
  return import(
    `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
  );
}

async function loadContentModule(root, relativePath) {
  const modulePath = path.join(root, relativePath);
  const source = await readFile(modulePath, "utf8");
  const transpiled = await transpileTypeScript(source);
  const jsonImports = [...transpiled.matchAll(/import\s+(\w+)\s+from\s+"([^"]+\.json)";/g)];
  let rewritten = transpiled;
  for (const [statement, name, relative] of jsonImports) {
    const jsonPathResolved = path.resolve(path.dirname(modulePath), relative);
    const json = JSON.parse(await readFile(jsonPathResolved, "utf8"));
    rewritten = rewritten.replace(statement, () => `const ${name} = ${JSON.stringify(json)};`);
  }
  if (/\bfrom\s+"[^"]+\.json"/.test(rewritten)) {
    throw new Error(`${relativePath}: unrewritten JSON import`);
  }
  return import(
    `data:text/javascript;base64,${Buffer.from(rewritten).toString("base64")}`
  );
}

async function readJson(root, relativePath) {
  return JSON.parse(await readFile(path.join(root, relativePath), "utf8"));
}

export async function loadInventory(root) {
  return readJson(root, INVENTORY_PATH);
}

function groupById(inventory, id) {
  return inventory.groups.find((group) => group?.id === id);
}

async function validateEvidenceReference(root, reference, requireTestFixtures) {
  if (!isObject(reference) || !nonEmptyString(reference.path)) {
    return ["inventory: evidence reference must have a path."];
  }
  if (!resolvesInsideRoot(root, reference.path)) {
    return [`inventory: evidence reference escapes the checkout: ${reference.path}`];
  }
  if (isSkippableTestPath(reference.path, requireTestFixtures)) return [];
  let text;
  try {
    text = await readFile(path.join(root, reference.path), "utf8");
  } catch {
    return [`inventory: evidence reference path is missing: ${reference.path}`];
  }
  if (reference.key === undefined || reference.key === null) return [];
  if (!nonEmptyString(reference.key)) {
    return [`inventory: evidence reference key must be a non-empty string: ${reference.path}`];
  }
  if (reference.path.endsWith(".json")) {
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      return [`inventory: evidence reference JSON is invalid: ${reference.path}`];
    }
    if (!jsonPath(json, reference.key).found) {
      return [`inventory: evidence reference key not found: ${reference.path}#${reference.key}`];
    }
  } else if (!symbolExistsInSource(text, reference.key)) {
    return [`inventory: evidence reference symbol not found: ${reference.path}#${reference.key}`];
  }
  return [];
}

function validateCompatibilityReviewShape(review) {
  if (review === null) return [];
  if (!isObject(review)) return ["inventory: compatibilityReview must be null or an object."];
  const errors = [];
  if (review.decision !== "compatible") {
    errors.push('inventory: compatibilityReview.decision must be "compatible".');
  }
  for (const field of ["release", "originalEvidenceDigest", "scope", "reviewer", "rationale"]) {
    if (!nonEmptyString(review[field])) {
      errors.push(`inventory: compatibilityReview.${field} must be a non-empty string.`);
    }
  }
  if (nonEmptyString(review.originalEvidenceDigest) &&
      !DIGEST_PATTERN.test(review.originalEvidenceDigest)) {
    errors.push("inventory: compatibilityReview.originalEvidenceDigest must be 64 lowercase hex digits.");
  }
  return errors;
}

export async function validateExhibitInventory(root, inventory, options = {}) {
  const errors = [];
  const requireTestFixtures = options.requireTestFixtures ?? true;
  if (!isObject(inventory)) return ["inventory: root must be an object."];
  if (inventory.schemaVersion !== 1) errors.push("inventory: schemaVersion must be 1.");
  if (!Array.isArray(inventory.groups)) return [...errors, "inventory: groups must be an array."];

  const groups = inventory.groups;
  const ids = groups.map((group) => group?.id);
  const expectedIds = Object.keys(REQUIRED_GROUPS);
  for (const id of expectedIds) {
    if (!ids.includes(id)) errors.push(`inventory: missing exhibit group ${id}.`);
  }
  for (const id of ids) {
    if (!expectedIds.includes(id)) errors.push(`inventory: unexpected exhibit group ${id}.`);
  }
  if (new Set(ids).size !== ids.length) errors.push("inventory: duplicate exhibit group id.");

  for (const group of groups) {
    if (!isObject(group) || !nonEmptyString(group.id)) {
      errors.push("inventory: every exhibit group must have an id.");
      continue;
    }
    const expectedClass = REQUIRED_GROUPS[group.id];
    if (expectedClass && group.classification !== expectedClass) {
      errors.push(
        `inventory: ${group.id} classification must be ${expectedClass}.`,
      );
    } else if (!CLASSIFICATIONS.has(group.classification)) {
      errors.push(`inventory: ${group.id} has an unknown classification.`);
    }
    if (!nonEmptyString(group.title)) errors.push(`inventory: ${group.id} must have a title.`);
    if (!nonEmptyString(group.owner)) errors.push(`inventory: ${group.id} must have an owner.`);
    if (!nonEmptyString(group.refreshTrigger)) {
      errors.push(`inventory: ${group.id} must have a refresh trigger.`);
    }
    if (!Object.prototype.hasOwnProperty.call(group, "originalVersion")) {
      errors.push(`inventory: ${group.id} must identify its original version or null.`);
    } else if (group.originalVersion !== null) {
      const validVersion =
        nonEmptyString(group.originalVersion) ||
        (isObject(group.originalVersion) && Object.keys(group.originalVersion).length > 0);
      if (!validVersion) {
        errors.push(`inventory: ${group.id} originalVersion must be a non-empty string, object or null.`);
      }
    } else {
      errors.push(`inventory: ${group.id} must record its known original version.`);
    }

    if (!Array.isArray(group.source) || group.source.length === 0) {
      errors.push(`inventory: ${group.id} must list at least one source path.`);
    } else {
      for (const sourcePath of group.source) {
        if (!resolvesInsideRoot(root, sourcePath)) {
          errors.push(`inventory: ${group.id} source path escapes the checkout: ${sourcePath}`);
          continue;
        }
        if (!existsSync(path.join(root, sourcePath))) {
          if (!isSkippableTestPath(sourcePath, requireTestFixtures)) {
            errors.push(`inventory: ${group.id} source path is missing: ${sourcePath}`);
          }
        }
      }
    }

    if (!Array.isArray(group.consumingPages) || group.consumingPages.length === 0) {
      errors.push(`inventory: ${group.id} must list consuming pages.`);
    } else if (group.consumingPages.some((page) => !nonEmptyString(page) || !page.startsWith("/"))) {
      errors.push(`inventory: ${group.id} consumingPages entries must start with "/".`);
    }

    if (!Array.isArray(group.evidence) || group.evidence.length === 0) {
      errors.push(`inventory: ${group.id} must reference evidence by path and key.`);
    } else {
      for (const reference of group.evidence) {
        errors.push(...(await validateEvidenceReference(root, reference, requireTestFixtures)));
      }
    }

    if (!Object.prototype.hasOwnProperty.call(group, "compatibilityReview")) {
      errors.push(`inventory: ${group.id} must record compatibilityReview (null when none).`);
    } else {
      errors.push(...validateCompatibilityReviewShape(group.compatibilityReview));
    }
  }
  return errors;
}

async function parsePage(source) {
  const { default: ts } = await import("typescript");
  return { ts, file: ts.createSourceFile("page.tsx", source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TSX) };
}

/**
 * The properties called `name` that hold a plain string, in source order:
 * the string, the text of the whole property and where that text is.
 */
export async function stringProperties(source, name) {
  const { ts, file } = await parsePage(source);
  const found = [];
  const visit = (node) => {
    if (ts.isPropertyAssignment(node) && node.name.text === name && ts.isStringLiteralLike(node.initializer)) {
      found.push({ value: node.initializer.text, text: node.getText(), start: node.getStart(), end: node.end });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** The source text of at most `values.length` properties `name` that hold one of `values`. */
async function propertyTexts(source, name, values) {
  const found = (await stringProperties(source, name)).filter(({ value }) => values.includes(value));
  return found.map(({ text }) => text).slice(0, values.length);
}

/**
 * The first openGraph image description of `export const metadata`, from the
 * syntax tree: `text` is the value and `literal` its source text. Null unless
 * it is one plain string.
 */
async function openGraphImageAlt(source) {
  const { ts, file } = await parsePage(source);
  const property = (node, name) => {
    if (!node || !ts.isObjectLiteralExpression(node) || node.properties.some(ts.isSpreadAssignment)) return null;
    const found = node.properties.filter((entry) => entry.name?.text === name);
    return found.length === 1 && ts.isPropertyAssignment(found[0]) ? found[0].initializer : null;
  };
  const metadata = file.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find((declaration) => declaration.name.getText() === "metadata")?.initializer;
  const images = property(property(metadata && ts.skipOuterExpressions(metadata), "openGraph"), "images");
  const alt = images && ts.isArrayLiteralExpression(images) ? property(images.elements[0], "alt") : null;
  return alt && ts.isStringLiteral(alt) ? { text: alt.text, literal: alt.getText() } : null;
}

function requireCaptures(captures, name) {
  if (!Array.isArray(captures) || captures.length === 0) {
    throw new Error(`${name} is missing or empty`);
  }
  return captures;
}

function displayedVersionErrors(groupId, label, text, capturedTag, required) {
  const expected = capturedTag.replace(/^v/, "");
  // Take the whole word, so a build suffix or a fourth part is not cut off.
  const tokens = [...String(text).matchAll(/\bv?\d+\.\d+\.\d+[\w.+-]*/g)]
    .map((match) => match[0].replace(/[.-]+$/, ""))
    .map((displayed) => ({ displayed, version: displayed.replace(/^v/, "") }));
  if (required && tokens.length === 0) {
    return [`${groupId}: displayed description for ${label} does not name captured ${capturedTag}.`];
  }
  const errors = tokens
    .filter((token) => token.version !== expected)
    .map((token) => `${groupId}: displayed ${token.displayed} differs from captured ${capturedTag}.`);
  // A second one is a claim of its own, such as "Latest version is ...".
  if (errors.length === 0 && tokens.length > 1) {
    errors.push(`${groupId}: displayed description for ${label} names ${capturedTag} more than once.`);
  }
  return errors;
}

const CARD_PAGES = [
  ["src/app/editions/page.tsx", "editions social-card description", true],
  ["src/app/install/page.tsx", "install social-card description", true],
  ["src/app/trust/page.tsx", "trust social-card description", true],
  ["src/app/architecture/page.tsx", "architecture social-card description", false],
];

/**
 * The exact source text of every label below that must keep its captured
 * release, by file. scripts/check-capture-hygiene.mjs skips these and nothing
 * else, so list a label here only if this module also checks its version. Each
 * must occur in the file exactly as often as it is listed.
 */
export async function readCapturedLabels(root) {
  const labels = new Map();
  // The isolated launch-truth fixture has no inventory and no exhibits.
  if (!existsSync(path.join(root, INVENTORY_PATH))) return labels;

  const navigation = await loadContentModule(root, "src/lib/content/navigation.ts");
  const sourceOf = (file) => readFile(path.join(root, file), "utf8");
  labels.set(
    "src/lib/content/navigation.ts",
    await propertyTexts(await sourceOf("src/lib/content/navigation.ts"), "alt", [navigation.homeOgImage?.alt]),
  );
  for (const [file] of CARD_PAGES) {
    const alt = await openGraphImageAlt(await sourceOf(file));
    if (alt) labels.set(file, [alt.literal]);
  }
  const search = await loadContentModule(root, "src/lib/content/search.ts");
  const captures = search.searchCaptures ?? [];
  const searchSource = await sourceOf("src/lib/content/search.ts");
  labels.set("src/lib/content/search.ts", [
    ...(await propertyTexts(searchSource, "caption", captures.map(({ caption }) => caption))),
    ...(await propertyTexts(searchSource, "version", captures.map(({ version }) => version))),
  ]);
  const agents = await loadContentModule(root, "src/lib/content/coding-agents.ts");
  labels.set("src/lib/content/coding-agents.ts", [
    `ledgerful ${agents.codingAgentsEngineVersion} (${agents.codingAgentsEngineBuild})`,
  ]);
  const receipt = await readJson(root, "public/evidence/invoice-capture.json");
  labels.set("scripts/check-proof-assets.mjs", [`receipt.release?.tag !== "${receipt.release?.tag}"`]);
  labels.set("scripts/lib/exhibit-currency.mjs", [
    `SEARCH_GUIDE_CAPTURE_VERSION = "${groupById(await loadInventory(root), "search-guide")?.originalVersion}"`,
  ]);
  return labels;
}

export async function verifyInvoiceDisplayedVersions(root, options = {}) {
  const errors = [];
  let capturedTag = options.capturedTag;
  if (capturedTag === undefined) {
    const receipt = await readJson(root, "public/evidence/invoice-capture.json");
    capturedTag = receipt.release?.tag;
  }
  if (!nonEmptyString(capturedTag)) {
    return ["invoice: captured release tag is missing."];
  }

  try {
    const navigation = await loadContentModule(root, "src/lib/content/navigation.ts");
    errors.push(
      ...displayedVersionErrors(
        "invoice",
        "home social-card description",
        navigation.homeOgImage?.alt ?? "",
        capturedTag,
        true,
      ),
    );
  } catch (error) {
    errors.push(`invoice: could not read home social-card description (${error.message}).`);
  }

  for (const [relativePath, label, required] of CARD_PAGES) {
    try {
      const source = await readFile(path.join(root, relativePath), "utf8");
      const alt = (await openGraphImageAlt(source))?.text ?? null;
      if (alt === null) {
        errors.push(`invoice: ${relativePath} has no openGraph image description.`);
        continue;
      }
      errors.push(...displayedVersionErrors("invoice", label, alt, capturedTag, required));
    } catch (error) {
      errors.push(`invoice: could not read ${relativePath} (${error.message}).`);
    }
  }

  try {
    const changeReview = await loadContentModule(root, "src/lib/content/change-review.ts");
    for (const capture of requireCaptures(changeReview.changeReviewCaptures, "changeReviewCaptures")) {
      errors.push(
        ...displayedVersionErrors(
          "invoice",
          `change walkthrough caption ${capture.id}`,
          capture.caption ?? "",
          capturedTag,
          true,
        ),
      );
    }
  } catch (error) {
    errors.push(`invoice: could not read change walkthrough captions (${error.message}).`);
  }

  return [...new Set(errors)];
}

export async function verifySearchDisplayedVersions(root, options = {}) {
  const errors = [];
  const originalVersion = options.originalVersion;
  if (!nonEmptyString(originalVersion)) {
    return ["search-guide: original capture version is missing."];
  }
  const search = await loadContentModule(root, "src/lib/content/search.ts");
  if (!Array.isArray(search.searchCaptures) || search.searchCaptures.length === 0) {
    return ["search-guide: searchCaptures is missing or empty."];
  }
  for (const capture of search.searchCaptures) {
    if (capture.version !== originalVersion) {
      errors.push(
        `search-guide: capture ${capture.id} declares ${capture.version}, expected ${originalVersion}.`,
      );
    }
    errors.push(
      ...displayedVersionErrors(
        "search-guide",
        `search-guide caption ${capture.id}`,
        capture.caption ?? "",
        originalVersion,
        true,
      ),
    );
  }
  return [...new Set(errors)];
}

export async function verifySearchFixtureDigests(root) {
  const errors = [];
  const fixtureDir = path.join(root, "tests/fixtures/search-guide");
  let files;
  try {
    files = (await readdir(fixtureDir)).sort();
  } catch {
    return ["search-guide: fixture directory tests/fixtures/search-guide is missing."];
  }
  const expected = Object.keys(SEARCH_GUIDE_FIXTURE_DIGESTS).sort();
  for (const name of expected) {
    if (!files.includes(name)) errors.push(`search-guide: fixture ${name} is missing.`);
  }
  for (const name of files) {
    if (!expected.includes(name)) errors.push(`search-guide: unexpected fixture ${name}.`);
  }
  for (const name of expected) {
    if (!files.includes(name)) continue;
    const digest = sha256(await readFile(path.join(fixtureDir, name)));
    if (digest !== SEARCH_GUIDE_FIXTURE_DIGESTS[name]) {
      errors.push(`search-guide: fixture ${name} digest differs from the retained digest.`);
    }
  }
  if (files.includes("captured-release.txt")) {
    const release = await readFile(path.join(fixtureDir, "captured-release.txt"), "utf8");
    if (release.trim() !== `ledgerful ${SEARCH_GUIDE_CAPTURE_VERSION}`) {
      errors.push(`search-guide: captured-release.txt does not name ${SEARCH_GUIDE_CAPTURE_VERSION}.`);
    }
  }
  return errors;
}

function compatibilityReviewProblems(review, { release, originalEvidenceDigest }) {
  if (review === null) return ["no compatibility review"];
  if (!isObject(review)) return ["compatibility review must be an object"];
  const problems = validateCompatibilityReviewShape(review).map((error) =>
    error.replace(/^inventory: compatibilityReview\.?/, ""),
  );
  if (review.decision !== "compatible") return problems;
  if (nonEmptyString(review.release) && review.release !== release) {
    problems.push(`release must be ${release}`);
  }
  if (nonEmptyString(review.originalEvidenceDigest) &&
      review.originalEvidenceDigest !== originalEvidenceDigest) {
    problems.push("originalEvidenceDigest must match the original receipt digest");
  }
  return problems;
}

export function validateReleaseCurrency({
  inventory,
  launchTruth,
  capturedTag,
  originalEvidenceDigest,
}) {
  const releaseTag = launchTruth?.facts?.release?.tag;
  if (!nonEmptyString(releaseTag)) return ["invoice: launch-facts release tag is missing."];
  if (!nonEmptyString(capturedTag)) return ["invoice: captured release tag is missing."];
  const group = groupById(inventory, "invoice");
  if (releaseTag === capturedTag) {
    return (group?.compatibilityReview ?? null) === null
      ? []
      : [`invoice: ${capturedTag} is the captured release; remove the old compatibility review.`];
  }
  const problems = compatibilityReviewProblems(group?.compatibilityReview ?? null, {
    release: releaseTag,
    originalEvidenceDigest,
  });
  if (problems.length === 0) return [];
  return [`invoice: release ${releaseTag} requires recapture or a compatibility review.`];
}

export async function verifySocialCardFreshness(root, options = {}) {
  const errors = [];
  let receipt = options.receipt;
  if (!receipt) {
    receipt = await readJson(root, "public/evidence/invoice-capture.json");
  }
  let expectedCards = options.expectedCards;
  if (!expectedCards) {
    const { readInvoiceCardContent } = await import("./invoice-proof-cards.mjs");
    expectedCards = (await readInvoiceCardContent(root, receipt)).cards;
  }
  let ogProvenance = options.ogProvenance;
  if (!ogProvenance) {
    ogProvenance = await readJson(root, "public/evidence/invoice-og.json");
  }
  const ogDir = path.join(root, "public/og");
  for (const expected of expectedCards) {
    const { filename } = expected;
    const card = ogProvenance.cards?.find((entry) => entry.filename === filename);
    if (!card) {
      errors.push(`${filename}: social card provenance entry is missing.`);
      continue;
    }
    let bytes;
    try {
      bytes = await readFile(path.join(ogDir, filename));
    } catch {
      errors.push(`${filename}: social card PNG is missing.`);
      continue;
    }
    if (Object.entries(expected).some(([key, value]) => card[key] !== value)) {
      errors.push(`${filename}: social card is stale for the approved source and copy.`);
    } else if (sha256(bytes) !== card.sha256) {
      errors.push(`${filename}: social card bytes differ from generation provenance.`);
    }
  }
  return errors;
}

/** The /demo captures: a release newer than the captured one needs a new run. */
export function validateDemoCurrency({ releaseTag, capturedTag }) {
  const parts = (tag) => /^v(\d+)\.(\d+)\.(\d+)$/.exec(tag ?? "")?.slice(1).map(Number);
  const released = parts(releaseTag);
  const captured = parts(capturedTag);
  if (!released || !captured) return ["demo: release or captured tag is missing."];
  const differs = released.findIndex((part, index) => part !== captured[index]);
  return differs >= 0 && released[differs] > captured[differs]
    ? [`demo: release ${releaseTag} requires a new capture (captured ${capturedTag}).`]
    : [];
}

async function validateGroupBindings(root, inventory, options = {}) {
  const errors = [];
  const requireTestFixtures = options.requireTestFixtures ?? true;
  const launchModule = options.launchModule ?? (await loadLaunchFacts(root));

  const receipt = await readJson(root, "public/evidence/invoice-capture.json");
  const provenance = await readJson(root, "public/evidence/invoice-capture-provenance.json");
  const capturedTag = receipt.release?.tag;

  const invoice = groupById(inventory, "invoice");
  if (invoice) {
    if (invoice.originalVersion !== capturedTag) {
      errors.push("inventory: invoice originalVersion must match invoice-capture.json release.tag.");
    }
    if (provenance.release?.tag !== capturedTag) {
      errors.push("inventory: invoice capture provenance release tag differs from the receipt.");
    }
  }

  const socialCards = groupById(inventory, "social-cards");
  if (socialCards) {
    if (socialCards.originalVersion !== capturedTag) {
      errors.push("inventory: social-cards originalVersion must match the invoice capture release tag.");
    }
    const ogProvenance = await readJson(root, "public/evidence/invoice-og.json");
    if (ogProvenance.releaseTag !== capturedTag) {
      errors.push("inventory: social-card provenance releaseTag differs from the invoice capture.");
    }
  }

  const searchGuide = groupById(inventory, "search-guide");
  if (searchGuide) {
    if (searchGuide.originalVersion !== SEARCH_GUIDE_CAPTURE_VERSION) {
      errors.push(
        `inventory: search-guide originalVersion must be ${SEARCH_GUIDE_CAPTURE_VERSION}, the release of the retained fixtures.`,
      );
    }
    const search = await loadContentModule(root, "src/lib/content/search.ts");
    for (const capture of search.searchCaptures ?? []) {
      if (capture.version !== searchGuide.originalVersion) {
        errors.push(
          `inventory: search-guide capture ${capture.id} version differs from originalVersion.`,
        );
      }
    }
    if (requireTestFixtures) errors.push(...(await verifySearchFixtureDigests(root)));
  }

  const codingAgents = groupById(inventory, "coding-agents");
  if (codingAgents) {
    const codingAgentsModule = await loadContentModule(root, "src/lib/content/coding-agents.ts");
    const versions = codingAgents.originalVersion ?? {};
    const engineLine = `ledgerful ${codingAgentsModule.codingAgentsEngineVersion} (${codingAgentsModule.codingAgentsEngineBuild})`;
    if (versions.engineVersion !== codingAgentsModule.codingAgentsEngineVersion ||
        versions.engineBuild !== codingAgentsModule.codingAgentsEngineBuild ||
        versions.engine !== engineLine) {
      errors.push("inventory: coding-agents engine version differs from the scripted capture.");
    }
    if (versions.claudeCode !== codingAgentsModule.codingAgentsClientVersions?.claude?.version ||
        versions.codexCli !== codingAgentsModule.codingAgentsClientVersions?.codex?.version) {
      errors.push("inventory: coding-agents client versions differ from the scripted capture.");
    }
    if (requireTestFixtures) {
      const captures = codingAgentsModule.codingAgentsCaptures;
      if (!Array.isArray(captures) || captures.length === 0) {
        errors.push("inventory: codingAgentsCaptures is missing or empty.");
      }
      for (const capture of captures ?? []) {
        const fixturePath = path.join(root, "tests/fixtures/coding-agents", capture.file);
        if (!existsSync(fixturePath)) {
          errors.push(`inventory: coding-agents fixture is missing: ${capture.file}`);
        }
      }
    }
  }

  const soc2Zip = groupById(inventory, "soc2-zip");
  if (soc2Zip) {
    const indexText = await readFile(
      path.join(root, "public/evidence/sample-soc2/index.md"),
      "utf8",
    );
    if (!nonEmptyString(soc2Zip.originalVersion) || !nonEmptyString(soc2Zip.originalDate) ||
        !indexText.includes(soc2Zip.originalVersion) ||
        !indexText.includes(soc2Zip.originalDate)) {
      errors.push("inventory: soc2-zip original version or date differs from sample-soc2/index.md.");
    }
    const zipBytes = await readFile(
      path.join(root, "public/evidence/sample-soc2/ledgerful-soc2-evidence-sample.zip"),
    );
    const proofSource = await readFile(path.join(root, "scripts/check-proof-assets.mjs"), "utf8");
    const pin = proofSource.match(/const historicalSha256 = "([0-9a-f]{64})";/)?.[1];
    if (!pin || sha256(zipBytes) !== pin) {
      errors.push("inventory: soc2-zip original ZIP digest differs from the historical pin.");
    }
  }

  const publicLedger = groupById(inventory, "public-ledger-sample");
  if (publicLedger) {
    const manifest = await readJson(root, "public/ledger/manifest.json");
    if (manifest.allowlistVersion !== publicLedger.originalVersion?.allowlistVersion) {
      errors.push("inventory: public-ledger-sample allowlist version differs from manifest.json.");
    }
    if (!nonEmptyString(publicLedger.generatedAt) || manifest.generatedAt !== publicLedger.generatedAt) {
      errors.push("inventory: public-ledger-sample generatedAt differs from manifest.json.");
    }
    const ceiling = String(manifest.honestCeiling ?? "");
    if (!ceiling.includes("v2") || !ceiling.includes("out-of-band fingerprint comparison")) {
      errors.push("inventory: public-ledger-sample signature limitations are missing from manifest.json.");
    }
  }

  const demo = groupById(inventory, "demo");
  if (demo) {
    const demoReceipt = await readJson(root, "public/evidence/demo/receipt.json");
    if (demo.originalVersion !== demoReceipt.engineTag) {
      errors.push("inventory: demo originalVersion must match public/evidence/demo/receipt.json engineTag.");
    }
    errors.push(
      ...validateDemoCurrency({
        releaseTag: launchModule.launchTruth?.facts?.release?.tag,
        capturedTag: demoReceipt.engineTag,
      }),
    );
  }

  const distribution = groupById(inventory, "distribution-facts");
  if (distribution) {
    const docsModule = await loadContentModule(root, "src/lib/content/docs-pages.ts");
    const actionInput = docsModule.githubActionInputs?.find(
      (input) => input.name === "ledgerful-version",
    );
    if (actionInput?.defaultValue !== distribution.originalVersion?.actionDefault) {
      errors.push("inventory: distribution-facts Action default differs from githubActionInputs.");
    }
    if (distribution.originalVersion?.engineOverride !== "launchTruth.facts.release.tag") {
      errors.push("inventory: distribution-facts engine override must track launchTruth.facts.release.tag.");
    }
    const actionPage = await readFile(
      path.join(root, "src/app/docs/github-action/page.tsx"),
      "utf8",
    );
    const docsSource = await readFile(path.join(root, "src/lib/content/docs-pages.ts"), "utf8");
    const pins = distribution.facts ?? {};
    for (const name of ["actionUsagePin", "actionGuideLinkPin"]) {
      if (!/^[0-9a-f]{40}$/.test(pins[name] ?? "")) {
        errors.push(`inventory: distribution-facts ${name} must be a full commit id.`);
      }
    }
    if (!actionPage.includes(`"Ryan-AI-Studios/ledgerful-action@${pins.actionUsagePin}"`) ||
        !docsSource.includes(`action.yml at ${pins.actionUsagePin}.`)) {
      errors.push("inventory: distribution-facts Action usage pin differs from the Action guide source.");
    }
    if (!actionPage.includes(`/ledgerful-action/tree/${pins.actionGuideLinkPin}#`)) {
      errors.push("inventory: distribution-facts Action guide link pin differs from the Action guide source.");
    }
    if (!/ledgerful-version:\s*\$\{release\.tag\}/.test(actionPage)) {
      errors.push("inventory: distribution-facts engine override is not bound to release.tag.");
    }
    const launchTruth = launchModule.launchTruth;
    const mcp = launchTruth?.facts?.mcpPackage;
    if (mcp?.name !== pins.mcpPackageName ||
        mcp?.version !== distribution.originalVersion?.mcpPackage ||
        mcp?.engineTag !== distribution.originalVersion?.mcpEngineTag) {
      errors.push("inventory: distribution-facts MCP package differs from launchTruth.facts.mcpPackage.");
    }
    // The catalog moves without a site release, so the note tells the reader how
    // to check it and must not state a catalog version or observation date.
    const wingetNote = String(launchModule.wingetCatalogNote ?? "");
    if (!wingetNote.includes(`winget show ${pins.wingetPackage}`)) {
      errors.push("inventory: distribution-facts wingetCatalogNote does not say how to check the winget package.");
    }
    if (/\d+\.\d+\.\d+|\d{4}-\d{2}-\d{2}/.test(wingetNote)) {
      errors.push("inventory: distribution-facts wingetCatalogNote states a catalog version or date.");
    }
  }

  return errors;
}

export async function verifyExhibitCurrency(root, options = {}) {
  const errors = [];
  const inventory = options.inventory ?? (await loadInventory(root));
  const launchModule = options.launchModule ?? (await loadLaunchFacts(root));
  const requireTestFixtures = options.requireTestFixtures ?? true;

  errors.push(
    ...(await validateExhibitInventory(root, inventory, { launchModule, requireTestFixtures })),
  );
  errors.push(...(await validateGroupBindings(root, inventory, { launchModule, requireTestFixtures })));

  const receiptPath = path.join(root, "public/evidence/invoice-capture.json");
  const receiptBytes = await readFile(receiptPath);
  const receipt = JSON.parse(receiptBytes);
  const capturedTag = receipt.release?.tag;

  errors.push(...(await verifyInvoiceDisplayedVersions(root, { capturedTag })));

  const searchGuide = groupById(inventory, "search-guide");
  errors.push(
    ...(await verifySearchDisplayedVersions(root, {
      originalVersion: searchGuide?.originalVersion,
    })),
  );

  errors.push(
    ...validateReleaseCurrency({
      inventory,
      launchTruth: launchModule.launchTruth ?? launchModule,
      capturedTag,
      originalEvidenceDigest: sha256(receiptBytes),
    }),
  );

  errors.push(
    ...(await verifySocialCardFreshness(root, {
      receipt,
      expectedCards: options.expectedCards,
      ogProvenance: options.ogProvenance,
    })),
  );

  return [...new Set(errors)];
}
