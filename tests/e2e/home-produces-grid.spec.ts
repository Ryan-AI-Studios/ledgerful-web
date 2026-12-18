import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const headings = [
  "Change Evidence",
  "Dependency changes",
  "Verification and test results",
  "Evidence export · July 2026 sample",
];

type Box = {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
};

type GridMetrics = {
  grid: Box;
  columnGap: number;
  articles: Box[];
};

async function openHome(page: Page, width: number, height: number) {
  await page.addInitScript(() => localStorage.setItem("ledgerful-theme", "dark"));
  await page.setViewportSize({ width, height });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  // The real theme toggle exists only after hydration, so the header effects are attached.
  await page.locator(".theme-toggle--compact[data-theme-choice]").waitFor({ state: "attached" });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

async function gridMetrics(page: Page): Promise<GridMetrics> {
  return page.evaluate(() => {
    const round = (value: number) => Number(value.toFixed(2));
    const toBox = (element: Element): Box => {
      const rect = element.getBoundingClientRect();
      return {
        top: round(rect.top + window.scrollY),
        bottom: round(rect.bottom + window.scrollY),
        left: round(rect.left),
        right: round(rect.right),
        width: round(rect.width),
        height: round(rect.height),
      };
    };
    const grid = document.querySelector("#produces .produces-grid");
    if (!grid) throw new Error("missing #produces .produces-grid");
    return {
      grid: toBox(grid),
      columnGap: Number.parseFloat(getComputedStyle(grid).columnGap) || 0,
      articles: [...grid.querySelectorAll(":scope > article")].map(toBox),
    };
  });
}

test("home produces grid lays out Dependency changes 2x1 above a 1x1 pair at 1280x900", async ({
  page,
}) => {
  await openHome(page, 1280, 900);

  const renderedHeadings = await page
    .locator("#produces .produces-grid > article h3")
    .allTextContents();
  expect(renderedHeadings.map((text) => text.trim())).toEqual(headings);

  const { grid, columnGap, articles } = await gridMetrics(page);
  expect(articles, JSON.stringify({ grid, articles })).toHaveLength(4);
  const [changeEvidence, dependencyChanges, verification, evidenceExport] = articles;

  // Change Evidence and Dependency changes each span the full grid width.
  expect(Math.abs(changeEvidence.width - grid.width), JSON.stringify(articles)).toBeLessThanOrEqual(1);
  expect(Math.abs(dependencyChanges.width - grid.width), JSON.stringify(articles)).toBeLessThanOrEqual(1);

  // Verification and Evidence export share the row below Dependency changes.
  const halfColumn = (grid.width - columnGap) / 2;
  expect(verification.top).toBeGreaterThanOrEqual(dependencyChanges.bottom - 1);
  expect(evidenceExport.top).toBeGreaterThanOrEqual(dependencyChanges.bottom - 1);
  expect(Math.abs(verification.top - evidenceExport.top), JSON.stringify(articles)).toBeLessThanOrEqual(1);
  expect(Math.abs(verification.width - halfColumn), JSON.stringify(articles)).toBeLessThanOrEqual(1);
  expect(Math.abs(evidenceExport.width - halfColumn), JSON.stringify(articles)).toBeLessThanOrEqual(1);
  expect(verification.left, JSON.stringify(articles)).toBeLessThan(evidenceExport.left);
});

test("home produces grid stacks all four articles in one column at 375x812", async ({ page }) => {
  await openHome(page, 375, 812);

  const renderedHeadings = await page
    .locator("#produces .produces-grid > article h3")
    .allTextContents();
  expect(renderedHeadings.map((text) => text.trim())).toEqual(headings);

  const { grid, articles } = await gridMetrics(page);
  expect(articles, JSON.stringify({ grid, articles })).toHaveLength(4);

  for (const [index, article] of articles.entries()) {
    expect(Math.abs(article.width - grid.width), JSON.stringify(articles)).toBeLessThanOrEqual(1);
    if (index > 0) {
      expect(article.top, JSON.stringify(articles)).toBeGreaterThanOrEqual(articles[index - 1].bottom - 1);
    }
  }
});
