import type { Page, TestInfo } from "@playwright/test";
import sharp from "sharp";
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

type Palette = {
  colorScheme: string;
  tokens: { canvas: string; inkPrimary: string; terminalBg: string; terminalText: string };
  body: {
    backgroundColor: string;
    color: string;
    backgroundRgb: number[];
    colorRgb: number[];
    canvasRgb: number[];
    inkRgb: number[];
  };
  terminal: { backgroundRgb: number[]; colorRgb: number[]; contrast: number } | null;
  text: Array<{
    selector: string;
    missing: boolean;
    color: string;
    background: string;
    colorRgb: number[];
    backgroundRgb: number[];
    contrast: number;
  }>;
};

const expectedThemes: Record<
  Theme,
  { scheme: Theme; canvas: string; ink: string; terminalBg: string; terminalText: string }
> = {
  dark: {
    scheme: "dark",
    canvas: "oklch(0.15 0.012 220)",
    ink: "oklch(0.95 0.006 210)",
    terminalBg: "oklch(0.12 0.012 220)",
    terminalText: "oklch(0.91 0.012 180)",
  },
  light: {
    scheme: "light",
    canvas: "oklch(0.985 0.004 210)",
    ink: "oklch(0.15 0.014 216)",
    terminalBg: "oklch(0.145 0.012 216)",
    terminalText: "oklch(0.91 0.012 180)",
  },
};

const headerCases = [
  { width: 375, height: 812, naturalWidth: 396 },
  { width: 1280, height: 812, naturalWidth: 960 },
] as const;

function headerAsset(theme: Theme, width: number) {
  return width <= 900
    ? `/brand/banner-${theme}-compact.webp`
    : `/brand/banner-${theme}-960.webp`;
}

function trackBannerRequests(page: Page) {
  const requested: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/brand/banner-")) requested.push(pathname);
  });
  return requested;
}

