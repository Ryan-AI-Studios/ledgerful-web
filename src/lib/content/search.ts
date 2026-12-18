/**
 * Copy and captured examples for /docs/search (track 0681).
 *
 * Capture output is copied from evidence/captures-v0.2.25. Lines may be cut
 * only by a line containing exactly "...". tests/search-guide-captures.test.mjs
 * checks every displayed output line against tests/fixtures/search-guide/.
 */

export type CopySegment = string | { code: string };
export type Copy = CopySegment[];

export type SearchGuideCapture = {
  /** Stable key used by the page and the capture test. */
  id: string;
  /** Capture file name under evidence/captures-v0.2.25 and tests/fixtures/search-guide. */
  file: string;
  command: string;
  output: string;
  caption: string;
  /** Literal version that produced the capture. */
  version: string;
};

export const searchGuideHero = {
  kicker: "Docs · Code search",
  title: "Find a definition, its uses, or a recorded decision.",
  summary:
    "Search the indexed repository for code and text by name, words or pattern. Search the signed ledger for recorded decisions. Code and decisions live in separate places.",
};

export type SearchPickRow = {
  task: string;
  command: string;
  covers: string;
};

export const searchPickCopy = {
  heading: "Pick the right search",
  intro:
    "Start from the task. Code search reads the indexed repository. Ledger search reads the signed ledger.",
  forms: [
    "Use ",
    { code: "ledgerful search <name>" },
    " for a name and ",
    { code: 'ledgerful search --regex "<pattern>"' },
    " for a pattern.",
  ] as Copy,
};

export const searchPickRows: SearchPickRow[] = [
  {
    task: "A name in the code",
    command: "ledgerful search invoice_total",
    covers: "A definition, references, and matching text in the indexed repository.",
  },
  {
    task: "An exact pattern",
    command: String.raw`ledgerful search --regex "invoice_total\("`,
    covers: "Lines that match the regular expression in candidate files.",
  },
  {
    task: "A few words",
    command: "ledgerful search failed payment retry",
    covers: "Ranked word matches from BM25 across the indexed repository.",
  },
  {
    task: "Why something changed",
    command: 'ledgerful ledger search "processing fee"',
    covers: "Recorded decisions and commits in the signed ledger.",
  },
  {
    task: "A question in plain English",
    command: "ledgerful ask",
    covers: "A model-assisted answer. Needs a model you configure.",
  },
];

export const searchTryItCopy = {
  heading: "Try it",
  intro:
    "This walk-through uses two files from the capture fixture and needs no model. Save them in a Git repository.",
  files: [
    {
      path: "src/invoice.rs",
      content: `/// Total of an invoice in cents, after the discount.
pub fn invoice_total(lines: &[u64], discount: u64) -> u64 {
    let subtotal: u64 = lines.iter().sum();
    subtotal.saturating_sub(discount)
}

#[cfg(test)]
mod tests {
    use super::invoice_total;

    #[test]
    fn discount_never_goes_below_zero() {
        assert_eq!(invoice_total(&[100], 500), 0);
    }
}
`,
    },
    {
      path: "src/report.rs",
      content: `use crate::invoice::invoice_total;

pub fn monthly_report(invoices: &[(Vec<u64>, u64)]) -> u64 {
    invoices
        .iter()
        .map(|(lines, discount)| invoice_total(lines, *discount))
        .sum()
}
`,
    },
  ],
  commandLead: "From the repository root, run:",
  after:
    "The first search with an empty index builds it and prints an INIT block before the results. Run the command again to see this output.",
  capture: {
    id: "try-it",
    file: "14-regex.txt",
    command: String.raw`ledgerful search --regex "invoice_total\("`,
    output: `[Search Mode: Regex]

Regex Search Results:
src/report.rs:6: .map(|(lines, discount)| invoice_total(lines, *discount))
src/invoice.rs:2: pub fn invoice_total(lines: &[u64], discount: u64) -> u64 {
src/invoice.rs:13: assert_eq!(invoice_total(&[100], 500), 0);

`,
    caption: "Output from ledgerful v0.2.25 on the capture fixture.",
    version: "v0.2.25",
  } satisfies SearchGuideCapture,
};

export const searchDecisionsCopy = {
  heading: "Code and decisions are separate",
  intro:
    "Code search and ledger search read different stores. In the capture fixture, a commit records a decision about a processing fee. That exact phrase is not in the code, so an exact-pattern search finds no match. A plain word search can still return code that shares a word, such as a fee parameter, but it does not return the decision. Ledger search finds the signed record.",
  codeLabel: "Exact-pattern code search: no match",
  ledgerLabel: "Ledger search: the signed record",
  ledgerCommandLead: "To search recorded decisions for other words, run ",
  ledgerCommand: 'ledgerful ledger search "<words>"',
  ledgerCommandEnd: ".",
  codeCapture: {
    id: "decision-code",
    file: "35-code-search-of-decision.txt",
    command: String.raw`ledgerful search --regex "processing fee"`,
    output: `[Search Mode: Regex]

Regex Search Results:
No matches found.
HINT Check your regex syntax or run ledgerful index if changes are missing.

`,
    caption: "Code search with --regex, ledgerful v0.2.25 on the capture fixture.",
    version: "v0.2.25",
  } satisfies SearchGuideCapture,
  ledgerCapture: {
    id: "decision-ledger",
    file: "33-ledger-search.txt",
    command: 'ledgerful ledger search "processing fee"',
    output: `
1 matching entries for 'processing fee':

+----------+----------------+----------+---------------+----------+----------------------------------------+
| ID       | Committed      | Category | Entity        | Change   | Summary                                |
+==========================================================================================================+
| 1f48d7e6 | 2026-12-18     | Feature  | src/refund.rs | ~ Modify | Keep the processing fee out of refunds |
|          | 13:04          |          |               |          |                                        |
+----------+----------------+----------+---------------+----------+----------------------------------------+
`,
    caption:
      "Ledger search, ledgerful v0.2.25 on the same repository. The record is signed.",
    version: "v0.2.25",
  } satisfies SearchGuideCapture,
};

