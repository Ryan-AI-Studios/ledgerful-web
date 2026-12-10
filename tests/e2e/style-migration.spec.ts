import { chromium } from "@playwright/test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "./fixtures";

test("architecture telemetry link keeps its accent color on hover", async ({ page }) => {
  await page.goto("/architecture");
  const link = page.getByRole("link", { name: "the security architecture page", exact: true });
  const color = await link.evaluate((element) => getComputedStyle(element).color);
  await link.hover();
  await expect.poll(() => link.evaluate((element) => element.matches(":hover"))).toBe(true);
  await expect(link).toHaveCSS("color", color);
});

test("security detail spacing survives responsive, theme, print, and reduced-motion modes", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ledgerful-theme", "system"));
  for (const { width, theme } of [
    { width: 375, theme: "dark" },
    { width: 1280, theme: "light" },
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce", media: "screen" });
    await page.goto("/docs/security");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);

    // The original inline declarations override the existing inventory rule's 8px margin.
    const inventory = page.locator(".network-inventory");
    await expect(inventory).toHaveCSS("margin-top", "32px");
    // Inventory remains present in both themes and viewport widths.
    await expect(inventory.getByRole("heading", { name: "Update checks" })).toBeVisible();

    await page.emulateMedia({ media: "print", reducedMotion: "reduce" });
    await expect(inventory).toHaveCSS("margin-top", "32px");
    await expect(page.locator(".trust-dataflow-print .print-flow-zone--optional")).toHaveCSS("margin-top", "12px");
  }
});

test("offline verifier loads its sibling stylesheet without network access", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const networkRequests: string[] = [];
    page.on("request", (request) => {
      if (/^https?:/.test(request.url())) networkRequests.push(request.url());
    });
    await page.goto(pathToFileURL(resolve("public/ledger/verifier.html")).href);
    await expect(page.locator('link[rel="stylesheet"][href="verifier.css"]')).toHaveCount(1);
    await expect(page.locator("body")).toHaveCSS("margin", "32px");
    const status = page.locator("#status");
    await expect(status).toHaveCSS("font-weight", "700");
    const stylesheetUrl = await page.locator('link[rel="stylesheet"]').evaluate(
      (link: HTMLLinkElement) => link.sheet?.href,
    );
    expect(stylesheetUrl).toBe(pathToFileURL(resolve("public/ledger/verifier.css")).href);
    expect(networkRequests).toEqual([]);
  } finally {
    await browser.close();
  }
});
