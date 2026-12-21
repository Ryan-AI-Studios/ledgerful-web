import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import {
  TEST_APPROVAL,
  TEST_SENTINEL,
  makeTestArticle,
  testArticle,
} from "./fixtures/engineering/test-articles.mjs";
import {
  checkBuildOutput,
  checkEngineeringState,
  engineeringSitemapPaths,
  extractHrefs,
  findEngineeringLinks,
  findSitemapXml,
  hasBuildOutput,
  normalizeManifestPath,
  runEngineeringStateCheck,
} from "../scripts/check-engineering-state.mjs";

const require = createRequire(import.meta.url);
const React = require("react");
const ReactDOMServer = require("react-dom/server");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE_URL = "https://www.ledgerful.dev";

function createTsLoader() {
  const cache = new Map();
  function resolveTs(basePath) {
    const candidates = [
      basePath,
      `${basePath}.ts`,
      `${basePath}.tsx`,
      path.join(basePath, "index.ts"),
      path.join(basePath, "index.tsx"),
    ];
    for (const candidate of candidates) {
      if (existsSync(candidate)) return candidate;
    }
    throw new Error(`Cannot resolve TypeScript module: ${basePath}`);
  }
  function load(filePath) {
    const resolved = resolveTs(filePath);
    if (cache.has(resolved)) return cache.get(resolved).exports;
    const source = readFileSync(resolved, "utf8");
    const compiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText;
    const mod = { exports: {} };
    cache.set(resolved, mod);
    const localRequire = (specifier) => {
      if (specifier.startsWith(".")) {
        return load(path.resolve(path.dirname(resolved), specifier));
      }
      if (specifier.startsWith("@/")) {
        return load(path.join(root, "src", specifier.slice(2)));
      }
      if (specifier === "next/link") {
        return {
          __esModule: true,
          default: function Link({ href, children, ...rest }) {
            return React.createElement("a", { href, ...rest }, children);
          },
        };
      }
      return require(specifier);
    };
    new Function("require", "module", "exports", compiled)(
      localRequire,
      mod,
      mod.exports,
    );
    return mod.exports;
  }
  return (relativePath) => load(path.join(root, relativePath));
}

const loadTs = createTsLoader();
const {
  engineeringArticles,
  publishedEngineeringArticles,
  validateEngineeringArticles,
} = loadTs("src/lib/content/engineering.ts");
const { renderEngineeringFeed } = loadTs(
  "src/lib/content/engineering-feed.ts",
);
const { EngineeringArticleView, EngineeringIndexView } = loadTs(
  "src/components/engineering-views.tsx",
);

function render(Component, props) {
  return ReactDOMServer.renderToStaticMarkup(
    React.createElement(Component, props),
  );
}

function clone(value) {
  return structuredClone(value);
}

function makeVariant(slug, published, overrides = {}) {
  const body =
    overrides.body ??
    testArticle.body.map((block) =>
      block.type === "heading"
        ? {
            ...block,
            anchor: `${slug}-${block.anchor}`,
            text: `${slug} ${block.text}`,
          }
        : block,
    );
  return makeTestArticle({
    slug,
    title: `Test input article ${slug}`,
    summary: `Test input summary for ${slug}.`,
    published,
    revised: undefined,
    evidence: [
      { label: `Evidence for ${slug}`, url: `https://example.com/${slug}` },
    ],
    relatedGuides: ["/docs/change-review"],
    corrections: [],
    body,
    ...overrides,
    approval:
      overrides.approval === undefined
        ? { ...TEST_APPROVAL }
        : overrides.approval,
  });
}

function assertValidationError(articles, slug, fieldPattern) {
  assert.throws(
    () => validateEngineeringArticles(articles),
    (error) => {
      assert.ok(error instanceof Error);
      assert.ok(
        error.message.includes(slug),
        `expected error to name slug ${slug}: ${error.message}`,
      );
      assert.match(error.message, fieldPattern);
      return true;
    },
  );
}

function walkTextFiles(directory, results = []) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) walkTextFiles(full, results);
    else if (entry.isFile()) results.push(full);
  }
  return results;
}

function decodeXmlEntities(value) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, decimal) =>
      String.fromCodePoint(Number.parseInt(decimal, 10)),
    )
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function parseRss(xml) {
  assert.match(xml, /^<\?xml version="1\.0" encoding="utf-8"\?>\n/);
  const rssOpen = /^<rss([^>]*)>$/m.exec(xml);
  assert.ok(rssOpen, "RSS root element missing");
  const rssAttrs = Object.fromEntries(
    [...rssOpen[1].matchAll(/([A-Za-z_:][\w:.-]*)="([^"]*)"/g)].map(
      (match) => [match[1], decodeXmlEntities(match[2])],
    ),
  );
  const channelMatch = /<channel>([\s\S]*?)<\/channel>/.exec(xml);
  assert.ok(channelMatch, "RSS channel missing");
  const channelXml = channelMatch[1];
  const atomLinkMatch = /<atom:link\s+([^>]*)\/>/.exec(channelXml);
  assert.ok(atomLinkMatch, "RSS self link missing");
  const atomLinkAttrs = Object.fromEntries(
    [...atomLinkMatch[1].matchAll(/([A-Za-z_:][\w:.-]*)="([^"]*)"/g)].map(
      (match) => [match[1], decodeXmlEntities(match[2])],
    ),
  );
  const channelWithoutItems = channelXml.replace(/<item>[\s\S]*?<\/item>/g, "");
  function channelField(tag) {
    const match = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(
      channelWithoutItems,
    );
    return match ? decodeXmlEntities(match[1]) : "";
  }
  const items = [...channelXml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(
    (match) => {
      const itemXml = match[1];
      function field(tag) {
        const fieldMatch = new RegExp(
          `<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`,
        ).exec(itemXml);
        return fieldMatch ? decodeXmlEntities(fieldMatch[1]) : "";
      }
      const guidOpen = /<guid([^>]*)>/.exec(itemXml);
      const guidAttrs = guidOpen
        ? Object.fromEntries(
            [...guidOpen[1].matchAll(/([A-Za-z_:][\w:.-]*)="([^"]*)"/g)].map(
              (attrMatch) => [
                attrMatch[1].toLowerCase(),
                decodeXmlEntities(attrMatch[2]),
              ],
            ),
          )
        : {};
      return {
        title: field("title"),
        link: field("link"),
        guid: field("guid"),
        guidIsPermalink: guidAttrs.ispermalink,
        description: field("description"),
        pubDate: field("pubDate"),
      };
    },
  );
  return {
    rssAttrs,
    atomLinkAttrs,
    channelTitle: channelField("title"),
    channelLink: channelField("link"),
    channelDescription: channelField("description"),
    items,
  };
}

