import { expect, test } from "./fixtures";
import { docTopics } from "../../src/lib/content/docs";
import { mcpTools } from "../../src/lib/content/docs-pages";
import { pageDescriptions } from "../../src/lib/content/navigation";

const sectionHeadings = [
  "Pick the right search",
  "Try it",
  "Code and decisions are separate",
  "How results are found",
  "Keep the index current",
  "Limits",
  "From an AI assistant",
];

test("0681 /docs/search shows every guide section heading", async ({ page }) => {
  await page.goto("/docs/search");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  for (const heading of sectionHeadings) {
    await expect(
      page.getByRole("heading", { level: 2, name: heading, exact: true }),
    ).toBeVisible();
  }
});

for (const route of ["/", "/product", "/docs", "/docs/cli", "/docs/mcp"]) {
  test(`0681 the link from ${route} reaches /docs/search`, async ({ page }) => {
    const response = await page.goto(route);
    expect(response?.ok(), route).toBe(true);
    const link = page.locator('a[href="/docs/search"], a[href^="/docs/search#"]').first();
    await expect(link, `${route} has no link to /docs/search`).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(/\/docs\/search(?:#.*)?$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });
}

test("/docs/search shows no limit of an older release", async ({ page }) => {
  await page.goto("/docs/search");
  const body = page.locator("body");
  await expect(body).toContainText("v0.2.28");
  await expect(body).not.toContainText("1,000-byte");
  await expect(body).not.toContainText("v0.2.25");
});

test("0681 the search index card and description leave out the old line limit", async ({ page }) => {
  const summary = docTopics.find((topic) => topic.title === "Code search")?.summary;
  expect(summary).toBeDefined();
  expect(summary).toBe(pageDescriptions.docsSearch);
  expect(summary).toContain("Includes examples and limits.");
  expect(summary).not.toMatch(/Includes examples, limits, and the 1,000-byte line limit\./);

  await page.goto("/docs");
  const card = page.locator("a.doc-card-link").filter({
    has: page.getByRole("heading", { level: 3, name: "Code search", exact: true }),
  });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText(summary!);
  await expect(card).not.toContainText(/Includes examples, limits, and the 1,000-byte line limit\./);

  await page.goto("/docs/search");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    pageDescriptions.docsSearch,
  );
});

test("0681 search and ledger_search descriptions differ on /docs/mcp and in the tool list", async ({
  page,
}) => {
  const search = mcpTools.find((tool) => tool.name === "search");
  const ledgerSearch = mcpTools.find((tool) => tool.name === "ledger_search");
  expect(search).toBeDefined();
  expect(ledgerSearch).toBeDefined();
  expect(search?.description).not.toBe(ledgerSearch?.description);

  await page.goto("/docs/mcp");
  const table = page.locator('table[aria-label="Ledgerful MCP tools"]');
  const searchRow = table.locator("tbody tr").filter({
    has: page.locator("th code", { hasText: /^search$/ }),
  });
  const ledgerRow = table.locator("tbody tr").filter({
    has: page.locator("th code", { hasText: /^ledger_search$/ }),
  });
  await expect(searchRow).toHaveCount(1);
  await expect(ledgerRow).toHaveCount(1);
  const searchDescription = (await searchRow.locator("td").innerText()).trim();
  const ledgerDescription = (await ledgerRow.locator("td").innerText()).trim();
  expect(searchDescription).not.toBe(ledgerDescription);
  expect(searchDescription).toBe(search?.description);
  expect(ledgerDescription).toBe(ledgerSearch?.description);
});

test("0681 /docs/search has no horizontal page overflow at 375px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/docs/search");
  const size = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(size.scrollWidth, JSON.stringify(size)).toBeLessThanOrEqual(size.clientWidth);
});

test("the command table keeps room for its last column at 375px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/docs/search");
  const table = page.locator("table.trust-table--commands");
  await expect(table).toHaveCSS("min-width", "780px");
  await expect(table.locator("tbody td code").first()).toHaveCSS("white-space", "nowrap");
});
