/** How many of the newest entries `/ledger` lists. Each needs a page. */
export const LEDGER_PAGE_ROWS = 20;

/** The newest entries, newest first. Entries of one moment keep their order. */
export function newestLedgerEntries(entries, count = LEDGER_PAGE_ROWS) {
  const time = (entry) => (entry.committed_at ? Date.parse(entry.committed_at) : 0);
  return [...entries].sort((a, b) => time(b) - time(a)).slice(0, count);
}

/**
 * The tx_ids that have a page at `/ledger/<tx_id>`. A page for every entry would
 * pass the route limit of the host. A page that was public once stays, so that
 * no link breaks, and the newest entries are added.
 */
export function ledgerEntryPageIds(current, entries) {
  const ids = new Set(current);
  for (const entry of newestLedgerEntries(entries).reverse()) ids.add(entry.tx_id);
  return [...ids];
}