function relativeLuminance([r, g, b]: number[]) {
  const linear = (channel: number) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

async function readPalette(page: Page, selectors: string[]): Promise<Palette> {
  return page.evaluate((list) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("2D canvas unavailable");
    const toRgb = (value: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = value;
      context.fillRect(0, 0, 1, 1);
      const data = context.getImageData(0, 0, 1, 1).data;
      return [data[0], data[1], data[2]];
    };
    const alphaOf = (value: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = value;
      context.fillRect(0, 0, 1, 1);
      return context.getImageData(0, 0, 1, 1).data[3];
    };
    const linear = (channel: number) => {
      const value = channel / 255;
      return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
    };
    const luminance = (rgb: number[]) =>
      0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
    const contrast = (first: number[], second: number[]) => {
      const a = luminance(first);
      const b = luminance(second);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    const opaqueBackground = (element: Element) => {
      let node: Element | null = element;
      while (node) {
        const background = getComputedStyle(node).backgroundColor;
        if (alphaOf(background) > 0) return background;
        node = node.parentElement;
      }
      return getComputedStyle(document.body).backgroundColor;
    };

    const rootStyle = getComputedStyle(document.documentElement);
    const bodyStyle = getComputedStyle(document.body);
    const canvasToken = rootStyle.getPropertyValue("--canvas").trim();
    const inkToken = rootStyle.getPropertyValue("--ink-primary").trim();
    const terminalElement = document.querySelector(".terminal-window");
    const terminalStyle = terminalElement ? getComputedStyle(terminalElement) : null;
    const terminalBackground = terminalStyle ? toRgb(terminalStyle.backgroundColor) : null;
    const terminalColor = terminalStyle ? toRgb(terminalStyle.color) : null;
    return {
      colorScheme: rootStyle.colorScheme,
      tokens: {
        canvas: canvasToken,
        inkPrimary: inkToken,
        terminalBg: rootStyle.getPropertyValue("--terminal-bg").trim(),
        terminalText: rootStyle.getPropertyValue("--terminal-text").trim(),
      },
      body: {
        backgroundColor: bodyStyle.backgroundColor,
        color: bodyStyle.color,
        backgroundRgb: toRgb(bodyStyle.backgroundColor),
        colorRgb: toRgb(bodyStyle.color),
        canvasRgb: toRgb(canvasToken),
        inkRgb: toRgb(inkToken),
      },
      terminal:
        terminalBackground && terminalColor
          ? {
              backgroundRgb: terminalBackground,
              colorRgb: terminalColor,
              contrast: contrast(terminalBackground, terminalColor),
            }
          : null,
      text: list.map((selector) => {
        const element = document.querySelector(selector);
        if (!element) {
          return {
            selector,
            missing: true,
            color: "",
            background: "",
            colorRgb: [0, 0, 0],
            backgroundRgb: [0, 0, 0],
            contrast: 1,
          };
        }
        const style = getComputedStyle(element);
        const background = opaqueBackground(element);
        const colorRgb = toRgb(style.color);
        const backgroundRgb = toRgb(background);
        return {
          selector,
          missing: false,
          color: style.color,
          background,
          colorRgb,
          backgroundRgb,
          contrast: contrast(colorRgb, backgroundRgb),
        };
      }),
    };
  }, selectors);
}

/** Lightness, chroma and hue. The build may write 0.15 as 15% and 0.012 as .012. */
function oklch(value: string) {
  const parts = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(value);
  if (!parts) throw new Error(`Not a plain oklch colour: "${value}"`);
  const lightness = Number(parts[1]) / (parts[2] ? 100 : 1);
  return [lightness, Number(parts[3]), Number(parts[4])].map((part) => Number(part.toFixed(5)));
}

function expectThemePalette(palette: Palette, theme: Theme) {
  const expected = expectedThemes[theme];
  expect(palette.colorScheme).toBe(expected.scheme);
  expect(oklch(palette.tokens.canvas)).toEqual(oklch(expected.canvas));
  expect(oklch(palette.tokens.inkPrimary)).toEqual(oklch(expected.ink));
  expect(oklch(palette.tokens.terminalBg)).toEqual(oklch(expected.terminalBg));
  expect(oklch(palette.tokens.terminalText)).toEqual(oklch(expected.terminalText));
  expect(palette.body.backgroundRgb).toEqual(palette.body.canvasRgb);
  expect(palette.body.colorRgb).toEqual(palette.body.inkRgb);
  const backgroundLuminance = relativeLuminance(palette.body.backgroundRgb);
  const colorLuminance = relativeLuminance(palette.body.colorRgb);
  if (theme === "light") {
    expect(backgroundLuminance).toBeGreaterThan(0.8);
    expect(colorLuminance).toBeLessThan(0.2);
  } else {
    expect(backgroundLuminance).toBeLessThan(0.1);
    expect(colorLuminance).toBeGreaterThan(0.6);
  }
  // Terminal and code surfaces keep their dark treatment in light mode.
  expect(palette.terminal).not.toBeNull();
  expect(relativeLuminance(palette.terminal!.backgroundRgb)).toBeLessThan(0.1);
  expect(relativeLuminance(palette.terminal!.colorRgb)).toBeGreaterThan(0.5);
  expect(palette.terminal!.contrast).toBeGreaterThanOrEqual(4.5);
  expect(palette.text.length).toBeGreaterThan(0);
  for (const entry of palette.text) {
    expect(entry.missing, `${entry.selector} exists`).toBe(false);
    expect(entry.contrast, `${entry.selector} contrast in ${theme}`).toBeGreaterThanOrEqual(4.5);
  }
}

async function openHome(page: Page, width: number, theme: Theme, height = 812) {
  // The saved choice and the system agree; 4c covers a choice against the system.
  await page.emulateMedia({ colorScheme: theme });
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

async function visibleHeaderMark(page: Page) {
  return page.evaluate(() => {
    const images = [...document.querySelectorAll<HTMLImageElement>(".site-header .brand-banner-img")];
    const shown = images.filter((image) => {
      const rect = image.getBoundingClientRect();
      return getComputedStyle(image).display !== "none" && rect.width > 0 && rect.height > 0;
    });
    if (shown.length !== 1) return null;
    const image = shown[0];
    const rect = image.getBoundingClientRect();
    return {
      currentSrc: image.currentSrc,
      naturalWidth: image.naturalWidth,
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    };
  });
}

async function pillStyles(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".status-pill")]
      .map((pill) => {
        const style = getComputedStyle(pill);
        return {
          classes: pill.className,
          text: pill.textContent?.trim() ?? "",
          color: style.color,
          backgroundColor: style.backgroundColor,
        };
      })
      .filter(
        (entry, index, all) =>
          all.findIndex((other) => other.classes === entry.classes && other.text === entry.text) === index,
      ),
  );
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