test("shipped engineering list is empty and the test sentinel stays out of src", () => {
  assert.deepEqual(engineeringArticles, []);
  assert.equal(validateEngineeringArticles(engineeringArticles), undefined);
  assert.deepEqual(publishedEngineeringArticles(engineeringArticles), []);
  for (const file of walkTextFiles(path.join(root, "src"))) {
    const source = readFileSync(file, "utf8");
    assert.ok(
      !source.includes(TEST_SENTINEL),
      `${path.relative(root, file)} contains the test sentinel`,
    );
  }
});

test("zero, one, updated and several articles select deterministically", () => {
  assert.deepEqual(publishedEngineeringArticles([]), []);

  const one = publishedEngineeringArticles([testArticle]);
  assert.equal(one.length, 1);
  assert.equal(one[0].slug, testArticle.slug);
  assert.notEqual(one, testArticle, "selector returns a new array");

  const revised = makeTestArticle({
    revised: "2026-12-20",
    corrections: [
      { date: "2026-12-18", text: "Test correction on publication day." },
      { date: "2026-12-20", text: "Test correction after revision." },
    ],
  });
  assert.deepEqual(publishedEngineeringArticles([revised]).map((a) => a.slug), [
    revised.slug,
  ]);

  const older = makeVariant("zeta-older", "2026-12-10");
  const newerB = makeVariant("beta-newer", "2026-12-18");
  const newerA = makeVariant("alpha-newer", "2026-12-18");
  const middle = makeVariant("middle", "2026-12-12");
  const ordered = publishedEngineeringArticles([older, newerB, middle, newerA]);
  assert.deepEqual(
    ordered.map((article) => article.slug),
    ["alpha-newer", "beta-newer", "middle", "zeta-older"],
  );
  assert.equal(ordered.length, 4);
});

test("validation rejects each malformed article with its slug and field", () => {
  const valid = () => clone(testArticle);

  const duplicateSlug = makeVariant("other-slug", "2026-12-18");
  assertValidationError(
    [valid(), { ...duplicateSlug, slug: testArticle.slug }],
    testArticle.slug,
    /slug/,
  );

  const duplicateTitle = makeVariant("other-title", "2026-12-18");
  assertValidationError(
    [valid(), { ...duplicateTitle, title: testArticle.title }],
    duplicateTitle.slug,
    /title/,
  );

  const duplicateAnchor = valid();
  const headingIndex = duplicateAnchor.body.findIndex(
    (block) => block.type === "heading",
  );
  const secondHeadingIndex = duplicateAnchor.body.findIndex(
    (block, index) => index > headingIndex && block.type === "heading",
  );
  duplicateAnchor.body[secondHeadingIndex].anchor =
    duplicateAnchor.body[headingIndex].anchor;
  assertValidationError([duplicateAnchor], testArticle.slug, /anchor/);

  const crossArticleAnchor = makeVariant("cross-anchor", "2026-12-18");
  crossArticleAnchor.body[headingIndex].anchor =
    testArticle.body[headingIndex].anchor;
  // Each article is its own page, so two articles may share an anchor.
  assert.doesNotThrow(() =>
    validateEngineeringArticles([valid(), crossArticleAnchor]),
  );

  for (const anchor of [
    "evidence",
    "related-guides",
    "corrections",
    testArticle.slug,
    "Not An Anchor",
  ]) {
    const badAnchor = valid();
    badAnchor.body[headingIndex].anchor = anchor;
    assertValidationError([badAnchor], testArticle.slug, /anchor/);
  }

  for (const [block, field] of [
    [{ type: "list", items: [] }, /items/],
    [{ type: "list", items: ["Text", " "] }, /items/],
    [{ type: "code", code: "" }, /code/],
    [{ type: "table", caption: "T", columns: [], rows: [[]] }, /columns/],
    [{ type: "table", caption: "T", columns: ["A", "B"], rows: [] }, /rows/],
    [{ type: "table", caption: "T", columns: ["A", "B"], rows: [["1"]] }, /rows/],
  ]) {
    assertValidationError(
      [makeTestArticle({ body: [block] })],
      testArticle.slug,
      field,
    );
  }

  assertValidationError(
    [makeTestArticle({ slug: "Not_A_Slug" })],
    "Not_A_Slug",
    /slug/,
  );
  assertValidationError(
    [makeTestArticle({ published: "2026-02-30" })],
    testArticle.slug,
    /published/,
  );
  assertValidationError(
    [makeTestArticle({ revised: "2026-13-01" })],
    testArticle.slug,
    /revised/,
  );
  assertValidationError(
    [makeTestArticle({ published: "2026-12-18", revised: "2026-12-17" })],
    testArticle.slug,
    /revised/,
  );
  assertValidationError(
    [
      makeTestArticle({
        published: "2026-12-18",
        corrections: [{ date: "2026-12-17", text: "Earlier correction" }],
      }),
    ],
    testArticle.slug,
    /corrections\[0\]\.date/,
  );
  assertValidationError(
    [
      makeTestArticle({
        corrections: [{ date: "2026-12-19", text: "" }],
      }),
    ],
    testArticle.slug,
    /corrections\[0\]\.text/,
  );

  const missingApproval = valid();
  delete missingApproval.approval;
  assertValidationError([missingApproval], testArticle.slug, /approval/);
  assertValidationError(
    [makeTestArticle({ approval: { ...TEST_APPROVAL, reviewer: "" } })],
    testArticle.slug,
    /approval\.reviewer/,
  );
  assertValidationError(
    [makeTestArticle({ approval: { ...TEST_APPROVAL, date: "2026-02-29" } })],
    testArticle.slug,
    /approval\.date/,
  );
  assertValidationError(
    [makeTestArticle({ approval: { ...TEST_APPROVAL, commit: "abc123" } })],
    testArticle.slug,
    /approval\.commit/,
  );
  assertValidationError(
    [makeTestArticle({ approval: { ...TEST_APPROVAL, commit: "G".repeat(40) } })],
    testArticle.slug,
    /approval\.commit/,
  );

  assertValidationError(
    [makeTestArticle({ evidence: [] })],
    testArticle.slug,
    /evidence/,
  );
  assertValidationError(
    [
      makeTestArticle({
        evidence: [{ label: "Insecure", url: "http://example.com/evidence" }],
      }),
    ],
    testArticle.slug,
    /evidence\[0\]\.url/,
  );
  assertValidationError(
    [
      makeTestArticle({
        evidence: [{ label: "Script", url: "javascript:alert(1)" }],
      }),
    ],
    testArticle.slug,
    /evidence\[0\]\.url/,
  );
  assertValidationError(
    [
      makeTestArticle({
        evidence: [{ label: "Schemeless", url: "https:example.com/evidence" }],
      }),
    ],
    testArticle.slug,
    /evidence\[0\]\.url/,
  );
  assertValidationError(
    [makeTestArticle({ relatedGuides: ["/not-a-real-guide"] })],
    testArticle.slug,
    /relatedGuides\[0\]/,
  );

  const missingAlt = valid();
  const figure = missingAlt.body.find((block) => block.type === "figure");
  figure.alt = "   ";
  assertValidationError([missingAlt], testArticle.slug, /alt/);

  assertValidationError(
    [makeTestArticle({ body: [] })],
    testArticle.slug,
    /body/,
  );
});

