import AxeBuilder from "@axe-core/playwright";
import { createHash } from "node:crypto";
import type { Page, TestInfo } from "@playwright/test";
import { expect, test } from "./fixtures";
import { primaryNavigation } from "./routes";

const themes = ["dark", "light"] as const;
type Theme = (typeof themes)[number];

type Box = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
};

const controls = {
  brand: ".site-header .brand-mark",
  menu: ".site-header summary.site-menu-toggle",
  install: ".site-header .header-install",
} as const;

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

async function boxesOf(page: Page, selectors: Record<string, string>) {
  return page.evaluate((entries) => {
    const out: Record<string, Box | null> = {};
    for (const [key, selector] of Object.entries(entries)) {
      const element = document.querySelector(selector);
      if (!element) {
        out[key] = null;
        continue;
      }
      const rect = element.getBoundingClientRect();
      out[key] = {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      };
    }
    return out;
  }, selectors);
}

function required(box: Box | null | undefined, name: string): Box {
  if (!box) throw new Error(`${name} was not rendered`);
  return box;
}

function overlaps(a: Box, b: Box) {
  return a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
}

async function pageSize(page: Page) {
  return page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
}

async function attachView(page: Page, testInfo: TestInfo, name: string) {
  const body = await page.screenshot();
  const screenshotFile = `${createHash("sha1").update(body).digest("hex")}.png`;
  await testInfo.attach(`${name}.png`, { body, contentType: "image/png" });
  await testInfo.attach(`${name}.json`, {
    body: JSON.stringify({ probe: "0672-header", name, screenshotFile }),
    contentType: "application/json",
  });
}

// 1. The closed header is one row: wordmark, Menu, Install.
for (const theme of themes) {
  for (const width of [360, 375, 390, 768] as const) {
    test(`0672 header is one closed row at ${width}px in ${theme}`, async ({ page }, testInfo) => {
      await openHome(page, width, theme);
      await expect(page.locator(controls.menu)).toBeVisible();
      await expect(page.locator(".site-menu-panel")).toBeHidden();
      await expect(page.locator(".site-nav")).toBeHidden();

      const boxes = await boxesOf(page, { header: ".site-header", ...controls });
      const header = required(boxes.header, "header");
      const brand = required(boxes.brand, "brand");
      const menu = required(boxes.menu, "menu");
      const install = required(boxes.install, "install");

      expect(header.height, JSON.stringify(boxes)).toBeLessThanOrEqual(88);
      // One row: every control shares a horizontal band.
      expect(Math.max(brand.top, menu.top, install.top), JSON.stringify(boxes)).toBeLessThan(
        Math.min(brand.bottom, menu.bottom, install.bottom),
      );
      expect(brand.right, JSON.stringify(boxes)).toBeLessThanOrEqual(menu.left + 0.5);
      expect(menu.right, JSON.stringify(boxes)).toBeLessThanOrEqual(install.left + 0.5);
      for (const [name, box] of [["brand", brand], ["menu", menu], ["install", install]] as const) {
        expect(box.width, `${name} is narrower than 44px: ${JSON.stringify(boxes)}`).toBeGreaterThanOrEqual(44);
        expect(box.height, `${name} is shorter than 44px: ${JSON.stringify(boxes)}`).toBeGreaterThanOrEqual(44);
      }

      const size = await pageSize(page);
      expect(size.scrollWidth, JSON.stringify(size)).toBeLessThanOrEqual(size.clientWidth);
      await attachView(page, testInfo, `header-closed-${width}-${theme}`);
    });
  }
}

// 2. At 320px and at 200% text the controls reflow with no clipping or overlap.
const reflowCases = [
  { label: "320px", width: 320, rootFontSize: null },
  { label: "375px with 200% text", width: 375, rootFontSize: "200%" },
] as const;

