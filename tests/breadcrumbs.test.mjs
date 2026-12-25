import assert from "node:assert/strict";
import test from "node:test";
import { breadcrumbErrors, isBuiltGuide } from "../scripts/check-jsonld.mjs";
import { breadcrumbJsonLd, docsTrail } from "../src/lib/breadcrumbs.ts";

const SITE = "https://www.ledgerful.dev";

function page({ names = ["Docs", "Code search"], listed = names, path = "/docs/search", nav = true, data = true } = {}) {
  const trail = nav
    ? `<nav aria-label="Breadcrumb"><ol><li><a href="/docs">${names[0]}</a></li><li><span aria-current="page">${names[1]}</span></li></ol></nav>`
    : "";
  const items = [`${SITE}/docs`, `${SITE}${path}`].map((item, index) => ({
    "@type": "ListItem",
    position: index + 1,
    name: listed[index],
    item,
  }));
  const script = data
    ? `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: items })}</script>`
    : "";
  return `<!doctype html><html><head><link rel="canonical" href="${SITE}${path}"></head><body>${trail}${script}</body></html>`;
}

test("a matching trail and BreadcrumbList pass", () => {
  assert.deepEqual(breadcrumbErrors(page()), []);
});

test("a docs guide needs both the trail and the data", () => {
  for (const options of [{ nav: false }, { data: false }, { nav: false, data: false }]) {
    assert.equal(breadcrumbErrors(page(options)).length, 1);
  }
});

test("names that differ from the visible trail fail", () => {
  assert.match(breadcrumbErrors(page({ listed: ["Docs", "Search"] }))[0], /does not match/);
});

test("pages outside /docs/ need no trail", () => {
  assert.deepEqual(
    breadcrumbErrors(`<!doctype html><html><head><link rel="canonical" href="${SITE}/docs"></head><body></body></html>`),
    [],
  );
});

const crumb = (name, href) => ({ name, href });
const entry = (name, item, position, type = "ListItem") => ({ "@type": type, position, name, item });

/** A page from raw parts, for broken data. */
function raw({ trail, items, canonical = `${SITE}/docs/search` }) {
  const lis = trail
    .map(({ name, href }) => `<li>${href === undefined ? name : `<a href="${href}">${name}</a>`}</li>`)
    .join("");
  const link = canonical ? `<link rel="canonical" href="${canonical}">` : "";
  const data = JSON.stringify({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: items });
  return `<!doctype html><html><head>${link}</head><body><nav aria-label="Breadcrumb"><ol>${lis}</ol></nav><script type="application/ld+json">${data}</script></body></html>`;
}

const TRAIL = [crumb("Docs", "/docs"), crumb("Code search")];
const ITEMS = [entry("Docs", `${SITE}/docs`, 1), entry("Code search", `${SITE}/docs/search`, 2)];

test("the raw page used below is right before it is broken", () => {
  assert.deepEqual(breadcrumbErrors(raw({ trail: TRAIL, items: ITEMS })), []);
});

for (const [what, page, expected] of [
  ["another host", { trail: TRAIL, items: [entry("Docs", "http://127.0.0.1:4180/docs", 1), ITEMS[1]] }, /does not match/],
  ["a query", { trail: TRAIL, items: [entry("Docs", `${SITE}/docs?x=1`, 1), ITEMS[1]] }, /full address/],
  ["a relative address", { trail: TRAIL, items: [entry("Docs", "/docs", 1), ITEMS[1]] }, /full address/],
  ["an empty trail", { trail: [], items: [] }, /at least two/],
  ["another last page", { trail: [TRAIL[0], crumb("Other", "/docs/other")], items: [ITEMS[0], entry("Other", `${SITE}/docs/other`, 2)] }, /page itself/],
  ["a wrong entry type", { trail: TRAIL, items: [entry("Docs", `${SITE}/docs`, 1, "Thing"), ITEMS[1]] }, /ListItem/],
  ["wrong positions", { trail: TRAIL, items: [ITEMS[0], entry("Code search", `${SITE}/docs/search`, 3)] }, /count up/],
  ["data that is not a list", { trail: TRAIL, items: {} }, /must be a list/],
  ["an empty entry", { trail: TRAIL, items: [null, ITEMS[1]] }, /full address/],
  ["a link without an address", { trail: [crumb("Docs", ""), TRAIL[1]], items: ITEMS }, /full address/],
  ["a link that is no address", { trail: [crumb("Docs", "http://["), TRAIL[1]], items: ITEMS }, /full address/],
  ["no canonical link", { trail: TRAIL, items: ITEMS, canonical: "" }, /canonical/],
]) {
  test(`breadcrumbs with ${what} fail`, () => {
    assert.match(breadcrumbErrors(raw(page)).join("\n"), expected);
  });
}

test("a built guide without a canonical link still needs breadcrumbs", () => {
  // Every built page carries the 404 text in its script data.
  const bare =
    '<!doctype html><html lang="en"><head></head><body><h1>Guide</h1><script>self.__next_f.push([1,"This page does not exist."])</script></body></html>';
  assert.equal(isBuiltGuide(".next/server/app/docs/search.html", bare), true);
  assert.equal(isBuiltGuide(".next\\server\\app\\docs\\search.html", bare), true);
  assert.equal(isBuiltGuide(".next/server/app/docs.html", bare), false);
  assert.equal(isBuiltGuide(".next/server/app/docs/soc2-mapping.html", '<!DOCTYPE html><html id="__next_error__"><head></head><body></body></html>'), false);
  assert.match(breadcrumbErrors(bare, { isGuide: true })[0], /expected one visible/);
});

test("the site's own trail and data have the expected shape", () => {
  const data = breadcrumbJsonLd(docsTrail("Code search", "/docs/search"), SITE);
  assert.deepEqual(data.itemListElement, ITEMS);
});
