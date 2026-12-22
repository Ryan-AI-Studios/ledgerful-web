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

/** Highest contrast between a painted pixel of the area and the page background. */
async function strongestContrast(
  page: Page,
  clip: { x: number; y: number; width: number; height: number },
  background = "",
) {
  const image = (await page.screenshot({ clip, animations: "disabled" })).toString("base64");
  return page.evaluate(async ({ data, background }) => {
    const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("2D canvas unavailable");
    const linear = (channel: number) =>
      channel <= 10 ? channel / 255 / 12.92 : ((channel / 255 + 0.055) / 1.055) ** 2.4;
    const luminance = (pixels: Uint8ClampedArray, at: number) =>
      0.2126 * linear(pixels[at]) + 0.7152 * linear(pixels[at + 1]) + 0.0722 * linear(pixels[at + 2]);
    context.fillStyle = background || getComputedStyle(document.documentElement).getPropertyValue("--canvas");
    context.fillRect(0, 0, 1, 1);
    const base = luminance(context.getImageData(0, 0, 1, 1).data, 0);
    context.drawImage(bitmap, 0, 0);
    const { data: pixels } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    let strongest = 1;
    for (let at = 0; at < pixels.length; at += 4) {
      const value = luminance(pixels, at);
      strongest = Math.max(strongest, (Math.max(value, base) + 0.05) / (Math.min(value, base) + 0.05));
    }
    return strongest;
  }, { data: image, background });
}