for (const theme of themes) {
  for (const { label, width, rootFontSize } of reflowCases) {
    test(`0672 header reflows without clipping at ${label} in ${theme}`, async ({ page }, testInfo) => {
      await openHome(page, width, theme);
      if (rootFontSize) {
        await page.evaluate((value) => {
          document.documentElement.style.fontSize = value;
        }, rootFontSize);
      }

      const boxes = await boxesOf(page, { header: ".site-header", ...controls });
      const header = required(boxes.header, "header");
      const brand = required(boxes.brand, "brand");
      const menu = required(boxes.menu, "menu");
      const install = required(boxes.install, "install");

      const dimensions = await page.evaluate(() => ({
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        offenders: [...document.body.querySelectorAll<HTMLElement>("*")]
          .filter(
            (element) =>
              getComputedStyle(element).overflowX === "visible" &&
              element.getBoundingClientRect().right > document.documentElement.clientWidth + 1,
          )
          .slice(0, 8)
          .map((element) => ({
            tag: element.tagName,
            className: element.className,
            text: element.textContent?.trim().slice(0, 80),
            right: Math.round(element.getBoundingClientRect().right),
          })),
      }));

      for (const [name, box] of [["brand", brand], ["menu", menu], ["install", install]] as const) {
        expect(box.left, `${name} starts left of the viewport: ${JSON.stringify(boxes)}`).toBeGreaterThanOrEqual(-0.5);
        expect(box.right, `${name} ends right of ${dimensions.clientWidth}px: ${JSON.stringify(boxes)}`).toBeLessThanOrEqual(
          dimensions.clientWidth + 0.5,
        );
        expect(box.width, `${name} has no rendered width: ${JSON.stringify(boxes)}`).toBeGreaterThan(0);
      }
      for (const [first, second] of [[brand, menu], [menu, install], [brand, install]] as const) {
        expect(overlaps(first, second), JSON.stringify(boxes)).toBe(false);
      }
      expect(header.top, JSON.stringify(boxes)).toBeLessThanOrEqual(Math.min(brand.top, menu.top, install.top) + 0.5);
      expect(header.bottom, JSON.stringify(boxes)).toBeGreaterThanOrEqual(
        Math.max(brand.bottom, menu.bottom, install.bottom) - 0.5,
      );

      expect(
        dimensions.scrollWidth,
        JSON.stringify({
          clientWidth: dimensions.clientWidth,
          scrollWidth: dimensions.scrollWidth,
          offenders: dimensions.offenders,
        }),
      ).toBeLessThanOrEqual(dimensions.clientWidth);
      await attachView(page, testInfo, `header-reflow-${width}-${theme}`);
    });
  }
}

// 3. Escape closes and returns focus; Enter and Space open the native summary.
test("0672 menu opens and closes from the keyboard and returns focus", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openHome(page, 375, "dark");
  const summary = page.locator(controls.menu);
  const details = page.locator("details.site-menu");

  await summary.focus();
  await expect(summary).toBeFocused();
  const outline = await summary.evaluate((element) => {
    const style = getComputedStyle(element);
    return { style: style.outlineStyle, width: style.outlineWidth };
  });
  expect(outline.style).not.toBe("none");
  expect(Number.parseFloat(outline.width)).toBeGreaterThanOrEqual(2);

  await page.keyboard.press("Enter");
  await expect(details).toHaveAttribute("open", "");
  await expect(page.locator(".site-menu-panel")).toBeVisible();

  await page.keyboard.press("Tab");
  await expect(page.locator(".site-menu-panel .site-nav a").first()).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(details).not.toHaveAttribute("open", "");
  await expect(summary).toBeFocused();
  await expect(page.locator(".site-menu-panel")).toBeHidden();

  await page.keyboard.press("Space");
  await expect(details).toHaveAttribute("open", "");
  await page.keyboard.press("Escape");
  await expect(details).not.toHaveAttribute("open", "");
  await expect(summary).toBeFocused();

  const transition = await summary.evaluate((element) => getComputedStyle(element).transitionDuration);
  expect(Number.parseFloat(transition)).toBeLessThanOrEqual(0.0001);
});