// 4. A cold load fetches only the header file for the shown theme and width.
for (const theme of themes) {
  for (const { width, height, naturalWidth } of headerCases) {
    test(`0672b cold load requests only the ${theme} header wordmark at ${width}px`, async ({ page }) => {
      const requests = trackBannerRequests(page);
      await openHome(page, width, theme, height);
      await page.waitForLoadState("load");

      const expected = headerAsset(theme, width);
      expect([...new Set(requests)]).toEqual([expected]);
      await expect
        .poll(async () => visible(await wordmarks(page, ".site-header")).map((mark) => mark.naturalWidth))
        .toContain(naturalWidth);
      const shown = visible(await wordmarks(page, ".site-header"));
      expect(shown).toHaveLength(1);
      expect(new URL(shown[0].currentSrc).pathname).toBe(expected);
    });
  }
}

// 4b. The shown header file is requested while the stylesheets are still on their way.
for (const theme of themes) {
  for (const { width, height } of headerCases) {
    test(`0714 the ${theme} header wordmark does not wait for the stylesheet at ${width}px`, async ({ page }) => {
      const requests = trackBannerRequests(page);
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let held = 0;
      await page.route(/\.css(\?|$)/, async (route) => {
        held += 1;
        await gate;
        await route.continue();
      });
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({ width, height });
      try {
        await page.goto("/", { waitUntil: "commit" });
        await expect.poll(() => held).toBeGreaterThan(0);
        await expect.poll(() => requests).toEqual([headerAsset(theme, width)]);
      } finally {
        release();
      }
      await page.waitForLoadState("load");
      await expect.poll(async () => (await visibleHeaderMark(page))?.naturalWidth ?? 0).toBeGreaterThan(0);
      expect(requests, "the page must use the early request").toEqual([headerAsset(theme, width)]);
    });
  }
}

// 4c. A saved choice against the system shows its own file. The early request for
// the system theme is the only other one.
test("0714 a saved theme against the system fetches its own header wordmark", async ({ page }) => {
  const requests = trackBannerRequests(page);
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => localStorage.setItem("ledgerful-theme", "dark"));
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/", { waitUntil: "load" });
  await expect
    .poll(async () =>
      visible(await wordmarks(page, ".site-header")).map((mark) => [
        new URL(mark.currentSrc).pathname,
        mark.naturalWidth,
      ]),
    )
    .toEqual([["/brand/banner-dark-compact.webp", 396]]);
  expect([...requests].sort()).toEqual([
    "/brand/banner-dark-compact.webp",
    "/brand/banner-light-compact.webp",
  ]);
});

// 4d. A browser that refuses storage gets the system theme and one header file.
for (const theme of themes) {
  test(`0714 blocked storage follows the ${theme} system theme`, async ({ page }) => {
    const requests = trackBannerRequests(page);
    await page.emulateMedia({ colorScheme: theme });
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new DOMException("denied", "SecurityError");
        },
      });
    });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/", { waitUntil: "load" });
    const root = page.locator("html");
    await expect(root).toHaveAttribute("data-theme", theme);
    await expect(root).toHaveAttribute("data-theme-preference", "system");
    expect(await root.evaluate((element) => element.style.colorScheme)).toBe(theme);
    await expect.poll(async () => (await visibleHeaderMark(page))?.naturalWidth ?? 0).toBeGreaterThan(0);
    expect(requests).toEqual([headerAsset(theme, 375)]);
  });
}

