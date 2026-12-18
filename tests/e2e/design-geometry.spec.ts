import { createHash } from "node:crypto";
import { expect, test } from "./fixtures";

// 0672 baseline probe. It records geometry and a first-screen screenshot and
// asserts only that the page does not overflow sideways, so it passes on both
// the pre-change and post-change header and the two runs can be compared.
const views = [
  { width: 320, height: 812 },
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
] as const;

const selectors = {
  header: ".site-header",
  brand: ".site-header .brand-mark",
  nav: ".site-header .site-nav",
  install: ".site-header .header-install",
  h1: "#hero h1",
  primaryCta: "#hero .button-primary",
  proof: ".change-example-summary",
};

type Box = {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
};

for (const theme of ["dark", "light"] as const) {
  for (const { width, height } of views) {
    test(`0672 geometry probe ${width}x${height} in ${theme}`, async ({ page }, testInfo) => {
      await page.addInitScript((value) => localStorage.setItem("ledgerful-theme", value), theme);
      await page.setViewportSize({ width, height });
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await page.locator(".theme-toggle--compact[data-theme-choice]").waitFor({ state: "attached" });
      await page.evaluate(async () => {
        await document.fonts.ready;
      });

      const metrics = await page.evaluate((entries) => {
        const round = (value: number) => Number(value.toFixed(1));
        const boxes: Record<string, Box | null> = {};
        for (const [key, selector] of Object.entries(entries)) {
          const element = document.querySelector(selector);
          if (!element) {
            boxes[key] = null;
            continue;
          }
          const rect = element.getBoundingClientRect();
          boxes[key] = {
            top: round(rect.top + window.scrollY),
            bottom: round(rect.bottom + window.scrollY),
            left: round(rect.left),
            right: round(rect.right),
            width: round(rect.width),
            height: round(rect.height),
          };
        }
        return {
          clientWidth: document.documentElement.clientWidth,
          scrollWidth: document.documentElement.scrollWidth,
          boxes,
        };
      }, selectors);

      const png = await page.screenshot();
      const screenshotFile = `${createHash("sha1").update(png).digest("hex")}.png`;
      await testInfo.attach(`geometry-${width}-${theme}.png`, { body: png, contentType: "image/png" });
      await testInfo.attach(`geometry-${width}-${theme}.json`, {
        body: JSON.stringify({ probe: "0672-geometry", width, height, theme, screenshotFile, ...metrics }, null, 2),
        contentType: "application/json",
      });

      expect(metrics.scrollWidth, JSON.stringify(metrics)).toBeLessThanOrEqual(metrics.clientWidth);
      expect(metrics.boxes.header).not.toBeNull();
      expect(metrics.boxes.h1).not.toBeNull();
    });
  }
}
