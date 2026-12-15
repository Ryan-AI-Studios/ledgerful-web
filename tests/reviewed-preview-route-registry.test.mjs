import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { parseReviewedPreviewRoutes } from "../scripts/lib/reviewed-preview-route-registry.mjs";

const actual = process.env.LEDGERFUL_ROUTES_TEST_SOURCE ?? new URL("../src/lib/content/routes.ts", import.meta.url);
const data = (text) => Buffer.from(text, "utf8");

function registry(indexable = '["/"] as const', excluded = '[{route:"/ledger/[txId]",reason:"Linked ledger entries."}] as const satisfies readonly ExcludedRoute[]') {
  return data(`export const indexableRoutes = ${indexable};
export type ExcludedRoute = { readonly route: string; readonly reason: string };
export const excludedRoutes = ${excluded};
export const excludedRoutePaths = excludedRoutes.map((entry) => entry.route);
`);
}

test("reads the actual reviewed route source without evaluating its other exports", () => {
  const { indexableRoutes, excludedRoutes } = parseReviewedPreviewRoutes(readFileSync(actual));
  assert.ok(indexableRoutes.includes("/"));
  assert.ok(excludedRoutes.includes("/ledger/[txId]"));
  assert.ok(excludedRoutes.includes("/robots.txt"));
  assert.equal(new Set([...indexableRoutes, ...excludedRoutes]).size, indexableRoutes.length + excludedRoutes.length);
});

test("admits a new literal guide and dotted or API metadata paths", () => {
  assert.deepEqual(parseReviewedPreviewRoutes(registry(
    '["/", "/docs/new-guide", "/engineering/build_notes"] as const',
    '[{route:"/ledger/[txId]",reason:"Linked"}, {route:"/changelog/feed.xml",reason:"Atom"}, {route:"/api/waitlist",reason:"API"}] as const satisfies readonly ExcludedRoute[]',
  )), {
    indexableRoutes: ["/", "/docs/new-guide", "/engineering/build_notes"],
    excludedRoutes: ["/ledger/[txId]", "/changelog/feed.xml", "/api/waitlist"],
  });
});

test("requires direct const exports and refuses alias, expression and duplicate declarations", () => {
  const valid = registry().toString();
  for (const text of [
    valid.replace("export const indexableRoutes", "const indexableRoutes") + "\nexport { indexableRoutes };",
    valid + '\nexport { indexableRoutes as registered };',
    valid + '\nexport { alternate as "indexableRoutes" };',
    valid + '\nexport { alternate as excludedRoutes };',
    valid.replace("export const indexableRoutes", "export let indexableRoutes"),
    valid.replace("export const indexableRoutes", "export const { indexableRoutes }"),
    valid + '\nexport const indexableRoutes = ["/"] as const;',
    valid.replace('["/"] as const', '(["/"] as const)'),
    valid.replace('["/"] as const', '["/", ["/docs"].join("")] as const'),
    valid.replace('["/"] as const', '[...other] as const'),
    valid.replace('["/"] as const', 'other as const'),
    valid.replace("readonly ExcludedRoute[]", "ExcludedRoute[]"),
    valid.replace("readonly ExcludedRoute[]", "readonly AlternateRoute[]"),
    valid.replace('reason:"Linked ledger entries."', 'reason:description'),
    valid.replace('reason:"Linked ledger entries."', '["reason"]:"Linked ledger entries."'),
  ]) {
    assert.throws(() => parseReviewedPreviewRoutes(data(text)), /Reviewed Preview route registry/);
  }
});

test("refuses duplicates, case collisions, unsafe route spellings and other dynamic routes", () => {
  assert.throws(() => parseReviewedPreviewRoutes(registry('["/", "/docs", "/docs"] as const')), /duplicate/);
  assert.throws(() => parseReviewedPreviewRoutes(registry('["/", "/DOCS"] as const',
    '[{route:"/docs",reason:"Reserved"}] as const satisfies readonly ExcludedRoute[]')), /case-colliding/);
  for (const route of ["docs", "//docs", "/docs/", "/docs//page", "/docs/../page", "/docs?view", "/docs#anchor",
    "/hello world", "/docs/%64etails", "/docs\\setup", "/docs\r", "/docs\u2028", "/docs/[guide]", "/ledger/[txId]"]) {
    assert.throws(() => parseReviewedPreviewRoutes(registry(`["/", ${JSON.stringify(route)}] as const`)),
      /canonical ASCII path/);
  }
  assert.throws(() => parseReviewedPreviewRoutes(registry(undefined,
    '[{route:"/ledger/[other]",reason:"Other route"}] as const satisfies readonly ExcludedRoute[]')), /canonical ASCII path/);
});

test("refuses untyped, oversized, non-UTF-8 and malformed blobs", () => {
  assert.throws(() => parseReviewedPreviewRoutes(registry().toString()), /bounded/);
  assert.throws(() => parseReviewedPreviewRoutes(Buffer.alloc(128 * 1024 + 1)), /bounded/);
  assert.throws(() => parseReviewedPreviewRoutes(Buffer.from([0xff])), /invalid UTF-8/);
  assert.throws(() => parseReviewedPreviewRoutes(data('export const indexableRoutes = ["unterminated')), /syntax/);
  const tooMany = JSON.stringify(Array.from({ length: 2049 }, (_, index) => "/route-" + index));
  assert.throws(() => parseReviewedPreviewRoutes(registry(tooMany + " as const")), /route count/);
});
