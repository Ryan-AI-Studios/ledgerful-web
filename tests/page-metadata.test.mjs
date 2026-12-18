import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  findDuplicateFieldErrors,
  readSourcePageDescriptions,
  validatePageMetadata,
  validateSourcePageDescriptions,
} from "../scripts/check-page-metadata.mjs";

const SITE_URL = "https://www.ledgerful.dev";
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function pageHtml({
  title,
  description,
  canonical,
  head = "",
  body = "<main>Page</main>",
}) {
  const titles = Array.isArray(title)
    ? title.map((value) => `<title>${value}</title>`).join("")
    : title === undefined
      ? ""
      : `<title>${title}</title>`;
  const descriptions = Array.isArray(description)
    ? description
        .map((value) => `<meta name="description" content="${value}">`)
        .join("")
    : description === undefined
      ? ""
      : `<meta name="description" content="${description}">`;
  const canonicals = Array.isArray(canonical)
    ? canonical
        .map((value) => `<link rel="canonical" href="${value}">`)
        .join("")
    : canonical === undefined
      ? ""
      : `<link rel="canonical" href="${canonical}">`;

  return `<!doctype html><html><head>${titles}${descriptions}${canonicals}${head}</head><body>${body}</body></html>`;
}

function validPages() {
  return new Map([
    [
      "/",
      pageHtml({
        title: "Ledgerful: review Git changes on your machine",
        description: "Review Git changes on your machine.",
        canonical: `${SITE_URL}/`,
      }),
    ],
    [
      "/product",
      pageHtml({
        title: "What Ledgerful does, by task",
        description: "Find the guide for the task you have.",
        canonical: `${SITE_URL}/product`,
      }),
    ],
    [
      "/docs/security",
      pageHtml({
        title: "Security architecture: file access, tokens, keys, and telemetry",
        description: "Look up details of the security model.",
        canonical: `${SITE_URL}/docs/security`,
        body: '<main><svg><title>Diagram title should not count as page title</title></svg></main>',
      }),
    ],
  ]);
}

test("a valid set passes", () => {
  const pages = validPages();
  const errors = validatePageMetadata(pages, {
    routes: [...pages.keys()],
    siteUrl: SITE_URL,
  });
  assert.deepEqual(errors, []);
});

test("repeated descriptions fail after trimming, collapsing spaces, and decoding entities", () => {
  const pages = new Map([
    [
      "/ledger",
      pageHtml({
        title: "Public ledger entries",
        description: "Check ledger entries &amp; signatures",
        canonical: `${SITE_URL}/ledger`,
      }),
    ],
    [
      "/docs/public-ledger",
      pageHtml({
        title: "How to check the public ledger",
        description: "  Check   ledger   entries & signatures  ",
        canonical: `${SITE_URL}/docs/public-ledger`,
      }),
    ],
  ]);

  const errors = validatePageMetadata(pages, {
    routes: [...pages.keys()],
    siteUrl: SITE_URL,
  });

  assert.equal(errors.length, 1);
  assert.match(
    errors[0],
    /^duplicate description on \/ledger and \/docs\/public-ledger: /,
  );
  assert.match(errors[0], /description/);
});

test("repeated titles fail and name both pages and the field", () => {
  const pages = new Map([
    [
      "/ledger",
      pageHtml({
        title: "Same  title &amp; words",
        description: "Ledger description.",
        canonical: `${SITE_URL}/ledger`,
      }),
    ],
    [
      "/trust",
      pageHtml({
        title: "Same title & words",
        description: "Trust description.",
        canonical: `${SITE_URL}/trust`,
      }),
    ],
  ]);

  const errors = validatePageMetadata(pages, {
    routes: [...pages.keys()],
    siteUrl: SITE_URL,
  });

  assert.equal(errors.length, 1);
  assert.match(errors[0], /^duplicate title on \/ledger and \/trust: /);
  assert.match(errors[0], /title/);
});