// 5. A deliberate theme or width change fetches and paints the newly selected file.
test("0672b theme and width changes fetch and paint the newly selected header wordmark", async ({ page }) => {
  const requests = trackBannerRequests(page);
  await openHome(page, 375, "dark");
  await page.waitForLoadState("load");
  expect([...new Set(requests)]).toEqual(["/brand/banner-dark-compact.webp"]);

  await page.setViewportSize({ width: 1280, height: 812 });
  await expect.poll(() => requests.includes("/brand/banner-dark-960.webp")).toBe(true);
  await expect
    .poll(async () =>
      visible(await wordmarks(page, ".site-header")).map((mark) => new URL(mark.currentSrc).pathname),
    )
    .toEqual(["/brand/banner-dark-960.webp"]);
  await expect
    .poll(async () => visible(await wordmarks(page, ".site-header")).map((mark) => mark.naturalWidth))
    .toEqual([960]);
  expect(visible(await wordmarks(page, ".site-header"))).toHaveLength(1);
  expect(requests.filter((path) => path.includes("banner-light-"))).toEqual([]);
  expect(new Set(requests)).toEqual(
    new Set(["/brand/banner-dark-compact.webp", "/brand/banner-dark-960.webp"]),
  );

  const toggle = page.locator(".site-menu-panel .theme-toggle--compact[data-theme-choice]");
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("data-theme-choice", "dark");
  await toggle.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect.poll(() => requests.includes("/brand/banner-light-960.webp")).toBe(true);
  await expect
    .poll(async () =>
      visible(await wordmarks(page, ".site-header")).map((mark) => new URL(mark.currentSrc).pathname),
    )
    .toEqual(["/brand/banner-light-960.webp"]);
  await expect
    .poll(async () => visible(await wordmarks(page, ".site-header")).map((mark) => mark.naturalWidth))
    .toEqual([960]);
  expect(visible(await wordmarks(page, ".site-header"))).toHaveLength(1);
  expect(requests.filter((path) => path.includes("banner-light-compact"))).toEqual([]);
  expect(new Set(requests)).toEqual(
    new Set([
      "/brand/banner-dark-compact.webp",
      "/brand/banner-dark-960.webp",
      "/brand/banner-light-960.webp",
    ]),
  );
});

// 6. The painted box is the same before and after the image decodes.
for (const theme of themes) {
  for (const { width, height, naturalWidth } of headerCases) {
    test(`0672b ${theme} header wordmark keeps its box through decode at ${width}px`, async ({ page }) => {
      const asset = headerAsset(theme, width);
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(`**${asset}`, async (route) => {
        await gate;
        await route.continue();
      });
      await page.addInitScript((value) => localStorage.setItem("ledgerful-theme", value), theme);
      await page.setViewportSize({ width, height });
      try {
        await page.goto("/", { waitUntil: "domcontentloaded" });
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect.poll(async () => (await visibleHeaderMark(page))?.height ?? 0).toBeGreaterThan(0);
        const before = await visibleHeaderMark(page);
        expect(before).not.toBeNull();
        expect(before!.naturalWidth).toBe(0);
        expect(before!.width).toBeGreaterThan(0);
        expect(before!.height).toBeGreaterThan(0);

        release();
        await expect
          .poll(async () => (await visibleHeaderMark(page))?.naturalWidth ?? 0)
          .toBe(naturalWidth);
        await page
          .locator(".site-header .brand-mark img:visible")
          .evaluate((image: HTMLImageElement) => image.decode());
        const after = await visibleHeaderMark(page);
        expect(after).not.toBeNull();
        expect(Math.abs(after!.width - before!.width)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(after!.height - before!.height)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(after!.left - before!.left)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(after!.top - before!.top)).toBeLessThanOrEqual(0.5);
        expect(new URL(after!.currentSrc).pathname).toBe(asset);
      } finally {
        release();
      }
    });
  }
}

