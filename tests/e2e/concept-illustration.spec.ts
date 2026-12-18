import { expect, test } from "./fixtures";
import { publicRoutes } from "./routes";

const altText =
  "Abstract illustration of rounded blocks on a dark background. One larger outlined block has faint rings spreading toward the blocks around it.";
const captionLabel = "Conceptual illustration, not Ledgerful output.";
const captionText = `${captionLabel} A change in one module can reach other modules.`;

test("home renders one concept illustration with the pinned alt, caption and dimensions", async ({ page }) => {
  await page.goto("/");

  const figures = page.locator(".concept-figure");
  await expect(figures).toHaveCount(1);
  await expect(page.locator("#problem .concept-figure")).toHaveCount(1);

  const figure = figures.first();
  const sourceTypes = await figure
    .locator("picture source")
    .evaluateAll((sources) => sources.map((source) => source.getAttribute("type")));
  expect(sourceTypes).toEqual(["image/avif", "image/webp"]);

  const image = figure.locator("img");
  await expect(image).toHaveAttribute("alt", altText);
  await expect(image).toHaveAttribute("width", "1400");
  await expect(image).toHaveAttribute("height", "700");
  await expect(image).toHaveAttribute("loading", "lazy");
  await expect(image).toHaveAttribute("decoding", "async");

  await image.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      image.evaluate((element: HTMLImageElement) => ({
        width: element.naturalWidth,
        height: element.naturalHeight,
      })),
    )
    .toEqual({ width: 1400, height: 700 });

  const selected = await image.evaluate((element: HTMLImageElement) => element.currentSrc);
  expect(new URL(selected).origin).toBe(new URL(page.url()).origin);
  expect(new URL(selected).pathname).toMatch(/\.(avif|webp)$/);

  const caption = await figure.locator(".concept-figure-caption").innerText();
  expect(caption.replace(/\s+/g, " ").trim()).toBe(captionText);

  await expect(figure.locator("figcaption strong")).toHaveText(captionLabel);
});

test("concept illustration appears only on the home page and never inside an evidence frame", async ({ page }) => {
  for (const route of publicRoutes) {
    await page.goto(route);
    const figures = page.locator(".concept-figure");
    await expect(figures).toHaveCount(route === "/" ? 1 : 0);
    await expect(page.locator(".evidence-frame .concept-figure")).toHaveCount(0);
    await expect(
      page.locator('.evidence-frame [src*="/illustrations/"], .evidence-frame [srcset*="/illustrations/"]'),
    ).toHaveCount(0);
    await expect(page.locator(".concept-figure .evidence-frame")).toHaveCount(0);
  }
});

for (const theme of ["dark", "light"] as const) {
  test(`concept illustration is visible and unframed in ${theme} theme`, async ({ page }) => {
    await page.addInitScript((selectedTheme) => {
      localStorage.setItem("ledgerful-theme", selectedTheme);
    }, theme);
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);

    const image = page.locator(".concept-figure img");
    await image.scrollIntoViewIfNeeded();
    await expect(image).toBeVisible();

    const style = await image.evaluate((element) => {
      const computed = getComputedStyle(element);
      return {
        borderTopWidth: computed.borderTopWidth,
        borderTopLeftRadius: computed.borderTopLeftRadius,
      };
    });
    expect(style.borderTopWidth).toBe("0px");
    expect(style.borderTopLeftRadius).not.toBe("0px");
  });
}

for (const width of [320, 375] as const) {
  test(`concept illustration fits the viewport at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");

    const figure = page.locator(".concept-figure");
    await figure.scrollIntoViewIfNeeded();
    const box = await figure.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeLessThanOrEqual(width);

    const dimensions = await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth);

    const imageBox = await page.locator(".concept-figure img").boundingBox();
    expect(imageBox).not.toBeNull();
    expect(Math.abs(imageBox!.height / imageBox!.width - 0.5)).toBeLessThanOrEqual(0.01);
  });
}

test("concept illustration is hidden when printing", async ({ page }) => {
  await page.goto("/");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".concept-figure")).toHaveCSS("display", "none");
});

test("concept illustration is in the served HTML without JavaScript", async ({ page }) => {
  const response = await page.request.get("/");
  expect(response.ok()).toBe(true);
  const html = await response.text();

  expect(html).toContain("/illustrations/change-reach.avif");
  expect(html).toContain('src="/illustrations/change-reach.webp"');
  expect(html).toContain(altText);
  expect(html).toContain('width="1400"');
  expect(html).toContain('height="700"');
  expect(html).toContain("Conceptual illustration, not Ledgerful output.");
  expect(html.split('class="concept-figure"').length - 1).toBe(1);
});
