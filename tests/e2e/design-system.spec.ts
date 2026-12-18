import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// 0672 component matrix. Computed-style invariants for text, code, links,
// cards, controls and focus on two routes in both themes. Colour values are not
// compared (they are oklch strings); contrast stays with the existing axe loop
// in public-site.spec.ts.

const themes = ["dark", "light"] as const;
type Theme = (typeof themes)[number];

type Row =
  | { kind: "text" | "code"; selector: string; font: RegExp }
  | { kind: "link"; selector: string }
  | { kind: "card"; selector: string }
  | { kind: "control"; selector: string; focus: boolean };

const matrix: Record<string, Row[]> = {
  "/": [
    { kind: "text", selector: ".hero-subhead", font: /Archivo/ },
    { kind: "code", selector: "main code", font: /JetBrains Mono/ },
    { kind: "link", selector: ".inline-link" },
    { kind: "card", selector: ".pillar-card" },
    { kind: "card", selector: ".change-example-summary" },
    { kind: "card", selector: ".evidence-frame" },
    { kind: "control", selector: "#hero .button-primary", focus: true },
    { kind: "control", selector: "#hero .button-secondary", focus: true },
    { kind: "control", selector: ".site-header .header-install", focus: true },
    { kind: "control", selector: ".site-header .header-github", focus: true },
    { kind: "control", selector: ".theme-toggle--compact[data-theme-choice]", focus: true },
  ],
  "/install": [
    { kind: "code", selector: "main code", font: /JetBrains Mono/ },
    { kind: "link", selector: ".inline-link" },
    { kind: "control", selector: ".install-command-copy", focus: true },
  ],
};

async function openRoute(page: Page, route: string, theme: Theme, width = 1280, height = 900) {
  await page.addInitScript((value) => localStorage.setItem("ledgerful-theme", value), theme);
  await page.setViewportSize({ width, height });
  await page.goto(route);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await page.locator(".theme-toggle--compact[data-theme-choice]").waitFor({ state: "attached" });
}

// 1. Every matrix row holds in both themes. Failures are collected with
// expect.soft so one run lists every row that fails, not only the first.
for (const [route, rows] of Object.entries(matrix)) {
  for (const theme of themes) {
    test(`0672 component matrix on ${route} in ${theme}`, async ({ page }) => {
      await openRoute(page, route, theme);

      for (const row of rows) {
        const target = page.locator(row.selector).first();

        if (row.kind === "text" || row.kind === "code") {
          await expect.soft(target, `${row.selector} font-family`).toHaveCSS("font-family", row.font);
          if (row.kind === "text") {
            // Body text carries an explicit line box, not the UA "normal".
            await expect.soft(target, `${row.selector} line-height`).not.toHaveCSS("line-height", "normal");
          }
          continue;
        }

        if (row.kind === "link") {
          await expect.soft(target, `${row.selector} is underlined`).toHaveCSS(
            "text-decoration-line",
            /underline/,
          );
          continue;
        }

        if (row.kind === "card") {
          await expect.soft(target, `${row.selector} border-top-width`).toHaveCSS("border-top-width", "1px");
          await expect.soft(target, `${row.selector} border-top-left-radius`).toHaveCSS(
            "border-top-left-radius",
            "10px",
          );
          continue;
        }

        const box = await target.boundingBox();
        if (!box) {
          expect.soft(box, `${row.selector} was not rendered`).not.toBeNull();
          continue;
        }
        expect.soft(box.height, `${row.selector} height`).toBeGreaterThanOrEqual(44);
        expect.soft(box.width, `${row.selector} width`).toBeGreaterThanOrEqual(44);

        if (row.kind !== "control" || !row.focus) continue;
        if (row.selector === ".install-command-copy") {
          // The copy button ships disabled until it hydrates; the route helper
          // has already waited for the client mount.
          await expect(target).toBeEnabled();
        }
        await target.focus();
        await expect.soft(target, `${row.selector} focus`).toBeFocused();
        const outline = await target.evaluate((element) => {
          const style = getComputedStyle(element);
          return { style: style.outlineStyle, width: style.outlineWidth, color: style.outlineColor };
        });
        expect.soft(outline.style, `${row.selector} outline-style`).not.toBe("none");
        expect.soft(Number.parseFloat(outline.width), `${row.selector} outline-width`).toBeGreaterThanOrEqual(2);
        expect.soft(outline.color, `${row.selector} outline-color`).not.toBe("rgba(0, 0, 0, 0)");
      }
    });
  }
}

// 2. The three rules moved onto --card-pad keep their computed value.
// clamp(20px, 3vw, 28px) is 20px at 375px (3vw = 11.25px, below the floor) and
// 28px at 1280px (3vw = 38.4px, above the ceiling). One selector per CSS rule.
for (const width of [375, 1280] as const) {
  for (const theme of themes) {
    test(`0672 cards share one padding token at ${width}px in ${theme}`, async ({ page }) => {
      const expected = width === 375 ? "20px" : "28px";

      await openRoute(page, "/", theme, width);
      for (const selector of [".pillar-card"]) {
        await expect.soft(
          page.locator(selector).first(),
          `${selector} on / at ${width}px`,
        ).toHaveCSS("padding-top", expected);
      }
      // The hero example card uses the compact padding token reserved for it.
      await expect
        .soft(
          page.locator(".change-example-summary").first(),
          `.change-example-summary on / at ${width}px`,
        )
        .toHaveCSS("padding-top", width === 375 ? "14px" : "20px");

      await openRoute(page, "/editions", theme, width);
      await expect.soft(
        page.locator(".pricing-card").first(),
        `.pricing-card on /editions at ${width}px`,
      ).toHaveCSS("padding-top", expected);
    });
  }
}

// 3. :root declares the four shared tokens with their defined values.
test("0672 root declares the shared tokens", async ({ page }) => {
  await openRoute(page, "/", "dark");
  const tokens = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return {
      controlMin: style.getPropertyValue("--control-min").trim(),
      headerBrandHeightCompact: style.getPropertyValue("--header-brand-height-compact").trim(),
      cardPad: style.getPropertyValue("--card-pad").trim(),
      cardPadCompact: style.getPropertyValue("--card-pad-compact").trim(),
    };
  });
  expect(tokens.controlMin).toBe("44px");
  expect(tokens.headerBrandHeightCompact).toBe("56px");
  expect(tokens.cardPad).toMatch(/^clamp\(20px,\s*3vw,\s*28px\)$/);
  expect(tokens.cardPadCompact).toMatch(/^clamp\(14px,\s*2\.5vw,\s*20px\)$/);
});