export const searchHowCopy = {
  heading: "How results are found",
  intro: "The query shape selects the mode.",
  points: [
    ["A single name runs hybrid search: word ranking with BM25 plus pattern matching."],
    ["Several words rank with BM25."],
    [
      { code: "--regex" },
      " uses three-letter fragments to pick candidate files, then checks their lines.",
    ],
    [
      { code: "--semantic" },
      " is optional. It needs a local embedding model and an index built for it. When no model is reachable, search warns and falls back to BM25 word ranking.",
    ],
    [
      "For a name-like query, a definition is placed first when it is found among the first 256 candidate files and on a line of at most 1,000 bytes. This limit affects placement only. Other definitions still appear as ordinary results.",
    ],
  ] as Copy[],
};

export const searchIndexCopy = {
  heading: "Keep the index current",
  paragraphs: [
    [
      "The first search builds the search index when it is empty. This is not the same as ",
      { code: "ledgerful index" },
      ", which also records symbols, calls and tests.",
    ],
    [
      "A new or changed file is missing from results until you refresh the index. ",
      { code: "--auto-index" },
      " refreshes first.",
    ],
  ] as Copy[],
  bootstrapCapture: {
    id: "index-bootstrap",
    file: "08-first-search-empty-index.txt",
    command: "ledgerful search invoice_total",
    output: `INIT Indexing repository for search...
DONE Index built successfully.

WARN Search index was empty; rebuilt to 6 document(s).
...
`,
    caption:
      "First search on an empty index, ledgerful v0.2.25 on the capture fixture. Cut lines are marked with a line containing only three dots.",
    version: "v0.2.25",
  } satisfies SearchGuideCapture,
  staleLabel: "Without a refresh",
  autoLabel: "With --auto-index",
  staleCapture: {
    id: "index-stale",
    file: "22-stale-search.txt",
    command: "ledgerful search refund_cents",
    output: `[Search Mode: Hybrid]
Falling back to fuzzy search...
No matches found.
HINT: No exact symbols found. Try --regex or ledgerful index.
      Alternatively, try semantic search instead: ledgerful ask "refund_cents"
`,
    caption: "Before a refresh, ledgerful v0.2.25 on the capture fixture.",
    version: "v0.2.25",
  } satisfies SearchGuideCapture,
  autoCapture: {
    id: "index-auto",
    file: "24-auto-index.txt",
    command: "ledgerful search --auto-index refund_cents",
    output: `INIT Indexing repository for search...
DONE Index built successfully.

[Search Mode: Hybrid]

Hybrid Search Results (BM25 + Regex):
[Regex] src/refund.rs:1 [score: 37.59] pub fn refund_cents(paid: u64, fee: u64) -> u64 {
    paid.saturating_sub(fee


INFO Index content drift detected (1 changed/unindexed file). Running auto-index...
`,
    caption:
      "With --auto-index, ledgerful v0.2.25 on the capture fixture. The INFO line is written to stderr.",
    version: "v0.2.25",
  } satisfies SearchGuideCapture,
};

export const searchLimitsCopy = {
  heading: "Limits",
  intro: "These bounds decide when a result list is partial or empty.",
  longLines: {
    label: "Long lines:",
    parts: [
      "Older releases, v0.2.24 and earlier, have a 1,000-byte line limit: they miss regex and hybrid matches on lines longer than 1,000 bytes. v0.2.25 fixes this. Check your version with ",
      { code: "ledgerful --version" },
      ".",
    ] as Copy,
  },
  items: [
    ["Results depend on which files the index admits and how fresh the index is."],
    [
      "By default search returns 10 results. ",
      { code: "--limit" },
      " changes the count, and ",
      { code: "--json" },
      " reports ",
      { code: "truncated" },
      " when the list is cut.",
    ],
    ["A regex search considers at most 5,000 candidate files."],
    [
      { code: '"No matches found"' },
      " exits 0. It is not proof that a symbol or phrase is absent.",
    ],
  ] as Copy[],
  fallback: [
    "When you need every literal occurrence in the working tree, including files the index leaves out, use a plain text scan such as ",
    { code: "ripgrep" },
    ".",
  ] as Copy,
};

export const searchAssistantCopy = {
  heading: "From an AI assistant",
  beforeSearch: "In MCP, ",
  searchTool: "search",
  betweenTools:
    " finds code and text in the indexed repository by name, words or pattern, and refreshes a stale local index first. ",
  ledgerTool: "ledger_search",
  afterLedger:
    " searches the recorded decisions in the signed ledger, not the code. It looks back 30 days by default. Read the ",
  linkLabel: "MCP guide",
  afterLink: ".",
};

export const searchCaptures: SearchGuideCapture[] = [
  searchTryItCopy.capture,
  searchDecisionsCopy.codeCapture,
  searchDecisionsCopy.ledgerCapture,
  searchIndexCopy.bootstrapCapture,
  searchIndexCopy.staleCapture,
  searchIndexCopy.autoCapture,
];