/** The one shown mark has ink that stands out from its background: light on dark, or dark on light. */
async function expectLegibleMark(page: Page, scope: string, theme: Theme, testInfo: TestInfo, name: string) {
  const image = page.locator(`${scope} img:visible`);
  await expect(image).toHaveCount(1);
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);

  const shot = await page.locator(scope).screenshot();
  await testInfo.attach(`${name}.png`, { body: shot, contentType: "image/png" });
  const { data, info } = await sharp(shot).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const channels = info.channels;
  const pixels = info.width * info.height;
  const luminances = new Float64Array(pixels);
  for (let index = 0; index < pixels; index += 1) {
    const offset = index * channels;
    luminances[index] = (0.2126 * data[offset] + 0.7152 * data[offset + 1] + 0.0722 * data[offset + 2]) / 255;
  }
  const sorted = Array.from(luminances).sort((a, b) => a - b);
  const background = sorted[Math.floor(sorted.length * 0.5)];
  const ink = Array.from(luminances).filter((value) => Math.abs(value - background) > 0.12);
  expect(ink.length / pixels, `the ${theme} mark must paint visible ink`).toBeGreaterThan(0.03);
  const inkMean = ink.reduce((sum, value) => sum + value, 0) / ink.length;
  if (theme === "dark") {
    expect(background).toBeLessThan(0.25);
    expect(inkMean).toBeGreaterThan(background + 0.2);
  } else {
    expect(background).toBeGreaterThan(0.75);
    expect(inkMean).toBeLessThan(background - 0.2);
  }
}

// 7. The painted mark has contrast in the expected direction for each theme.
for (const theme of themes) {
  test(`0672b painted header wordmark is legible in ${theme} at 375px`, async ({ page }, testInfo) => {
    await openHome(page, 375, theme);
    await expectLegibleMark(page, ".site-header .brand-mark", theme, testInfo, `header-wordmark-${theme}`);
  });
}

// Forced colours replace the page background by the system's own. The wordmark is
// an image, which the browser does not recolour, so it has to follow the system.
for (const system of themes) {
  for (const saved of [...themes, null]) {
    test(`0714 forced colors: the wordmark is legible with a ${system} system and ${saved ? `a saved ${saved} theme` : "no script"}`, async ({
      browser,
    }, testInfo) => {
      const context = await browser.newContext({
        javaScriptEnabled: saved !== null,
        colorScheme: system,
        forcedColors: "active",
        viewport: { width: 1280, height: 900 },
      });
      try {
        const page = await context.newPage();
        if (saved) await page.addInitScript((value) => localStorage.setItem("ledgerful-theme", value), saved);
        await page.goto("/");
        if (saved) await expect(page.locator("html")).toHaveAttribute("data-theme", saved);
        else await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.*/);
        expect(await page.evaluate(() => matchMedia("(forced-colors: active)").matches)).toBe(true);

        const name = `forced-${system}-${saved ?? "noscript"}`;
        await expectLegibleMark(page, ".site-header .brand-mark", system, testInfo, `${name}-header`);
        await page.locator(".footer-brand").scrollIntoViewIfNeeded();
        await expectLegibleMark(page, ".footer-brand", system, testInfo, `${name}-footer`);
      } finally {
        await context.close();
      }
    });
  }
}

