// TEST INPUT ONLY — synthetic engineering article for tests.
// This fixture is never imported by src/ and must never appear in a build.

export const TEST_SENTINEL = "LEDGERFUL-ENGINEERING-TEST-SENTINEL-0683";

export const TEST_APPROVAL = {
  reviewer: "TEST FIXTURE reviewer (not a real approval)",
  date: "2026-12-17",
  commit: "0123456789abcdef0123456789abcdef01234567",
};

export function makeTestArticle(overrides = {}) {
  const base = {
    slug: "test-article-one",
    title: "Test input: reproducible change review & evidence",
    summary: 'Test input summary with <markup> & "quotes".',
    author: "Test Fixture Author",
    published: "2026-12-18",
    revised: "2026-12-19",
    disclosure:
      "Test input disclosure: this synthetic article is not a real publication.",
    evidence: [
      {
        label: "Test evidence reference",
        url: "https://example.com/evidence?x=1&y=2",
      },
    ],
    relatedGuides: ["/docs/change-review", "/trust"],
    corrections: [
      {
        date: "2026-12-19",
        text: "Test correction: clarified a synthetic detail.",
      },
    ],
    approval: { ...TEST_APPROVAL },
    body: [
      { type: "heading", anchor: "test-heading-one", text: "Test heading one" },
      {
        type: "paragraph",
        text: `Test paragraph containing the sentinel ${TEST_SENTINEL}.`,
      },
      { type: "list", items: ["Test list item one", "Test list item two"] },
      {
        type: "list",
        ordered: true,
        items: ["Ordered item one", "Ordered item two"],
      },
      {
        type: "code",
        language: "sh",
        caption: "Test code caption",
        code: 'ledgerful demo --keep && echo "<test>"',
      },
      {
        type: "table",
        caption: "Test table caption",
        columns: ["Column A", "Column B"],
        rows: [
          ["Row one A", "Row one B"],
          ["Row two A", "Row two B"],
        ],
      },
      {
        type: "figure",
        src: "/og/home.png",
        alt: "Test figure alternative text",
        width: 1200,
        height: 630,
        caption: "Test figure caption",
      },
      { type: "heading", anchor: "test-heading-two", text: "Test heading two" },
      { type: "paragraph", text: "Test closing paragraph." },
    ],
  };

  return {
    ...base,
    ...overrides,
    approval:
      overrides.approval === undefined
        ? { ...TEST_APPROVAL }
        : overrides.approval,
  };
}

export const testArticle = makeTestArticle();