test("every validation rule rejects its own malformed input", () => {
  const slug = testArticle.slug;
  const article = (overrides) => [makeTestArticle(overrides)];
  const body = (block) => article({ body: [block] });
  const figure = {
    type: "figure",
    src: "/evidence/test.png",
    alt: "Test alternative",
    width: 10,
    height: 10,
    caption: "Test caption",
  };
  const table = { type: "table", caption: "T", columns: ["A", "B"], rows: [["1", "2"]] };
  assert.doesNotThrow(() => validateEngineeringArticles(body(figure)));
  assert.doesNotThrow(() => validateEngineeringArticles(body(table)));

  assert.throws(() => validateEngineeringArticles(null), /list must be an array/);
  assert.throws(() => validateEngineeringArticles([null]), /"#0": slug article must be an object/);

  for (const [articles, message] of [
    [article({ title: " " }), "title is missing"],
    [article({ summary: " " }), "summary is missing"],
    [article({ author: " " }), "author is missing"],
    [article({ disclosure: " " }), "disclosure is missing"],
    [article({ corrections: "none" }), "corrections must be an array"],
    [article({ corrections: [null] }), "corrections[0] must be an object"],
    [
      article({ corrections: [{ date: "2026-12-32", text: "T" }] }),
      "corrections[0].date must be a real calendar date",
    ],
    [article({ evidence: [null] }), "evidence[0] must be an object"],
    [
      article({ evidence: [{ label: " ", url: "https://example.com/" }] }),
      "evidence[0].label is missing",
    ],
    [article({ relatedGuides: "/trust" }), "relatedGuides must be an array"],
    [article({ body: "text" }), "body must not be empty"],
    [body(null), "body[0] must be an object"],
    [body({ type: "heading", anchor: "", text: "T" }), "body[0].anchor is missing"],
    [body({ type: "heading", anchor: "a", text: " " }), "body[0].text is missing"],
    [body({ type: "paragraph", text: " " }), "body[0].text is missing"],
    [body({ type: "list", items: "T" }), "body[0].items must be an array"],
    [
      body({ type: "code", code: "a", caption: " " }),
      "body[0].caption must hold text when it is given",
    ],
    [body({ ...table, caption: " " }), "body[0].caption is missing"],
    [body({ ...table, columns: "AB" }), "body[0].columns must be an array"],
    [body({ ...table, columns: ["A", " "] }), "body[0].columns must name every column"],
    [body({ ...table, rows: "12" }), "body[0].rows must be an array"],
    [body({ ...table, rows: ["12"] }), "body[0].rows must have one cell for each column"],
    [body({ ...figure, width: 0 }), "body[0].width must be a positive number"],
    [body({ ...figure, width: Infinity }), "body[0].width must be a positive number"],
    [body({ ...figure, height: "10" }), "body[0].height must be a positive number"],
    [body({ ...figure, caption: " " }), "body[0].caption is missing"],
    ...[
      "",
      "javascript:alert(1)",
      "http://example.com/a.png",
      "https://example.com/a.png",
      "//example.com/a.png",
      "/evidence/../a.png",
    ].map((src) => [body({ ...figure, src }), "body[0].src must be a path on this site"]),
    [body({ type: "video" }), "body[0].type is not a known block type"],
  ]) {
    assert.throws(
      () => validateEngineeringArticles(articles),
      (error) => {
        assert.ok(
          error.message.startsWith(`engineering article "${slug}": ${message}`),
          `expected "${message}", got "${error.message}"`,
        );
        return true;
      },
    );
  }

  for (const reserved of [
    "evidence",
    "related-guides",
    "corrections",
    "engineering-reports",
    "published-reports",
  ]) {
    assertValidationError(article({ slug: reserved }), reserved, /slug is used by the page/);
  }
});

function escapingArticle() {
  return makeTestArticle({
    title: 'A & B <tag> "double" \'single\' \u0001',
    summary: 'One & Two <three> "four" \'five\' \u0007',
  });
}

