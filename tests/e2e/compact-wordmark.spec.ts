import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const themes = ["dark", "light"] as const;
type Theme = (typeof themes)[number];

type Wordmark = {
  display: string;
  currentSrc: string;
  width: number;
  height: number;
  naturalWidth: number;
};

async function openHome(page: Page, width: number, theme: Theme, height = 812) {
  await page.addInitScript((value) => localStorage.setItem("ledgerful-theme", value), theme);
  await page.setViewportSize({ width, height });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  // The real theme toggle exists only after hydration, so the header effects are attached.
  await page.locator(".theme-toggle--compact[data-theme-choice]").waitFor({ state: "attached" });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

async function wordmarks(page: Page, scope: string) {
  return page.evaluate((selector) => {
    return [...document.querySelectorAll<HTMLImageElement>(selector)].map((image) => {
      const rect = image.getBoundingClientRect();
      return {
        display: getComputedStyle(image).display,
        currentSrc: image.currentSrc,
        width: rect.width,
        height: rect.height,
        naturalWidth: image.naturalWidth,
      };
    });
  }, `${scope} .brand-banner-img`);
}

function visible(marks: Wordmark[]) {
  return marks.filter((mark) => mark.display !== "none" && mark.width > 0 && mark.height > 0);
}

// 1. At 375px the header paints the compact, individually cropped wordmark.
for (const theme of themes) {
  test(`0672b phone header uses the compact ${theme} wordmark at 375px`, async ({ page }) => {
    await openHome(page, 375, theme);

    await expect
      .poll(async () => visible(await wordmarks(page, ".site-header")).map((mark) => mark.naturalWidth))
      .toContain(396);

    const marks = await wordmarks(page, ".site-header");
    expect(marks, JSON.stringify(marks)).toHaveLength(2);
    const shown = visible(marks);
    expect(shown, JSON.stringify(marks)).toHaveLength(1);

    const [mark] = shown;
    expect(new URL(mark.currentSrc).pathname, JSON.stringify(marks)).toBe(
      `/brand/banner-${theme}-compact.webp`,
    );
    expect(mark.height, JSON.stringify(marks)).toBeCloseTo(56, 1);
    expect(mark.width, JSON.stringify(marks)).toBeGreaterThanOrEqual(120);
    expect(mark.width, JSON.stringify(marks)).toBeLessThanOrEqual(140);
  });
}

// 2. Desktop keeps the full 960 banner.
for (const theme of themes) {
  test(`0672b desktop header uses the 960 ${theme} wordmark at 1440px`, async ({ page }) => {
    await openHome(page, 1440, theme, 900);

    await expect
      .poll(async () => visible(await wordmarks(page, ".site-header")).map((mark) => mark.naturalWidth))
      .toContain(960);

    const marks = await wordmarks(page, ".site-header");
    const shown = visible(marks);
    expect(shown, JSON.stringify(marks)).toHaveLength(1);
    expect(new URL(shown[0].currentSrc).pathname, JSON.stringify(marks)).toBe(
      `/brand/banner-${theme}-960.webp`,
    );
  });
}

// 3. The footer keeps the full 960 banner on phones.
for (const theme of themes) {
  test(`0672b phone footer keeps the 960 ${theme} wordmark at 375px`, async ({ page }) => {
    await openHome(page, 375, theme);

    await expect
      .poll(async () => visible(await wordmarks(page, ".footer-brand")).map((mark) => mark.naturalWidth))
      .toContain(960);

    const marks = await wordmarks(page, ".footer-brand");
    const shown = visible(marks);
    expect(shown, JSON.stringify(marks)).toHaveLength(1);
    expect(new URL(shown[0].currentSrc).pathname, JSON.stringify(marks)).toBe(
      `/brand/banner-${theme}-960.webp`,
    );
  });
}