test("an empty description fails", () => {
  const pages = new Map([
    [
      "/",
      pageHtml({
        title: "Ledgerful",
        description: "   \n\t  ",
        canonical: `${SITE_URL}/`,
      }),
    ],
  ]);

  const errors = validatePageMetadata(pages, {
    routes: ["/"],
    siteUrl: SITE_URL,
  });

  assert.deepEqual(errors, ["/: description is empty"]);
});

test("missing tags and empty titles fail with field messages", () => {
  const pages = new Map([
    [
      "/missing-title",
      pageHtml({
        description: "A description.",
        canonical: `${SITE_URL}/missing-title`,
      }),
    ],
    [
      "/empty-title",
      pageHtml({
        title: "   ",
        description: "Another description.",
        canonical: `${SITE_URL}/empty-title`,
      }),
    ],
    [
      "/missing-description",
      pageHtml({
        title: "A title",
        canonical: `${SITE_URL}/missing-description`,
      }),
    ],
    [
      "/missing-canonical",
      pageHtml({
        title: "Another title",
        description: "Third description.",
      }),
    ],
  ]);

  const errors = validatePageMetadata(pages, {
    routes: [...pages.keys()],
    siteUrl: SITE_URL,
  });

  assert.deepEqual(errors, [
    "/missing-title: title is missing",
    "/empty-title: title is empty",
    "/missing-description: description is missing",
    "/missing-canonical: canonical link is missing",
  ]);
});

test("two canonical links fail", () => {
  const pages = new Map([
    [
      "/product",
      pageHtml({
        title: "What Ledgerful does, by task",
        description: "Find the guide for the task you have.",
        canonical: [`${SITE_URL}/product`, `${SITE_URL}/product`],
      }),
    ],
  ]);

  const errors = validatePageMetadata(pages, {
    routes: ["/product"],
    siteUrl: SITE_URL,
  });

  assert.deepEqual(errors, [
    "/product: expected one canonical link, found 2",
  ]);
});

test("a canonical link to another page fails", () => {
  const pages = new Map([
    [
      "/product",
      pageHtml({
        title: "What Ledgerful does, by task",
        description: "Find the guide for the task you have.",
        canonical: `${SITE_URL}/trust`,
      }),
    ],
  ]);

  const errors = validatePageMetadata(pages, {
    routes: ["/product"],
    siteUrl: SITE_URL,
  });

  assert.equal(errors.length, 1);
  assert.match(errors[0], /^\/product: canonical link points to /);
  assert.match(errors[0], /https:\/\/www\.ledgerful\.dev\/trust/);
  assert.match(errors[0], /https:\/\/www\.ledgerful\.dev\/product/);
});

test("a missing page fails and names the route", () => {
  const pages = new Map([
    [
      "/",
      pageHtml({
        title: "Ledgerful",
        description: "Review Git changes on your machine.",
        canonical: `${SITE_URL}/`,
      }),
    ],
  ]);

  const errors = validatePageMetadata(pages, {
    routes: ["/", "/missing"],
    siteUrl: SITE_URL,
  });

  assert.deepEqual(errors, [
    "missing page /missing: no HTML found in build output",
  ]);
});

test("the real source keeps the ledger and security description pairs distinct", async () => {
  assert.deepEqual(await validateSourcePageDescriptions(repoRoot), []);

  const descriptions = await readSourcePageDescriptions(repoRoot);
  assert.notEqual(
    descriptions.get("/ledger"),
    descriptions.get("/docs/public-ledger"),
  );
  assert.notEqual(
    descriptions.get("/trust"),
    descriptions.get("/docs/security"),
  );

  for (const [first, second] of [
    ["/ledger", "/docs/public-ledger"],
    ["/trust", "/docs/security"],
  ]) {
    const shared = new Map(descriptions);
    shared.set(second, shared.get(first));
    const errors = findDuplicateFieldErrors(shared, "description");
    assert.ok(
      errors.some(
        (error) =>
          error.startsWith("duplicate description on ") &&
          error.includes(first) &&
          error.includes(second),
      ),
      `expected duplicate description error for ${first} and ${second}, got:\n${errors.join("\n")}`,
    );
  }
});
