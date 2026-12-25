import assert from "node:assert/strict";
import test from "node:test";
import { breadcrumbErrors } from "../scripts/check-jsonld.mjs";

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
