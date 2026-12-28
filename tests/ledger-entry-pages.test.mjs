import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  LEDGER_PAGE_ROWS,
  ledgerEntryPageIds,
  newestLedgerEntries,
} from "../scripts/lib/ledger-entry-pages.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const entries = read("public/ledger/entries.ndjson")
  .split("\n")
  .filter((line) => line.trim())
  .map((line) => JSON.parse(line));
const pages = JSON.parse(read("src/lib/content/ledger-entry-pages.json"));

test("every page belongs to a published entry, and once", () => {
  const known = new Set(entries.map((entry) => entry.tx_id));
  assert.deepEqual(pages.filter((id) => !known.has(id)), []);
  assert.equal(new Set(pages).size, pages.length);
});

test("every entry that /ledger lists has a page", () => {
  const listed = newestLedgerEntries(entries);
  assert.equal(listed.length, LEDGER_PAGE_ROWS);
  assert.deepEqual(listed.filter((entry) => !pages.includes(entry.tx_id)), []);
});

test("the pages leave room below the 2,048 routes of the host", () => {
  assert.ok(pages.length <= 1200, `${pages.length} entry pages`);
});

test("a page stays when newer entries come", () => {
  const entry = (id, day) => ({ tx_id: id, committed_at: `2026-01-${day}T00:00:00Z` });
  const all = Array.from({ length: 25 }, (_, i) => entry(`e${i}`, String(i + 1).padStart(2, "0")));
  const next = ledgerEntryPageIds(["e0"], all);
  assert.equal(next[0], "e0");
  assert.deepEqual(next.slice(1), all.slice(5).map((e) => e.tx_id));
  assert.deepEqual(ledgerEntryPageIds(next, all), next);
});