test("RSS writer escapes text, control characters, and produces stable RSS 2.0", () => {
  const xml = renderEngineeringFeed([testArticle], { siteUrl: SITE_URL });
  const parsed = parseRss(xml);
  assert.equal(parsed.rssAttrs.version, "2.0");
  assert.equal(parsed.rssAttrs["xmlns:atom"], "http://www.w3.org/2005/Atom");
  assert.equal(parsed.channelTitle, "Ledgerful engineering reports");
  assert.equal(parsed.channelLink, `${SITE_URL}/engineering`);
  assert.ok(parsed.channelDescription.length > 0);
  assert.equal(parsed.atomLinkAttrs.href, `${SITE_URL}/engineering/feed.xml`);
  assert.equal(parsed.atomLinkAttrs.rel, "self");
  assert.equal(parsed.atomLinkAttrs.type, "application/rss+xml");

  assert.equal(parsed.items.length, 1);
  const expectedLink = `${SITE_URL}/engineering/${testArticle.slug}`;
  assert.equal(parsed.items[0].title, testArticle.title);
  assert.equal(parsed.items[0].link, expectedLink);
  assert.equal(parsed.items[0].guid, expectedLink);
  assert.equal(parsed.items[0].guidIsPermalink, "true");
  assert.equal(parsed.items[0].description, testArticle.summary);
  assert.equal(
    parsed.items[0].pubDate,
    new Date(Date.UTC(2026, 11, 18)).toUTCString(),
  );
  assert.match(
    parsed.items[0].pubDate,
    /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/,
  );

  const again = renderEngineeringFeed([testArticle], { siteUrl: SITE_URL });
  assert.equal(again, xml);
  const slash = renderEngineeringFeed([testArticle], {
    siteUrl: `${SITE_URL}/`,
  });
  assert.equal(slash, xml);

  const revised = { ...clone(testArticle), revised: "2026-12-25" };
  const revisedGuid = parseRss(
    renderEngineeringFeed([revised], { siteUrl: SITE_URL }),
  ).items[0].guid;
  assert.equal(revisedGuid, expectedLink, "GUID stays stable across revisions");

  const other = makeVariant("another-article", "2026-12-10");
  const several = renderEngineeringFeed([testArticle, other], {
    siteUrl: SITE_URL,
  });
  const parsedSeveral = parseRss(several);
  assert.deepEqual(
    parsedSeveral.items.map((item) => item.guid),
    [
      `${SITE_URL}/engineering/${testArticle.slug}`,
      `${SITE_URL}/engineering/${other.slug}`,
    ],
  );

  const escapedXml = renderEngineeringFeed([escapingArticle()], {
    siteUrl: SITE_URL,
  });
  assert.ok(
    escapedXml.includes(
      "A &amp; B &lt;tag&gt; &quot;double&quot; &apos;single&apos; </title>",
    ),
  );
  assert.ok(
    escapedXml.includes(
      "One &amp; Two &lt;three&gt; &quot;four&quot; &apos;five&apos; </description>",
    ),
  );
  assert.ok(!escapedXml.includes("\u0001"));
  assert.ok(!escapedXml.includes("\u0007"));
  // XML 1.0 forbids these characters even as numeric references.
  assert.doesNotMatch(escapedXml, /&#/);
  const forbidden = parseRss(
    renderEngineeringFeed(
      [makeTestArticle({ title: "Kept \uFFFE\uD800\u000Btext \u{1F600}" })],
      { siteUrl: SITE_URL },
    ),
  );
  assert.equal(forbidden.items[0].title, "Kept text \u{1F600}");
  assert.ok(!escapedXml.includes("<tag>"));
  assert.ok(!escapedXml.includes("<three>"));

  const emptyXml = renderEngineeringFeed([], { siteUrl: SITE_URL });
  assert.equal(parseRss(emptyXml).items.length, 0);
});

test("index and article views render accessible headings, anchors, tables and figures", () => {
  const first = makeVariant("alpha-view", "2026-12-18");
  const second = makeVariant("beta-view", "2026-12-12");
  const indexHtml = render(EngineeringIndexView, {
    articles: [first, second],
  });
  assert.equal((indexHtml.match(/<h1\b/g) ?? []).length, 1);
  assert.match(indexHtml, /<h1 id="engineering-reports">Engineering reports<\/h1>/);
  assert.match(indexHtml, /<h2 id="published-reports">Published reports<\/h2>/);
  for (const article of [first, second]) {
    assert.ok(
      indexHtml.includes(`<h3 id="${article.slug}" class="doc-subhead">`),
      `index heading anchor missing for ${article.slug}`,
    );
    assert.ok(
      indexHtml.includes(`href="/engineering/${article.slug}"`),
      `index link missing for ${article.slug}`,
    );
    assert.ok(indexHtml.includes(article.title));
  }
  assert.ok(indexHtml.indexOf(first.title) < indexHtml.indexOf(second.title));
  assert.doesNotMatch(indexHtml, /<script\b/i);
  assert.doesNotMatch(indexHtml, /\sstyle="/i);

  const emptyIndex = render(EngineeringIndexView, { articles: [] });
  assert.equal((emptyIndex.match(/<h1\b/g) ?? []).length, 1);
  assert.ok(!emptyIndex.includes("/engineering/"));

  const articleHtml = render(EngineeringArticleView, { article: testArticle });
  assert.equal((articleHtml.match(/<h1\b/g) ?? []).length, 1);
  assert.match(
    articleHtml,
    /<h1 id="test-article-one">Test input: reproducible change review &amp; evidence<\/h1>/,
  );
  assert.ok(!articleHtml.includes("<markup>"));
  assert.ok(articleHtml.includes("&lt;markup&gt;"));

  assert.match(
    articleHtml,
    /<h2 id="test-heading-one" class="doc-subhead">Test heading one <a href="#test-heading-one"[^>]*>#<\/a><\/h2>/,
  );
  assert.match(articleHtml, /<h2 id="test-heading-two" class="doc-subhead">/);
  assert.match(articleHtml, /<h2 id="evidence" class="doc-subhead">/);
  assert.match(articleHtml, /<h2 id="related-guides" class="doc-subhead">/);
  assert.match(articleHtml, /<h2 id="corrections" class="doc-subhead">/);

  const disclosureIndex = articleHtml.indexOf("Test input disclosure");
  const bodyHeadingIndex = articleHtml.indexOf('id="test-heading-one"');
  const bodyParagraphIndex = articleHtml.indexOf("Test paragraph containing");
  const tableIndex = articleHtml.indexOf('class="table-scroll-wrapper"');
  const figureIndex = articleHtml.indexOf('class="evidence-frame"');
  assert.ok(disclosureIndex > 0);
  assert.ok(disclosureIndex < bodyHeadingIndex);
  assert.ok(disclosureIndex < bodyParagraphIndex);
  assert.ok(disclosureIndex < tableIndex);
  assert.ok(disclosureIndex < figureIndex);
  assert.match(articleHtml, /class="disclosure-notice"/);

  const tableWrapper = /<div[^>]*class="table-scroll-wrapper"[^>]*>/.exec(
    articleHtml,
  )?.[0];
  assert.ok(tableWrapper, "table scroll wrapper missing");
  assert.match(tableWrapper, /role="region"/);
  assert.match(tableWrapper, /tabindex="0"/i);
  assert.match(tableWrapper, /aria-label="Test table caption, horizontally scrollable"/);
  assert.match(
    articleHtml,
    /<table class="trust-table"><caption class="doc-caption">Test table caption<\/caption>/,
  );
  assert.ok(articleHtml.includes('<th scope="col">Column A</th>'));
  assert.ok(articleHtml.includes("<td>Row two B</td>"));

  const codeWrapper = /<div[^>]*class="web-code-frame"[^>]*>/.exec(articleHtml)?.[0];
  assert.ok(codeWrapper, "code frame missing");
  assert.match(codeWrapper, /role="region"/);
  assert.match(codeWrapper, /tabindex="0"/i);
  assert.match(codeWrapper, /aria-label="Test code caption"/);
  assert.ok(
    articleHtml.includes(
      "ledgerful demo --keep &amp;&amp; echo &quot;&lt;test&gt;&quot;",
    ),
  );
  const regions = articleHtml.match(/<div[^>]*role="region"[^>]*>/g) ?? [];
  assert.equal(regions.length, 2);
  for (const region of regions) {
    assert.match(region, /tabindex="0"/i);
    assert.match(region, /aria-label="[^"]+"/);
  }

  const figureTag = /<figure[^>]*class="evidence-frame"[^>]*>/.exec(articleHtml)?.[0];
  assert.ok(figureTag, "evidence frame missing");
  const imageTag = /<img[^>]*>/.exec(articleHtml)?.[0];
  assert.ok(imageTag, "figure image missing");
  assert.match(imageTag, /alt="Test figure alternative text"/);
  assert.match(imageTag, /width="1200"/);
  assert.match(imageTag, /height="630"/);
  assert.match(articleHtml, /<figcaption[^>]*>.*Test figure caption.*<\/figcaption>/);

  const closingIndex = articleHtml.indexOf("Test closing paragraph.");
  const evidenceIndex = articleHtml.indexOf('id="evidence"');
  const relatedIndex = articleHtml.indexOf('id="related-guides"');
  const correctionsIndex = articleHtml.indexOf('id="corrections"');
  assert.ok(closingIndex > 0);
  assert.ok(closingIndex < evidenceIndex);
  assert.ok(evidenceIndex < relatedIndex);
  assert.ok(relatedIndex < correctionsIndex);
  assert.ok(
    articleHtml.includes(
      'href="https://example.com/evidence?x=1&amp;y=2"',
    ),
  );
  assert.ok(articleHtml.includes('href="/docs/change-review"'));
  assert.ok(articleHtml.includes('href="/trust"'));
  assert.ok(articleHtml.includes("2026-12-19"));
  assert.ok(articleHtml.includes("Test correction: clarified a synthetic detail."));
  assert.ok(articleHtml.includes("TEST FIXTURE reviewer (not a real approval)"));
  assert.ok(articleHtml.includes(TEST_APPROVAL.commit));

  assert.doesNotMatch(articleHtml, /<script\b/i);
  assert.doesNotMatch(articleHtml, /\sstyle="/i);
});

function zeroState(overrides = {}) {
  return {
    articles: [],
    manifestPaths: normalizeManifestPaths([
      "/page",
      "/docs/page",
      "/changelog/feed.xml/route",
    ]),
    pages: new Map([
      ["/", '<html><a href="/docs">Docs</a></html>'],
      ["/changelog", '<link rel="alternate" href="/changelog/feed.xml">'],
    ]),
    sitemapXml: `<urlset><url><loc>${SITE_URL}/</loc></url><url><loc>${SITE_URL}/docs</loc></url></urlset>`,
    feedXml: null,
    expectedFeedXml: null,
    sentinel: TEST_SENTINEL,
    builtFiles: new Map([
      ["server/app/index.html", "<html>home</html>"],
      ["static/chunks/app.js", "console.log('ok')"],
    ]),
    ...overrides,
  };
}

function normalizeManifestPaths(keys) {
  return keys.map(normalizeManifestPath);
}

function nonEmptyState(articles, overrides = {}) {
  const expectedFeedXml = renderEngineeringFeed(articles, {
    siteUrl: SITE_URL,
  });
  const escapeHtml = (value) =>
    value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#x27;");
  const pages = new Map([
    [
      "/engineering",
      `<html>${articles
        .map(
          (article) =>
            `<a href="/engineering/${article.slug}">${escapeHtml(article.title)}</a>`,
        )
        .join("")}</html>`,
    ],
    ...articles.map((article) => [
      `/engineering/${article.slug}`,
      `<html><h1>${escapeHtml(article.title)}</h1></html>`,
    ]),
    ["/", "<html>home</html>"],
  ]);
  const sitemapXml = `<urlset>${["/engineering", ...articles.map((a) => `/engineering/${a.slug}`)]
    .map((route) => `<url><loc>${SITE_URL}${route}</loc></url>`)
    .join("")}</urlset>`;
  return {
    articles,
    manifestPaths: normalizeManifestPaths([
      "/page",
      "/engineering/page",
      "/engineering/[slug]/page",
      "/engineering/feed.xml/route",
    ]),
    pages,
    sitemapXml,
    feedXml: expectedFeedXml,
    expectedFeedXml,
    sentinel: TEST_SENTINEL,
    builtFiles: new Map([
      ["server/app/index.html", "<html>home</html>"],
      ["server/app/engineering.html", pages.get("/engineering")],
      ["server/app/engineering/feed.xml.body", expectedFeedXml],
    ]),
    ...overrides,
  };
}

test("state check: zero approved articles passes and each public leak fails", () => {
  assert.deepEqual(checkEngineeringState(zeroState()), []);

  const manifestRoute = checkEngineeringState(
    zeroState({ manifestPaths: [...zeroState().manifestPaths, "/engineering"] }),
  );
  assert.ok(manifestRoute.some((error) => error.includes("/engineering")));

  const manifestNested = checkEngineeringState(
    zeroState({
      manifestPaths: [...zeroState().manifestPaths, "/engineering/[slug]"],
    }),
  );
  assert.ok(manifestNested.some((error) => error.includes("/engineering/[slug]")));

  const builtPage = checkEngineeringState(
    zeroState({ pages: new Map([["/engineering", "<html></html>"]]) }),
  );
  assert.ok(builtPage.some((error) => error.includes("built HTML")));

  const builtLink = checkEngineeringState(
    zeroState({
      pages: new Map([
        ["/", '<html><a href="/engineering">Engineering</a></html>'],
      ]),
    }),
  );
  assert.ok(builtLink.some((error) => error.includes("links to /engineering")));

  const absoluteLink = checkEngineeringState(
    zeroState({
      pages: new Map([
        [
          "/",
          `<html><link rel="alternate" href="${SITE_URL}/engineering/feed.xml"></html>`,
        ],
      ]),
    }),
  );
  assert.ok(absoluteLink.some((error) => error.includes("/engineering/feed.xml")));

  const sitemapEntry = checkEngineeringState(
    zeroState({
      sitemapXml: `<urlset><url><loc>${SITE_URL}/engineering</loc></url></urlset>`,
    }),
  );
  assert.ok(sitemapEntry.some((error) => error.includes("sitemap includes")));

  const sentinelInHtml = checkEngineeringState(
    zeroState({
      builtFiles: new Map([
        ["server/app/index.html", `<html>${TEST_SENTINEL}</html>`],
      ]),
    }),
  );
  assert.ok(sentinelInHtml.some((error) => error.includes("sentinel")));

  const sentinelInJs = checkEngineeringState(
    zeroState({
      builtFiles: new Map([["static/app.js", `const s = "${TEST_SENTINEL}";`]]),
    }),
  );
  assert.ok(sentinelInJs.some((error) => error.includes("static/app.js")));

  const missingSitemap = checkEngineeringState(zeroState({ sitemapXml: null }));
  assert.ok(missingSitemap.some((error) => error.includes("sitemap is missing")));

  const unexpectedFeed = checkEngineeringState(
    zeroState({ feedXml: "<rss></rss>" }),
  );
  assert.ok(unexpectedFeed.some((error) => error.includes("feed exists")));

  const unquotedLink = checkEngineeringState(
    zeroState({
      pages: new Map([["/", "<html><a href=/engineering>Engineering</a></html>"]]),
    }),
  );
  assert.ok(unquotedLink.some((error) => error.includes("links to /engineering")));

  for (const name of [
    "public/engineering/index.html",
    "public/engineering/feed.xml",
    "public/engineering.html",
  ]) {
    const publicFile = checkEngineeringState(
      zeroState({ builtFiles: new Map([[name, "text"]]) }),
    );
    assert.deepEqual(publicFile, [
      `${name} is served with no approved engineering article`,
    ]);
  }
  assert.deepEqual(
    checkEngineeringState(
      zeroState({ builtFiles: new Map([["public/engineering-logo.png", "x"]]) }),
    ),
    [],
  );
});

test("state check: one or more articles require matching index, articles, feed and sitemap", () => {
  const one = publishedEngineeringArticles([testArticle]);
  assert.deepEqual(checkEngineeringState(nonEmptyState(one)), []);

  const several = publishedEngineeringArticles([
    makeVariant("zeta-newer", "2026-12-18"),
    makeVariant("alpha-older", "2026-12-10"),
    makeVariant("beta-older", "2026-12-10"),
  ]);
  assert.deepEqual(checkEngineeringState(nonEmptyState(several)), []);

  const wrongOrderFeed = renderEngineeringFeed([...several].reverse(), {
    siteUrl: SITE_URL,
  });
  const feedMismatch = checkEngineeringState(
    nonEmptyState(several, {
      feedXml: wrongOrderFeed,
      expectedFeedXml: renderEngineeringFeed(several, { siteUrl: SITE_URL }),
    }),
  );
  assert.ok(feedMismatch.some((error) => error.includes("does not match")));

  const concreteManifest = nonEmptyState(one, {
    manifestPaths: normalizeManifestPaths([
      "/page",
      "/engineering/page",
      `/engineering/${testArticle.slug}/page`,
      "/engineering/feed.xml/route",
    ]),
  });
  assert.deepEqual(checkEngineeringState(concreteManifest), []);

  const missingIndexManifest = checkEngineeringState(
    nonEmptyState(one, {
      manifestPaths: normalizeManifestPaths([
        "/page",
        "/engineering/[slug]/page",
        "/engineering/feed.xml/route",
      ]),
    }),
  );
  assert.ok(
    missingIndexManifest.some((error) => error.includes("missing /engineering")),
  );

  const missingFeedManifest = checkEngineeringState(
    nonEmptyState(one, {
      manifestPaths: normalizeManifestPaths([
        "/page",
        "/engineering/page",
        "/engineering/[slug]/page",
      ]),
    }),
  );
  assert.ok(
    missingFeedManifest.some((error) =>
      error.includes("missing /engineering/feed.xml"),
    ),
  );

  const missingArticleManifest = checkEngineeringState(
    nonEmptyState(one, {
      manifestPaths: normalizeManifestPaths([
        "/page",
        "/engineering/page",
        "/engineering/feed.xml/route",
      ]),
    }),
  );
  assert.ok(
    missingArticleManifest.some((error) =>
      error.includes(`missing /engineering/${testArticle.slug}`),
    ),
  );

  const unexpectedManifest = checkEngineeringState(
    nonEmptyState(one, {
      manifestPaths: [...nonEmptyState(one).manifestPaths, "/engineering/stale"],
    }),
  );
  assert.ok(
    unexpectedManifest.some((error) => error.includes("unexpected engineering route")),
  );

  const base = nonEmptyState(one);
  const pagesWithoutIndex = new Map(base.pages);
  pagesWithoutIndex.delete("/engineering");
  const missingIndexPage = checkEngineeringState(
    nonEmptyState(one, { pages: pagesWithoutIndex }),
  );
  assert.ok(
    missingIndexPage.some((error) => error.includes("missing /engineering")),
  );

  const pagesWithoutArticle = new Map(base.pages);
  pagesWithoutArticle.delete(`/engineering/${testArticle.slug}`);
  const missingArticlePage = checkEngineeringState(
    nonEmptyState(one, { pages: pagesWithoutArticle }),
  );
  assert.ok(
    missingArticlePage.some((error) =>
      error.includes(`missing /engineering/${testArticle.slug}`),
    ),
  );

  const pagesWrongTitle = new Map(base.pages);
  pagesWrongTitle.set(
    `/engineering/${testArticle.slug}`,
    "<html><h1>A different title</h1></html>",
  );
  const wrongTitle = checkEngineeringState(
    nonEmptyState(one, { pages: pagesWrongTitle }),
  );
  assert.ok(wrongTitle.some((error) => error.includes("does not contain the title")));

  const pagesExtra = new Map(base.pages);
  pagesExtra.set("/engineering/extra", "<html></html>");
  const extraPage = checkEngineeringState(
    nonEmptyState(one, { pages: pagesExtra }),
  );
  assert.ok(extraPage.some((error) => error.includes("unexpected engineering route")));

  const indexWithoutLink = new Map(base.pages);
  indexWithoutLink.set("/engineering", "<html><p>No links</p></html>");
  const missingLink = checkEngineeringState(
    nonEmptyState(one, { pages: indexWithoutLink }),
  );
  assert.ok(missingLink.some((error) => error.includes("does not link")));

  const indexWithExtraLink = new Map(base.pages);
  indexWithExtraLink.set(
    "/engineering",
    `${base.pages.get("/engineering")}<a href="/engineering/stale">Stale</a>`,
  );
  const extraLink = checkEngineeringState(
    nonEmptyState(one, { pages: indexWithExtraLink }),
  );
  assert.ok(extraLink.some((error) => error.includes("built HTML /engineering links to unlisted")));

  const homeLinks = (href) =>
    nonEmptyState(one, {
      pages: new Map([...base.pages, ["/", `<html><a href="${href}">Link</a></html>`]]),
    });
  for (const href of [
    "/engineering",
    "/engineering/",
    "/engineering/feed.xml",
    `/engineering/${testArticle.slug}#evidence`,
  ]) {
    assert.deepEqual(checkEngineeringState(homeLinks(href)), [], href);
  }
  assert.deepEqual(checkEngineeringState(homeLinks("/engineering/stale")), [
    "built HTML / links to unlisted /engineering/stale",
  ]);

  const shownImage = makeTestArticle({
    body: [
      {
        type: "figure",
        src: "/engineering/chart.png",
        alt: "Test alternative",
        width: 10,
        height: 10,
        caption: "Test caption",
      },
    ],
  });
  const publicImages = (names) =>
    nonEmptyState([shownImage], { builtFiles: new Map(names.map((name) => [name, "x"])) });
  assert.deepEqual(
    checkEngineeringState(publicImages(["public/engineering/chart.png"])),
    [],
  );
  assert.deepEqual(
    checkEngineeringState(publicImages(["public/engineering/draft.html"])),
    ["public/engineering/draft.html is served but no approved article shows it"],
  );

  const missingFeed = checkEngineeringState(nonEmptyState(one, { feedXml: null }));
  assert.ok(missingFeed.some((error) => error.includes("feed") && error.includes("missing")));

  const sitemapMissingIndex = checkEngineeringState(
    nonEmptyState(one, {
      sitemapXml: `<urlset><url><loc>${SITE_URL}/engineering/${testArticle.slug}</loc></url></urlset>`,
    }),
  );
  assert.ok(
    sitemapMissingIndex.some((error) => error.includes("sitemap is missing /engineering")),
  );

  const sitemapMissingArticle = checkEngineeringState(
    nonEmptyState(one, {
      sitemapXml: `<urlset><url><loc>${SITE_URL}/engineering</loc></url></urlset>`,
    }),
  );
  assert.ok(
    sitemapMissingArticle.some((error) =>
      error.includes(`sitemap is missing /engineering/${testArticle.slug}`),
    ),
  );

  const sitemapUnexpected = checkEngineeringState(
    nonEmptyState(one, {
      sitemapXml: `${base.sitemapXml}<url><loc>${SITE_URL}/engineering/feed.xml</loc></url>`,
    }),
  );
  assert.ok(
    sitemapUnexpected.some((error) =>
      error.includes("unexpected engineering URL"),
    ),
  );

  const sentinelInFeed = checkEngineeringState(
    nonEmptyState(one, {
      builtFiles: new Map([
        ["server/app/engineering/feed.xml.body", `${base.feedXml}${TEST_SENTINEL}`],
      ]),
    }),
  );
  assert.ok(sentinelInFeed.some((error) => error.includes("sentinel")));

  const sentinelInStatic = checkEngineeringState(
    nonEmptyState(one, {
      builtFiles: new Map([["static/chunks/page.js", TEST_SENTINEL]]),
    }),
  );
  assert.ok(sentinelInStatic.some((error) => error.includes("page.js")));

  const defaultBuiltFiles = nonEmptyState(one);
  delete defaultBuiltFiles.builtFiles;
  defaultBuiltFiles.pages.set(
    "/engineering",
    `${defaultBuiltFiles.pages.get("/engineering")}${TEST_SENTINEL}`,
  );
  const sentinelInPages = checkEngineeringState(defaultBuiltFiles);
  assert.ok(sentinelInPages.some((error) => error.includes("sentinel")));
});

test("state check: index links follow the same allowlist as every other page", () => {
  const one = publishedEngineeringArticles([testArticle]);
  const own = `/engineering/${testArticle.slug}`;
  const errorsFor = (links) => {
    const state = nonEmptyState(one);
    const pages = new Map(state.pages);
    pages.set(
      "/engineering",
      `<html><head><link rel="alternate" type="application/rss+xml" href="/engineering/feed.xml"></head><body>${links
        .map((href) => `<a href="${href}">link</a>`)
        .join("")}</body></html>`,
    );
    return checkEngineeringState({ ...state, pages });
  };
  const missing = `index page /engineering does not link to ${own}`;

  for (const allowed of [
    [own],
    [`${own}/`],
    [`${SITE_URL}${own}`],
    [`https://ledgerful.dev${own}`],
    [`//www.ledgerful.dev${own}`],
    [own, "/engineering/feed.xml", "#top", "mailto:a@example.invalid", "https://["],
    [own, "https://other.example/engineering/stale", "//other.example/engineering/stale"],
  ]) {
    assert.deepEqual(errorsFor(allowed), [], allowed.join(" "));
  }
  for (const unlisted of [
    "/engineering/drafts/secret",
    "/engineering/stale/",
    "/engineering/stale?x=1#y",
    `${SITE_URL}/engineering/stale`,
    "//ledgerful.dev/engineering/stale",
    "engineering/stale",
  ]) {
    assert.deepEqual(errorsFor([own, unlisted]), [
      `built HTML /engineering links to unlisted ${unlisted}`,
    ]);
  }
  assert.deepEqual(errorsFor([]), [missing]);
  assert.deepEqual(errorsFor([`https://other.example${own}`]), [missing]);
});

test("state check: with no approved article, only links to this site count", () => {
  const withLink = (href) =>
    checkEngineeringState(
      zeroState({ pages: new Map([["/", `<a href="${href}">link</a>`]]) }),
    );
  assert.deepEqual(withLink("https://other.example/engineering/one"), []);
  for (const href of ["/engineering/", "//www.ledgerful.dev/engineering", `${SITE_URL}/engineering/one`]) {
    assert.deepEqual(withLink(href), [
      `built HTML / links to ${href} with no approved engineering article`,
    ]);
  }
});

test("state check: links in static HTML files under public are checked too", () => {
  const one = publishedEngineeringArticles([testArticle]);
  const withFile = (state, href) =>
    checkEngineeringState({
      ...state,
      builtFiles: new Map([
        ...state.builtFiles,
        ["public/ledger/about.html", `<a href="${href}">link</a>`],
      ]),
    });
  const empty = { builtFiles: new Map(), ...zeroState() };

  assert.deepEqual(withFile(empty, "/docs"), []);
  assert.deepEqual(withFile(empty, "../engineering/stale"), [
    "built HTML /ledger/about.html links to ../engineering/stale with no approved engineering article",
  ]);
  assert.deepEqual(withFile(nonEmptyState(one), `/engineering/${testArticle.slug}`), []);
  assert.deepEqual(withFile(nonEmptyState(one), "/engineering/stale"), [
    "built HTML /ledger/about.html links to unlisted /engineering/stale",
  ]);
});

test("sitemap entries inside an XML comment do not count", () => {
  assert.deepEqual(
    engineeringSitemapPaths(
      `<urlset><!-- <loc>${SITE_URL}/engineering/one</loc> --><loc>${SITE_URL}/engineering</loc></urlset>`,
    ).map((entry) => entry.pathname),
    ["/engineering"],
  );
});

test("the built sitemap is only read from a file that holds sitemap XML", async () => {
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), "engineering-sitemap-"));
  const appDir = path.join(tempRoot, ".next", "server", "app");
  const xml = '<?xml version="1.0"?><urlset xmlns="x"></urlset>';
  try {
    mkdirSync(path.join(appDir, "sitemap.xml"), { recursive: true });
    writeFileSync(path.join(appDir, "sitemap.xml.meta"), '{"note":"<urlset>"}');
    writeFileSync(path.join(appDir, "sitemap.xml.body"), "not a sitemap");
    assert.equal(await findSitemapXml(tempRoot), null);
    writeFileSync(path.join(appDir, "sitemap.xml.body"), xml);
    assert.equal(await findSitemapXml(tempRoot), xml);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test("validation rejects repeated references, cells without text and loose file paths", () => {
  const slug = testArticle.slug;
  const check = (overrides) => () =>
    validateEngineeringArticles([makeTestArticle(overrides)]);
  const reference = { label: "Run", url: "https://example.invalid/run" };
  const table = { type: "table", caption: "T", columns: ["A"], rows: [[1]] };
  const figure = (src) => ({
    type: "figure",
    src,
    alt: "Test alternative",
    width: 10,
    height: 10,
    caption: "Test caption",
  });

  assert.throws(check({ evidence: [reference, { ...reference, label: "Again" }] }), /evidence\[1\]\.url is repeated/);
  assert.throws(check({ relatedGuides: ["/docs", "/docs"] }), /relatedGuides\[1\] is repeated/);
  assert.throws(check({ body: [table] }), /body\[0\]\.rows must hold text in every cell/);
  assert.doesNotThrow(check({ body: [{ ...table, rows: [[""]] }] }), slug);
  for (const src of ["/evidence/./a.png", "/evidence//a.png", "/evidence/../a.png", "//evidence/a.png", "/evidence/"]) {
    assert.throws(check({ body: [figure(src)] }), /src must be a path on this site/, src);
  }
});

test("state check helpers and missing build output behave as expected", async () => {
  assert.equal(normalizeManifestPath("/page"), "/");
  assert.equal(normalizeManifestPath("/engineering/page"), "/engineering");
  assert.equal(
    normalizeManifestPath("/engineering/[slug]/page"),
    "/engineering/[slug]",
  );
  assert.equal(
    normalizeManifestPath("/engineering/feed.xml/route"),
    "/engineering/feed.xml",
  );
  assert.deepEqual(extractHrefs('<a href="/one">1</a><a href=\'/two\'>2</a>'), [
    "/one",
    "/two",
  ]);
  assert.deepEqual(
    findEngineeringLinks(
      `<a href="/engineering">x</a><a href="${SITE_URL}/engineering/one">y</a><a href="/docs">z</a>`,
    ),
    ["/engineering", `${SITE_URL}/engineering/one`],
  );
  assert.deepEqual(
    engineeringSitemapPaths(
      `<urlset><loc>${SITE_URL}/engineering</loc><loc>${SITE_URL}/docs</loc></urlset>`,
    ).map((entry) => entry.pathname),
    ["/engineering"],
  );

  const tempRoot = mkdtempSync(path.join(os.tmpdir(), "engineering-state-"));
  try {
    assert.equal(hasBuildOutput(tempRoot), false);
    assert.ok(checkBuildOutput(tempRoot)[0].includes("missing .next build output"));
    const errors = await runEngineeringStateCheck(tempRoot);
    assert.ok(errors.some((error) => error.includes("missing .next build output")));

    mkdirSync(path.join(tempRoot, ".next", "server", "app"), { recursive: true });
    assert.equal(hasBuildOutput(tempRoot), false, "manifest still missing");
    writeFileSync(
      path.join(tempRoot, ".next", "server", "app-paths-manifest.json"),
      "{}",
    );
    assert.equal(hasBuildOutput(tempRoot), true);
    assert.deepEqual(checkBuildOutput(tempRoot), []);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});
