import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  DESCRIPTION_LIMIT,
  TITLE_LIMIT,
  checkBuiltPageMetadata,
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
        title: "Guides by task | Ledgerful",
        description: "Find the guide for the task you have.",
        canonical: `${SITE_URL}/product`,
      }),
    ],
    [
      "/docs/security",
      pageHtml({
        title: "Security architecture | Ledgerful",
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
        title: "Public ledger entries | Ledgerful",
        description: "Check ledger entries &amp; signatures",
        canonical: `${SITE_URL}/ledger`,
      }),
    ],
    [
      "/docs/public-ledger",
      pageHtml({
        title: "How to check the public ledger | Ledgerful",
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
        title: "Same  title &amp; words | Ledgerful",
        description: "Ledger description.",
        canonical: `${SITE_URL}/ledger`,
      }),
    ],
    [
      "/trust",
      pageHtml({
        title: "Same title & words | Ledgerful",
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
        title: "Ledgerful: review Git changes",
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
        title: "A title | Ledgerful",
        canonical: `${SITE_URL}/missing-description`,
      }),
    ],
    [
      "/missing-canonical",
      pageHtml({
        title: "Another title | Ledgerful",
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
        title: "Guides by task | Ledgerful",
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
        title: "Guides by task | Ledgerful",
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

test("a canonical link with an extra trailing slash fails, and the home page passes either way", () => {
  const page = (route, canonical) =>
    pageHtml({ title: route === "/" ? "Ledgerful: a page" : "A page | Ledgerful", description: "A description.", canonical });
  const errorsFor = (route, canonical) =>
    validatePageMetadata(new Map([[route, page(route, canonical)]]), {
      routes: [route],
      siteUrl: SITE_URL,
    });

  assert.equal(errorsFor("/trust", `${SITE_URL}/trust/`).length, 1);
  assert.deepEqual(errorsFor("/trust", `${SITE_URL}/trust`), []);
  assert.deepEqual(errorsFor("/", SITE_URL), []);
  assert.deepEqual(errorsFor("/", `${SITE_URL}/`), []);
});

test("metadata tags outside the page head fail", () => {
  const html = pageHtml({
    body: `<title>A page | Ledgerful</title><meta name="description" content="A description."><link rel="canonical" href="${SITE_URL}/trust">`,
  });

  assert.deepEqual(
    validatePageMetadata(new Map([["/trust", html]]), {
      routes: ["/trust"],
      siteUrl: SITE_URL,
    }),
    [
      "/trust: title is outside the page head",
      "/trust: description is outside the page head",
      "/trust: canonical link is outside the page head",
    ],
  );
});

test("a missing page fails and names the route", () => {
  const pages = new Map([
    [
      "/",
      pageHtml({
        title: "Ledgerful: review Git changes",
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

test("titles follow one pattern and titles and descriptions have length limits", () => {
  const errorsFor = (route, title, description = "A description.") =>
    validatePageMetadata(
      new Map([[route, pageHtml({ title, description, canonical: `${SITE_URL}${route}` })]]),
      { routes: [route], siteUrl: SITE_URL },
    );
  const suffix = " | Ledgerful";
  const longest = "t".repeat(TITLE_LIMIT - suffix.length);

  assert.deepEqual(errorsFor("/", "Ledgerful: review Git changes on your machine"), []);
  assert.deepEqual(errorsFor("/trust", `${longest}${suffix}`), []);
  assert.deepEqual(errorsFor("/trust", "Trust", "d".repeat(DESCRIPTION_LIMIT)), [
    '/trust: title must end with " | Ledgerful", once',
  ]);
  assert.deepEqual(errorsFor("/trust", `Trust${suffix}${suffix}`), [
    '/trust: title must end with " | Ledgerful", once',
  ]);
  assert.deepEqual(errorsFor("/", `Home${suffix}`), ['/: title must start with "Ledgerful: "']);
  assert.deepEqual(errorsFor("/trust", `t${longest}${suffix}`), [
    `/trust: title is ${TITLE_LIMIT + 1} characters, limit ${TITLE_LIMIT}`,
  ]);
  assert.deepEqual(errorsFor("/trust", `Trust${suffix}`, "d".repeat(DESCRIPTION_LIMIT + 1)), [
    `/trust: description is ${DESCRIPTION_LIMIT + 1} characters, limit ${DESCRIPTION_LIMIT}`,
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

async function withBuiltPages(files, run) {
  const root = await mkdtemp(path.join(tmpdir(), "page-metadata-"));
  try {
    for (const [name, html] of Object.entries(files)) {
      const file = path.join(root, ".next", "server", "app", name);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, html);
    }
    return await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

function builtFiles() {
  const pages = validPages();
  return {
    "index.html": pages.get("/"),
    "product.html": pages.get("/product"),
    "docs/security/index.html": pages.get("/docs/security"),
  };
}

const builtRoutes = ["/", "/product", "/docs/security"];

test("built pages are found by route and checked", async () => {
  const result = await withBuiltPages(builtFiles(), (root) =>
    checkBuiltPageMetadata(root, {
      indexableRoutes: builtRoutes,
      siteUrl: SITE_URL,
    }),
  );
  assert.deepEqual(result, { checked: 3, errors: [] });

  const files = builtFiles();
  delete files["product.html"];
  const missing = await withBuiltPages(files, (root) =>
    checkBuiltPageMetadata(root, {
      indexableRoutes: builtRoutes,
      siteUrl: SITE_URL,
    }),
  );
  assert.deepEqual(missing.errors, [
    "missing page /product: no HTML found in build output",
  ]);
});

test("an empty route list or an empty build never passes", async () => {
  const noRoutes = await withBuiltPages(builtFiles(), (root) =>
    checkBuiltPageMetadata(root, { indexableRoutes: [], siteUrl: SITE_URL }),
  );
  assert.deepEqual(noRoutes, {
    checked: 0,
    errors: ["the list of indexable routes is empty"],
  });

  const noBuild = await withBuiltPages({}, (root) =>
    checkBuiltPageMetadata(root, {
      indexableRoutes: builtRoutes,
      siteUrl: SITE_URL,
    }),
  );
  assert.equal(noBuild.checked, 0);
  assert.match(noBuild.errors[0], /no built pages found/);
});

test("a build made for another site address names that as the cause", async () => {
  const result = await withBuiltPages(builtFiles(), (root) =>
    checkBuiltPageMetadata(root, {
      indexableRoutes: builtRoutes,
      siteUrl: "http://127.0.0.1:4180",
    }),
  );
  assert.equal(result.errors.length, 4);
  assert.match(
    result.errors[0],
    /built for https:\/\/www\.ledgerful\.dev, but this check expects http:\/\/127\.0\.0\.1:4180/,
  );
});

test("the truth checks run the page metadata check", async () => {
  const { scripts } = JSON.parse(
    await readFile(path.join(repoRoot, "package.json"), "utf8"),
  );
  assert.equal(
    scripts["check:page-metadata"],
    "node scripts/check-page-metadata.mjs",
  );
  assert.ok(
    scripts["check:truth"]
      .split(" && ")
      .includes("npm run check:page-metadata"),
  );
});
