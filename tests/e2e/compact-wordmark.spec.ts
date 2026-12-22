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
    const fullSize: string[] = [];
    page.on("request", (request) => {
      const { pathname } = new URL(request.url());
      if (/^\/brand\/banner-(dark|light)-960\.webp$/.test(pathname)) fullSize.push(pathname);
    });
    await openHome(page, 375, theme);
    await page.waitForLoadState("load");
    expect(fullSize, "a phone must not download the full-size mark before the footer is near").toEqual(
      [],
    );

    await page.locator(".footer-brand").scrollIntoViewIfNeeded();
    await expect
      .poll(async () => visible(await wordmarks(page, ".footer-brand")).map((mark) => mark.naturalWidth))
      .toContain(960);

    const marks = await wordmarks(page, ".footer-brand");
    const shown = visible(marks);
    expect(shown, JSON.stringify(marks)).toHaveLength(1);
    expect(new URL(shown[0].currentSrc).pathname, JSON.stringify(marks)).toBe(
      `/brand/banner-${theme}-960.webp`,
    );
    expect(fullSize, "only the shown theme's footer mark may download").toEqual([
      `/brand/banner-${theme}-960.webp`,
    ]);
  });
}

// 4. Without JavaScript the theme bootstrap in layout.tsx never runs, so
// <html> never receives data-theme (it is deliberately not a React prop —
// see the comments in layout.tsx and theme.ts). The wordmark rules therefore
// fall back to their bare defaults: `.brand-banner-img--dark` is
// `display: block` and `.brand-banner-img--light` is `display: none`
// (globals.css), and the only switch is the `html[data-theme="light"]`
// override. So the OS colour scheme cannot change which wordmark paints
// before script runs: no-JS is always the dark asset. These cases pin that
// behaviour for both colour schemes, at phone and desktop widths.
const noJsCases = [
  // /brand/banner-${theme}-compact.webp with theme "dark" (brand-mark.tsx:41).
  { width: 375, height: 812, naturalWidth: 396, expectedPath: "/brand/banner-dark-compact.webp" },
  // /brand/banner-${theme}-960.webp with theme "dark" (brand-mark.tsx:23).
  { width: 1280, height: 812, naturalWidth: 960, expectedPath: "/brand/banner-dark-960.webp" },
] as const;

test.describe("compact wordmark without JavaScript", () => {
  for (const colorScheme of themes) {
    for (const { width, height, naturalWidth, expectedPath } of noJsCases) {
      test(`0672b no-script ${colorScheme} scheme paints the default dark wordmark at ${width}px`, async ({
        browser,
      }) => {
        const context = await browser.newContext({
          javaScriptEnabled: false,
          colorScheme,
          viewport: { width, height },
        });

        try {
          const page = await context.newPage();
          await page.goto("/");

          // The blocking theme script is JavaScript, so it never wrote
          // data-theme and the CSS default (dark) applies.
          await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.*/);
          // The context did ask the OS for the requested scheme; the page
          // ignoring it is the behaviour under test, not a broken context.
          await expect
            .poll(() => page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches))
            .toBe(colorScheme === "dark");

          // Both theme variants are server-rendered inside the header <picture>.
          await expect(page.locator(".site-header .brand-banner img")).toHaveCount(2);

          await expect
            .poll(
              async () =>
                visible(await wordmarks(page, ".site-header")).map((mark) => mark.naturalWidth),
              { message: "the painted header wordmark should finish loading" },
            )
            .toContain(naturalWidth);

          const marks = await wordmarks(page, ".site-header");
          expect(marks, JSON.stringify(marks)).toHaveLength(2);
          const shown = visible(marks);
          expect(shown, JSON.stringify(marks)).toHaveLength(1);

          const [mark] = shown;
          expect(new URL(mark.currentSrc).pathname, JSON.stringify(marks)).toBe(expectedPath);
          expect(mark.width, JSON.stringify(marks)).toBeGreaterThan(0);
          expect(mark.height, JSON.stringify(marks)).toBeGreaterThan(0);

          // The link keeps its accessible name even with no hydration.
          await expect(
            page.locator(".site-header").getByRole("link", { name: "Ledgerful home" }),
          ).toBeVisible();
        } finally {
          await context.close();
        }
      });
    }
  }
});