// 8. Without JavaScript the theme bootstrap in layout.tsx never runs, so
// <html> never receives data-theme (it is deliberately not a React prop; see
// the comments in layout.tsx and theme.ts). The CSS system-preference blocks
// must make page tokens, color-scheme and both wordmarks follow the OS scheme.
test.describe("compact wordmark without JavaScript", () => {
  for (const colorScheme of themes) {
    for (const { width, height, naturalWidth } of headerCases) {
      test(`0672b no-script ${colorScheme} scheme paints the ${colorScheme} wordmark and tokens at ${width}px`, async ({
        browser,
      }) => {
        const context = await browser.newContext({
          javaScriptEnabled: false,
          colorScheme,
          viewport: { width, height },
        });

        try {
          const page = await context.newPage();
          const requests = trackBannerRequests(page);
          await page.goto("/");

          // The blocking theme script is JavaScript, so it never wrote
          // data-theme; the system-preference CSS must choose the palette.
          await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.*/);
          await expect
            .poll(() => page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches))
            .toBe(colorScheme === "dark");

          const palette = await readPalette(page, [
            "#hero h1",
            ".hero-subhead",
            ".hero-visual-label",
            ".change-example-summary-link",
          ]);
          expectThemePalette(palette, colorScheme);

          // Both theme variants are server-rendered inside the header <picture>.
          await expect(page.locator(".site-header .brand-banner img")).toHaveCount(2);

          const expectedHeader = headerAsset(colorScheme, width);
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
          expect(new URL(mark.currentSrc).pathname, JSON.stringify(marks)).toBe(expectedHeader);
          expect(mark.height, JSON.stringify(marks)).toBeCloseTo(width <= 900 ? 56 : 96, 1);
          expect(mark.width, JSON.stringify(marks)).toBeGreaterThan(width <= 900 ? 120 : 200);
          if (width <= 900) expect(mark.width, JSON.stringify(marks)).toBeLessThanOrEqual(140);

          // The link keeps its accessible name even with no hydration.
          await expect(
            page.locator(".site-header").getByRole("link", { name: "Ledgerful home" }),
          ).toBeVisible();
          await expect.poll(() => requests.includes(expectedHeader)).toBe(true);

          await page.locator(".footer-brand").scrollIntoViewIfNeeded();
          const expectedFooter = `/brand/banner-${colorScheme}-960.webp`;
          await expect
            .poll(
              async () =>
                visible(await wordmarks(page, ".site-footer")).map((mark) => mark.naturalWidth),
              { message: "the painted footer wordmark should finish loading" },
            )
            .toContain(960);
          const footerMarks = await wordmarks(page, ".site-footer");
          expect(footerMarks, JSON.stringify(footerMarks)).toHaveLength(2);
          const shownFooter = visible(footerMarks);
          expect(shownFooter, JSON.stringify(footerMarks)).toHaveLength(1);
          const [footerMark] = shownFooter;
          expect(new URL(footerMark.currentSrc).pathname, JSON.stringify(footerMarks)).toBe(expectedFooter);
          expect(footerMark.height, JSON.stringify(footerMarks)).toBeCloseTo(84, 1);
          expect(footerMark.width, JSON.stringify(footerMarks)).toBeGreaterThan(0);
          await expect(
            page.locator(".site-footer").getByRole("link", { name: "Ledgerful home" }),
          ).toBeVisible();

          // Browsers turn lazy loading off when script is off (HTML standard,
          // "lazy load an element"), so the hidden files load too. Only the
          // painted ones are asserted here; the scripted cold load above
          // asserts that exactly one file is fetched.
          expect(requests).toContain(expectedFooter);
        } finally {
          await context.close();
        }
      });
    }
  }
});

// 9. Unthemed system-dark status pills match the explicit dark treatments.
for (const colorScheme of themes) {
  test(`0672b no-script system ${colorScheme} paints the explicit ${colorScheme} status pills`, async ({ browser }) => {
    const collect = async (options: {
      javaScriptEnabled: boolean;
      colorScheme: Theme;
      savedTheme?: Theme;
    }) => {
      const context = await browser.newContext({
        javaScriptEnabled: options.javaScriptEnabled,
        colorScheme: options.colorScheme,
        viewport: { width: 1280, height: 900 },
      });
      try {
        if (options.savedTheme) {
          await context.addInitScript(
            (value) => localStorage.setItem("ledgerful-theme", value),
            options.savedTheme,
          );
        }
        const page = await context.newPage();
        await page.goto("/product");
        if (options.savedTheme) {
          await expect(page.locator("html")).toHaveAttribute("data-theme", options.savedTheme);
        } else {
          await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.*/);
        }
        return await pillStyles(page);
      } finally {
        await context.close();
      }
    };

    const noScript = await collect({ javaScriptEnabled: false, colorScheme });
    const explicit = await collect({
      javaScriptEnabled: true,
      colorScheme: colorScheme === "dark" ? "light" : "dark",
      savedTheme: colorScheme,
    });
    expect(noScript.length).toBeGreaterThan(0);
    expect(noScript).toEqual(explicit);
  });
}