// 12. With the menu open, no lower control shows through or beside the panel,
// and the page below it is faded.
for (const theme of themes) {
  test(`0674 open menu covers lower controls along its edges in ${theme}`, async ({ page }) => {
    await openHome(page, 375, theme);
    await page.locator(controls.menu).click();
    await expect(page.locator(".site-menu-panel")).toBeVisible();

    const analysis = await page.evaluate(() => {
      const panel = document.querySelector<HTMLElement>(".site-menu-panel");
      if (!panel) throw new Error("missing menu panel");
      const rect = panel.getBoundingClientRect();
      const inside = (element: Element | null) =>
        Boolean(element && (element === panel || panel.contains(element)));
      const edgeInset = 2;
      const cornerClearance = 12;
      const points: Array<[number, number]> = [];
      for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
        const x = rect.left + cornerClearance + (rect.width - cornerClearance * 2) * fraction;
        points.push([x, rect.top + edgeInset], [x, rect.bottom - edgeInset]);
        const y = rect.top + cornerClearance + (rect.height - cornerClearance * 2) * fraction;
        points.push([rect.left + edgeInset, y], [rect.right - edgeInset, y]);
      }
      const panelStyle = getComputedStyle(panel);
      const alphaCanvas = document.createElement("canvas");
      alphaCanvas.width = 1;
      alphaCanvas.height = 1;
      const alphaContext = alphaCanvas.getContext("2d");
      if (!alphaContext) throw new Error("2D canvas unavailable");
      alphaContext.clearRect(0, 0, 1, 1);
      alphaContext.fillStyle = panelStyle.backgroundColor;
      alphaContext.fillRect(0, 0, 1, 1);
      const backgroundAlpha = alphaContext.getImageData(0, 0, 1, 1).data[3];
      const describe = (element: Element | null) =>
        element ? `${element.tagName}.${typeof element.className === "string" ? element.className : ""}` : null;
      const edgeMisses = points
        .map(([x, y]) => ({ x, y, top: document.elementFromPoint(x, y) }))
        .filter(({ top }) => !inside(top))
        .map(({ x, y, top }) => ({ x: Math.round(x), y: Math.round(y), top: describe(top) }));

      const controlElements = [
        ...document.querySelectorAll<HTMLElement>(
          "main a, main button, main summary, main input, main select, main textarea, main [tabindex]",
        ),
      ];
      const controls = controlElements
        .map((element) => {
          const style = getComputedStyle(element);
          const box = element.getBoundingClientRect();
          return {
            label: (element.getAttribute("aria-label") || element.textContent || element.tagName)
              .trim()
              .slice(0, 60),
            display: style.display,
            visibility: style.visibility,
            left: box.left,
            right: box.right,
            top: box.top,
            bottom: box.bottom,
            width: box.width,
            height: box.height,
          };
        })
        .filter(
          (control) =>
            control.display !== "none" &&
            control.visibility !== "hidden" &&
            control.width > 0 &&
            control.height > 0,
        );

      type Control = (typeof controls)[number];
      const partial: Control[] = [];
      const beside: Control[] = [];
      const through: Array<{ label: string; x: number; y: number; top: string | null }> = [];
      for (const control of controls) {
        const overlapX = Math.min(rect.right, control.right) - Math.max(rect.left, control.left);
        const overlapY = Math.min(rect.bottom, control.bottom) - Math.max(rect.top, control.top);
        if (overlapX > 0.5 && overlapY > 0.5) {
          const covered =
            control.left >= rect.left - 0.5 &&
            control.right <= rect.right + 0.5 &&
            control.top >= rect.top - 0.5 &&
            control.bottom <= rect.bottom + 0.5;
          if (!covered) partial.push(control);
          const sampleXs = [control.left + 2, (control.left + control.right) / 2, control.right - 2].filter(
            (x) => x > rect.left + 0.5 && x < rect.right - 0.5,
          );
          const sampleYs = [control.top + 2, (control.top + control.bottom) / 2, control.bottom - 2].filter(
            (y) => y > rect.top + 0.5 && y < rect.bottom - 0.5,
          );
          for (const x of sampleXs) {
            for (const y of sampleYs) {
              const top = document.elementFromPoint(x, y);
              if (!inside(top)) {
                through.push({
                  label: control.label,
                  x: Math.round(x),
                  y: Math.round(y),
                  top: describe(top),
                });
              }
            }
          }
        }
        if (overlapY > 0.5 && (control.left < rect.left - 0.5 || control.right > rect.right + 0.5)) {
          beside.push(control);
        }
      }
      return {
        edgeMisses,
        partial,
        beside,
        through,
        edgePointCount: points.length,
        controlCount: controls.length,
        backgroundAlpha,
        opacity: Number.parseFloat(panelStyle.opacity),
      };
    });

    expect(analysis.edgePointCount).toBeGreaterThanOrEqual(20);
    expect(analysis.backgroundAlpha, "the open panel must paint an opaque background").toBeGreaterThanOrEqual(254);
    expect(analysis.opacity).toBe(1);
    expect(analysis.edgeMisses, JSON.stringify(analysis)).toEqual([]);
    // The panel may cut through a control. What stays visible of the page must
    // then be faded, so that it cannot look like part of the menu.
    const below = await page.evaluate(() => {
      const bottom = document.querySelector(".site-menu-panel")!.getBoundingClientRect().bottom;
      return { x: 0, y: Math.ceil(bottom) + 1, width: innerWidth, height: innerHeight - Math.ceil(bottom) - 1 };
    });
    expect(below.height).toBeGreaterThan(200);
    const open = await strongestContrast(page, below);
    await page.locator(controls.menu).click();
    await expect(page.locator(".site-menu-panel")).toBeHidden();
    const closed = await strongestContrast(page, below);
    expect(closed, "the same area is readable with the menu closed").toBeGreaterThan(7);
    expect(open, `page below the open menu, closed ${closed}`).toBeLessThan(2);
    expect(analysis.beside, JSON.stringify(analysis)).toEqual([]);
    expect(analysis.through, JSON.stringify(analysis)).toEqual([]);
  });
}

// 12b. Forced colors drop shadows, so the fade must not depend on the ordinary one.
for (const theme of themes) {
  test(`0714 open menu fades the page below it in forced colors, ${theme}`, async ({ page }) => {
    await page.emulateMedia({ forcedColors: "active", colorScheme: theme });
    await openHome(page, 375, theme);
    await page.locator(controls.menu).click();
    const panel = page.locator(".site-menu-panel");
    await expect(panel).toBeVisible();
    // The panel paints the reader's own Canvas color.
    const canvas = await panel.evaluate((element) => getComputedStyle(element).backgroundColor);
    const below = await panel.evaluate((element) => {
      const top = Math.ceil(element.getBoundingClientRect().bottom) + 1;
      return { x: 0, y: top, width: innerWidth, height: innerHeight - top };
    });
    const open = await strongestContrast(page, below, canvas);
    const inside = await strongestContrast(page, (await panel.boundingBox())!, canvas);
    await page.locator(controls.menu).click();
    await expect(panel).toBeHidden();
    const closed = await strongestContrast(page, below, canvas);
    expect(closed, "the same area is readable with the menu closed").toBeGreaterThan(7);
    expect(inside, "the menu itself stays readable").toBeGreaterThan(7);
    expect(open, `page below the open menu, closed ${closed}`).toBeLessThan(2);
  });
}