// 4. Every destination in the panel is reachable and a link choice closes it.
test("0672 menu reaches every destination and closes after a choice", async ({ page }) => {
  await openHome(page, 375, "light");
  await page.locator(controls.menu).click();

  const nav = page.getByRole("navigation", { name: "Primary navigation" });
  for (const item of primaryNavigation) {
    const link = nav.getByRole("link", { name: item.label, exact: true });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", item.href);
    const box = await link.boundingBox();
    expect(box, `${item.label} has no box`).not.toBeNull();
    expect(box!.height, `${item.label} is shorter than 44px`).toBeGreaterThanOrEqual(44);
  }

  const github = page.locator(".site-menu-panel").getByRole("link", { name: "GitHub repository", exact: true });
  await expect(github).toBeVisible();
  const githubBox = await github.boundingBox();
  expect(githubBox, "GitHub link has no box").not.toBeNull();
  expect(githubBox!.width, "GitHub link is narrower than 44px").toBeGreaterThanOrEqual(44);
  expect(githubBox!.height, "GitHub link is shorter than 44px").toBeGreaterThanOrEqual(44);

  const toggle = page.locator(".site-menu-panel .theme-toggle--compact[data-theme-choice]");
  await expect(toggle).toBeVisible();
  const toggleBox = await toggle.boundingBox();
  expect(toggleBox, "theme toggle has no box").not.toBeNull();
  expect(toggleBox!.height, "theme toggle is shorter than 44px").toBeGreaterThanOrEqual(44);
  expect((await toggle.textContent()) ?? "").toMatch(/theme/i);

  await nav.getByRole("link", { name: "Docs", exact: true }).click();
  await expect(page).toHaveURL(/\/docs$/);
  await expect(page.locator("details.site-menu")).not.toHaveAttribute("open", "");
  await expect(page.locator(controls.menu)).toBeVisible();
});

// 5. A same-page link still closes the menu.
test("0672 same-page menu link closes the menu", async ({ page }) => {
  await openHome(page, 375, "dark");
  // 0680: Product opens /product, so the same-page case starts on /product.
  await page.goto("/product");
  await page.locator(".theme-toggle--compact[data-theme-choice]").waitFor({ state: "attached" });
  await page.locator(controls.menu).click();
  await expect(page.locator("details.site-menu")).toHaveAttribute("open", "");
  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("link", { name: "Product", exact: true })
    .click();
  await expect(page.locator("details.site-menu")).not.toHaveAttribute("open", "");
  await expect(page).toHaveURL(/\/product$/);
});

// 6. A pointer press outside the header closes the menu.
test("0672 outside press closes the menu", async ({ page }) => {
  await openHome(page, 375, "dark");
  await page.locator(controls.menu).click();
  await expect(page.locator("details.site-menu")).toHaveAttribute("open", "");
  // (2, 77) is in the page's left gutter. The header is a centred shell: at
  // 640px and below it is calc(100% - 28px) wide, so its left edge is at least
  // 14px; above 640px the clamp() keeps at least a 32px total gutter. The hero
  // shares the same shell edge. At 375px the 56px wordmark plus 8px header
  // padding puts the header bottom at 72px, so y = 77 is in the hero's 10px top
  // padding, above its first child and left of its box. No link can be there,
  // now or when hero content changes, because links sit inside that shell and
  // below the padding.
  await page.mouse.click(2, 77);
  await expect(page.locator("details.site-menu")).not.toHaveAttribute("open", "");
});

// 7. Focus leaving the header closes the menu.
test("0672 focus leaving the header closes the menu", async ({ page }) => {
  await openHome(page, 375, "dark");
  await page.locator(controls.menu).click();
  await expect(page.locator("details.site-menu")).toHaveAttribute("open", "");
  await page.locator(".site-header .header-install").focus();
  await page.keyboard.press("Tab");
  await expect(page.locator("details.site-menu")).not.toHaveAttribute("open", "");
});

// 8. Axe finds no WCAG A or AA violation with the menu closed or open.
for (const theme of themes) {
  test(`0672 header menu has no WCAG A or AA violations closed and open in ${theme}`, async ({ page }) => {
    await openHome(page, 375, theme);

    const closed = await new AxeBuilder({ page })
      .include(".site-header")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      closed.violations.map(({ id, impact, nodes }) => ({
        id,
        impact,
        targets: nodes.map((node) => node.target),
      })),
      `closed menu in ${theme} theme`,
    ).toEqual([]);

    await page.locator(controls.menu).click();
    await expect(page.locator(".site-menu-panel")).toBeVisible();
    const open = await new AxeBuilder({ page })
      .include(".site-header")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      open.violations.map(({ id, impact, nodes }) => ({
        id,
        impact,
        targets: nodes.map((node) => node.target),
      })),
      `open menu in ${theme} theme`,
    ).toEqual([]);
  });
}