// 10. Unthemed system-light print keeps text legible and hides the chrome wordmark.
for (const forcedColors of ["none", "active"] as const) {
  test(`0672b unthemed system-light print keeps text legible and hides the wordmark (forced colors ${forcedColors})`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      colorScheme: "light",
      viewport: { width: 1280, height: 900 },
    });
    try {
      const page = await context.newPage();
      await page.emulateMedia({ media: "print", forcedColors });
      await page.goto("/");
      await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.*/);

      const palette = await readPalette(page, ["#hero h1", ".hero-subhead", ".terminal-window"]);
      // In forced colours the browser sets color-scheme to "light dark" itself.
      expect(palette.colorScheme).toBe(forcedColors === "active" ? "light dark" : "light");
      expect(oklch(palette.tokens.canvas)).toEqual(oklch("oklch(1 0 0)"));
      expect(oklch(palette.tokens.inkPrimary)).toEqual(oklch("oklch(0.12 0 0)"));
      for (const entry of palette.text) {
        expect(entry.missing, `${entry.selector} exists in print`).toBe(false);
        expect(entry.contrast, `${entry.selector} print contrast (${forcedColors})`).toBeGreaterThanOrEqual(4.5);
      }
      if (forcedColors === "none") {
        expect(relativeLuminance(palette.body.backgroundRgb)).toBeGreaterThan(0.9);
        expect(relativeLuminance(palette.body.colorRgb)).toBeLessThan(0.1);
      }

      const chrome = await page.evaluate(() => ({
        header: getComputedStyle(document.querySelector(".site-header") as Element).display,
        footer: getComputedStyle(document.querySelector(".site-footer") as Element).display,
      }));
      expect(chrome).toEqual({ header: "none", footer: "none" });
    } finally {
      await context.close();
    }
  });
}

test("0714 a dark page prints with the light color scheme", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ledgerful-theme", "dark"));
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ media: "print" });
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe("light");
});

// 11. A saved explicit choice opposite the system scheme paints before hydration.
for (const saved of themes) {
  test(`0672b saved ${saved} theme paints before hydration against the opposite system scheme`, async ({
    browser,
  }) => {
    const system = saved === "dark" ? "light" : "dark";
    const context = await browser.newContext({
      javaScriptEnabled: true,
      colorScheme: system,
      viewport: { width: 375, height: 812 },
    });
    try {
      await context.addInitScript((value) => localStorage.setItem("ledgerful-theme", value), saved);
      await context.route("**/_next/static/**/*.js", (route) => route.abort());
      const page = await context.newPage();
      const requests = trackBannerRequests(page);
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await expect(page.locator("html")).toHaveAttribute("data-theme", saved);
      await expect(page.locator("html")).toHaveAttribute("data-theme-preference", saved);
      await expect
        .poll(() => page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches))
        .toBe(system === "dark");
      await expect
        .poll(async () =>
          oklch(
            await page.evaluate(() =>
              getComputedStyle(document.documentElement).getPropertyValue("--canvas").trim(),
            ),
          ),
        )
        .toEqual(oklch(expectedThemes[saved].canvas));

      const palette = await readPalette(page, [
        "#hero h1",
        ".hero-subhead",
        ".hero-visual-label",
        ".change-example-summary-link",
      ]);
      expectThemePalette(palette, saved);

      await expect
        .poll(async () => visible(await wordmarks(page, ".site-header")).map((mark) => mark.naturalWidth))
        .toContain(396);
      const shown = visible(await wordmarks(page, ".site-header"));
      expect(shown).toHaveLength(1);
      expect(new URL(shown[0].currentSrc).pathname).toBe(`/brand/banner-${saved}-compact.webp`);

      const opposite = saved === "dark" ? "light" : "dark";
      // Only the early request for the system theme; see the preload links in layout.tsx.
      expect(requests.filter((path) => path.includes(`banner-${opposite}-`))).toEqual([
        headerAsset(opposite, 375),
      ]);
      await expect(page.locator(".theme-toggle--compact[aria-hidden='true']")).toBeAttached();
    } finally {
      await context.close();
    }
  });
}
