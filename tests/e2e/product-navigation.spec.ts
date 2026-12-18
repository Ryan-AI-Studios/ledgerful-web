import { createHash } from "node:crypto";
import type { TestInfo } from "@playwright/test";
import { expect, test } from "./fixtures";
import { mainNavigation } from "../../src/lib/content/navigation";
import { primaryNavigation } from "./routes";

async function attach(target: { screenshot(): Promise<Buffer> }, testInfo: TestInfo, name: string) {
  const body = await target.screenshot();
  const screenshotFile = `${createHash("sha1").update(body).digest("hex")}.png`;
  await testInfo.attach(`${name}.png`, { body, contentType: "image/png" });
  await testInfo.attach(`${name}.json`, {
    body: JSON.stringify({ probe: "0680-navigation", name, screenshotFile }),
    contentType: "application/json",
  });
}

const productHeading = "Start from the task you have.";

test("0680 the e2e navigation list equals the site navigation", () => {
  expect(primaryNavigation.map(({ href, label }) => ({ href, label }))).toEqual(mainNavigation);
  expect(primaryNavigation.find((item) => item.label === "Product")?.href).toBe("/product");
});

test("0680 the header Product link opens /product and is current there", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Primary navigation" });
  const link = nav.getByRole("link", { name: "Product", exact: true });
  await expect(link).toHaveAttribute("href", "/product");
  await expect(link).not.toHaveAttribute("aria-current", "page");
  await link.click();
  await expect(page).toHaveURL(/\/product$/);
  await expect(page.locator("h1")).toHaveText(productHeading);
  await expect(nav.getByRole("link", { name: "Product", exact: true })).toHaveAttribute("aria-current", "page");
});

for (const width of [320, 375, 768] as const) {
  test(`0680 the menu Product link opens /product at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 812 });
    await page.goto("/");
    await page.locator(".theme-toggle--compact[data-theme-choice]").waitFor({ state: "attached" });
    await page.locator(".site-header summary.site-menu-toggle").click();
    const link = page
      .getByRole("navigation", { name: "Primary navigation" })
      .getByRole("link", { name: "Product", exact: true });
    await expect(link).toBeVisible();
    await attach(page, testInfo, `product-menu-${width}`);
    await link.click();
    await expect(page).toHaveURL(/\/product$/);
    await expect(page.locator("h1")).toHaveText(productHeading);
    await expect(page.locator("details.site-menu")).not.toHaveAttribute("open", "");
  });
}

for (const width of [1280, 375] as const) {
  test(`0680 the footer Product link opens /product at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width < 1000 ? 812 : 900 });
    await page.goto("/");
    const footer = page.getByRole("contentinfo");
    const link = footer.getByRole("link", { name: "Product", exact: true });
    await expect(link).toHaveAttribute("href", "/product");
    await link.scrollIntoViewIfNeeded();
    await attach(footer, testInfo, `product-footer-${width}`);
    await link.click();
    await expect(page).toHaveURL(/\/product$/);
    await expect(page.locator("h1")).toHaveText(productHeading);
  });
}

test("0680 the header and footer Product links work with JavaScript disabled", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.goto("/");
  await page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: "Product", exact: true }).click();
  await expect(page).toHaveURL(/\/product$/);
  await expect(page.locator("h1")).toHaveText(productHeading);
  await page.goto("/");
  await page.getByRole("contentinfo").getByRole("link", { name: "Product", exact: true }).click();
  await expect(page).toHaveURL(/\/product$/);
  await expect(page.locator("h1")).toHaveText(productHeading);
  await context.close();
});

test("0680 the compact Menu reaches /product with JavaScript disabled", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 375, height: 812 } });
  const page = await context.newPage();
  await page.goto("/");
  await page.locator(".site-header summary.site-menu-toggle").click();
  await page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: "Product", exact: true }).click();
  await expect(page).toHaveURL(/\/product$/);
  await expect(page.locator("h1")).toHaveText(productHeading);
  await context.close();
});

test("0680 the home page keeps its #pillars section", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/#pillars");
  await expect(page.locator("#pillars")).toHaveCount(1);
  await expect(page.locator("#pillars h2")).toHaveText("What Ledgerful does");
  await expect(page.locator("#pillars h2")).toBeInViewport();
});