// 9. The open panel stays inside the viewport, scrolls inside, and paints on top.
for (const theme of themes) {
  for (const width of [320, 375, 768] as const) {
    test(`0672 open menu fits the viewport at ${width}px in ${theme}`, async ({ page }, testInfo) => {
      await openHome(page, width, theme);
      await page.locator(controls.menu).click();
      await expect(page.locator(".site-menu-panel")).toBeVisible();

      const boxes = await boxesOf(page, { panel: ".site-menu-panel", header: ".site-header" });
      const panel = required(boxes.panel, "panel");
      const header = required(boxes.header, "header");
      const size = await pageSize(page);
      const viewport = page.viewportSize();
      expect(viewport, "a viewport size is required").not.toBeNull();

      expect(panel.left, JSON.stringify(boxes)).toBeGreaterThanOrEqual(-0.5);
      expect(panel.right, JSON.stringify(boxes)).toBeLessThanOrEqual(size.clientWidth + 0.5);
      expect(panel.top, JSON.stringify(boxes)).toBeGreaterThanOrEqual(header.bottom - 0.5);
      expect(panel.height, JSON.stringify(boxes)).toBeLessThanOrEqual(viewport!.height * 0.8 + 1);
      expect(size.scrollWidth, JSON.stringify(size)).toBeLessThanOrEqual(size.clientWidth);

      const onTop = await page.evaluate(() => {
        const panel = document.querySelector(".site-menu-panel");
        if (!panel) return false;
        const rect = panel.getBoundingClientRect();
        return panel.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + 20));
      });
      expect(onTop, "the open panel is covered by page content").toBe(true);

      await attachView(page, testInfo, `header-open-${width}-${theme}`);
    });
  }
}

// 10. Without hydration the summary still opens and closes natively.
test("0672 menu works with hydration blocked", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await context.route("**/_next/static/**/*.js", (route) => route.abort());
  const page = await context.newPage();
  const details = page.locator("details.site-menu");
  const summary = page.locator(controls.menu);

  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(summary).toBeVisible();
  await expect(page.locator(".site-menu-panel")).toBeHidden();

  await summary.click();
  await expect(details).toHaveAttribute("open", "");
  const links = page.locator(".site-nav a");
  await expect(links).toHaveCount(primaryNavigation.length);
  for (let index = 0; index < primaryNavigation.length; index += 1) {
    await expect(links.nth(index)).toBeVisible();
  }
  await expect(page.locator(".header-github")).toBeVisible();
  await expect(page.locator(".header-install")).toBeVisible();

  await summary.click();
  await expect(details).not.toHaveAttribute("open", "");
  await context.close();
});

// 11. Desktop keeps the inline row, in DOM order and without the menu toggle.
for (const width of [1280, 1440] as const) {
  test(`0672 desktop header keeps the inline navigation at ${width}px`, async ({ page }) => {
    await openHome(page, width, "dark", 900);
    await expect(page.locator("details.site-menu")).toBeHidden();

    const nav = page.getByRole("navigation", { name: "Primary navigation" });
    await expect(nav).toBeVisible();
    await expect(nav.getByRole("link")).toHaveCount(primaryNavigation.length);
    for (const item of primaryNavigation) {
      await expect(nav.getByRole("link", { name: item.label, exact: true })).toBeVisible();
    }
    await expect(page.locator(".site-header .header-github")).toBeVisible();
    await expect(page.locator(".theme-toggle--compact[data-theme-choice]")).toBeVisible();
    await expect(page.locator(".site-header .header-install")).toBeVisible();

    const position = await page.locator(".site-menu-panel").evaluate((element) => getComputedStyle(element).position);
    expect(position).toBe("static");

    const boxes = await boxesOf(page, {
      brand: controls.brand,
      nav: ".site-header .site-nav",
      github: ".site-header .header-github",
      toggle: ".theme-toggle--compact[data-theme-choice]",
      install: controls.install,
      header: ".site-header",
    });
    const brand = required(boxes.brand, "brand");
    const navBox = required(boxes.nav, "nav");
    const github = required(boxes.github, "github");
    const toggle = required(boxes.toggle, "toggle");
    const install = required(boxes.install, "install");

    expect(brand.right, JSON.stringify(boxes)).toBeLessThanOrEqual(navBox.left + 1);
    expect(navBox.right, JSON.stringify(boxes)).toBeLessThanOrEqual(github.left + 1);
    expect(github.right, JSON.stringify(boxes)).toBeLessThanOrEqual(toggle.left + 1);
    expect(toggle.right, JSON.stringify(boxes)).toBeLessThanOrEqual(install.left + 1);
    expect(required(boxes.header, "header").height, JSON.stringify(boxes)).toBeLessThanOrEqual(140);
  });
}