// 13. The open menu still reflows at 200 percent text without sideways overflow.
for (const theme of themes) {
  test(`0674 open menu reflows at 200 percent text in ${theme}`, async ({ page }) => {
    await openHome(page, 375, theme);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    await page.locator(controls.menu).click();
    const panel = page.locator(".site-menu-panel");
    await expect(panel).toBeVisible();

    const metrics = await page.evaluate(() => {
      const panelElement = document.querySelector<HTMLElement>(".site-menu-panel");
      const headerElement = document.querySelector<HTMLElement>(".site-header");
      if (!panelElement || !headerElement) throw new Error("missing header or panel");
      const panelBox = panelElement.getBoundingClientRect();
      const headerBox = headerElement.getBoundingClientRect();
      const controls = [...panelElement.querySelectorAll<HTMLElement>("a, button")]
        .map((element) => {
          const style = getComputedStyle(element);
          const box = element.getBoundingClientRect();
          return {
            label: (element.getAttribute("aria-label") || element.textContent || element.tagName).trim(),
            display: style.display,
            visibility: style.visibility,
            left: box.left,
            right: box.right,
            top: box.top,
            bottom: box.bottom,
            width: box.width,
            height: box.height,
          };
        })
        .filter(
          (control) =>
            control.display !== "none" &&
            control.visibility !== "hidden" &&
            control.width > 0 &&
            control.height > 0,
        );
      return {
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        panel: {
          left: panelBox.left,
          right: panelBox.right,
          top: panelBox.top,
          bottom: panelBox.bottom,
          width: panelBox.width,
          height: panelBox.height,
          clientWidth: panelElement.clientWidth,
          scrollWidth: panelElement.scrollWidth,
          clientHeight: panelElement.clientHeight,
          scrollHeight: panelElement.scrollHeight,
          overflowY: getComputedStyle(panelElement).overflowY,
        },
        headerBottom: headerBox.bottom,
        controls,
      };
    });

    const viewport = page.viewportSize();
    expect(viewport).not.toBeNull();
    expect(metrics.scrollWidth, JSON.stringify(metrics)).toBeLessThanOrEqual(metrics.clientWidth);
    expect(metrics.panel.left).toBeGreaterThanOrEqual(-0.5);
    expect(metrics.panel.right).toBeLessThanOrEqual(metrics.clientWidth + 0.5);
    expect(metrics.panel.top).toBeGreaterThanOrEqual(metrics.headerBottom - 0.5);
    expect(metrics.panel.height).toBeLessThanOrEqual(viewport!.height * 0.8 + 1);
    expect(metrics.panel.scrollWidth, JSON.stringify(metrics.panel)).toBeLessThanOrEqual(
      metrics.panel.clientWidth + 1,
    );
    expect(
      metrics.panel.scrollHeight <= metrics.panel.clientHeight + 1 ||
        ["auto", "scroll"].includes(metrics.panel.overflowY),
      JSON.stringify(metrics.panel),
    ).toBe(true);
    expect(metrics.controls.length).toBeGreaterThanOrEqual(7);
    for (const control of metrics.controls) {
      expect(
        control.left,
        `${control.label} starts outside the panel: ${JSON.stringify(control)}`,
      ).toBeGreaterThanOrEqual(metrics.panel.left - 0.5);
      expect(
        control.right,
        `${control.label} ends outside the panel: ${JSON.stringify(control)}`,
      ).toBeLessThanOrEqual(metrics.panel.right + 0.5);
      expect(control.left, `${control.label} starts left of the viewport`).toBeGreaterThanOrEqual(-0.5);
      expect(control.right, `${control.label} ends right of the viewport`).toBeLessThanOrEqual(
        metrics.clientWidth + 0.5,
      );
      expect(control.width, `${control.label} has no rendered width`).toBeGreaterThan(0);
      expect(control.height, `${control.label} is shorter than 44px`).toBeGreaterThanOrEqual(44);
    }
    for (let first = 0; first < metrics.controls.length; first += 1) {
      for (let second = first + 1; second < metrics.controls.length; second += 1) {
        const a = metrics.controls[first];
        const b = metrics.controls[second];
        const overlap =
          a.left < b.right - 0.5 &&
          b.left < a.right - 0.5 &&
          a.top < b.bottom - 0.5 &&
          b.top < a.bottom - 0.5;
        expect(overlap, `${a.label} overlaps ${b.label}`).toBe(false);
      }
    }
  });
}
