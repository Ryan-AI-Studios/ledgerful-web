import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const figureOf = (page: Page) => page.locator("#reach .reach-figure");

/** True when the drawing on screen shows its final state. */
async function expectFinished(page: Page) {
  await expect
    .poll(() =>
      figureOf(page).evaluate((figure) => {
        const svg = [...figure.querySelectorAll("svg.reach-svg")].find(
          (element) => getComputedStyle(element).display !== "none",
        )!;
        const all = (selector: string) => [...svg.querySelectorAll(selector)];
        const cover = new DOMMatrix(getComputedStyle(svg.querySelector(".reach-cover")!).transform);
        const lines = all(".reach-edge, .reach-tick");
        const boxes = all(".reach-node-rect");
        return (
          cover.a === 0 &&
          lines.length > 0 &&
          lines.every((line) => parseFloat(getComputedStyle(line).strokeDashoffset) === 0) &&
          // A box that is not yet reached has a grey outline, like the track.
          boxes.every(
            (box) =>
              getComputedStyle(box).stroke !==
              getComputedStyle(svg.querySelector(".reach-track")!).stroke,
          )
        );
      }),
    )
    .toBe(true);
}

function animations(page: Page) {
  return page.locator("#reach .reach-drawing").evaluate((drawing) =>
    drawing
      .getAnimations({ subtree: true })
      .filter((animation) => animation instanceof CSSAnimation)
      .map((animation) => ({
        state: animation.playState,
        endTime: Number(animation.effect!.getComputedTiming().endTime),
      })),
  );
}

const running = async (page: Page) =>
  (await animations(page)).filter((animation) => animation.state === "running").length;

/** Animations and transitions alike. */
const moving = (page: Page) =>
  page.locator("#reach .reach-drawing").evaluate(
    (drawing) =>
      drawing.getAnimations({ subtree: true }).filter((animation) => animation.playState === "running")
        .length,
  );

/** Keeps every stage, so that the short "waiting" one cannot be missed. */
async function recordStages(page: Page) {
  await figureOf(page).evaluate((figure) => {
    const stages: string[] = [];
    Object.assign(window, { reachStages: stages });
    new MutationObserver(() => stages.push(figure.getAttribute("data-stage")!)).observe(figure, {
      attributeFilter: ["data-stage"],
    });
  });
  return () =>
    page.evaluate(() => (window as unknown as { reachStages: string[] }).reachStages.join(" "));
}

async function playInView(page: Page) {
  await page.goto("/");
  const figure = figureOf(page);
  // Until the first play it is the finished drawing.
  await expect(figure).toHaveAttribute("data-motion", "on");
  await expect(figure).toHaveAttribute("data-stage", "still");
  await figure.scrollIntoViewIfNeeded();
  await expect(figure).toHaveAttribute("data-stage", "playing");
  return figure;
}

test("plays in view, ends with the finished drawing and starts again by itself", async ({ page }) => {
  test.slow();
  await playInView(page);
  const stages = await recordStages(page);

  const started = await animations(page);
  expect(started.length).toBeGreaterThan(0);
  for (const animation of started) expect(animation.endTime).toBeLessThanOrEqual(5000);
  await expect.poll(() => running(page), { timeout: 10_000 }).toBe(0);
  await expectFinished(page);

  await expect.poll(stages, { timeout: 15_000 }).toContain("waiting playing");
});

test("Pause shows the finished drawing and stays; Play starts it, by keyboard", async ({ page }) => {
  test.setTimeout(90_000);
  const figure = await playInView(page);
  const toggle = figure.locator(".reach-toggle");
  await expect(toggle).toHaveText("Pause");
  const before = (await toggle.boundingBox())!;
  expect(before.height).toBeGreaterThanOrEqual(44);

  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveText("Play");
  await expect(figure).toHaveAttribute("data-stage", "still");
  expect(await moving(page)).toBe(0);
  await expectFinished(page);
  const after = (await toggle.boundingBox())!;
  expect(after.width).toBeCloseTo(before.width, 1);
  expect(after.height).toBeCloseTo(before.height, 1);

  // Longer than one cycle, and after leaving and coming back.
  const stages = await recordStages(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await figure.scrollIntoViewIfNeeded();
  await page.waitForTimeout(11_000);
  expect(await stages()).toBe("");
  expect(await moving(page)).toBe(0);

  await toggle.focus();
  await page.keyboard.press("Space");
  await expect(toggle).toHaveText("Pause");
  await expect.poll(stages).toContain("waiting playing");
  await expect.poll(() => running(page)).toBeGreaterThan(0);
});

test("starts again on return to view", async ({ page }) => {
  const figure = await playInView(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(figure).not.toBeInViewport();
  // Give the component's observer a frame to see that the figure has left.
  await page.waitForTimeout(500);
  const stages = await recordStages(page);
  await figure.scrollIntoViewIfNeeded();
  await expect.poll(stages).toContain("waiting playing");
});

test("plays in a short window that never shows 45% of the tall drawing", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 360 });
  await playInView(page);
});

test("a change to reduced motion while the page is open stops it", async ({ page }) => {
  const figure = await playInView(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(figure).toHaveAttribute("data-stage", "still");
  await expect(figure.locator(".reach-toggle")).toBeHidden();
  expect(await moving(page)).toBe(0);
  await expectFinished(page);
});

test("with reduced motion the drawing does not move and has no button", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const figure = figureOf(page);
  await figure.scrollIntoViewIfNeeded();
  await expect(figure).toHaveAttribute("data-stage", "still");
  await expect(figure.locator(".reach-toggle")).toBeHidden();
  expect(await animations(page)).toEqual([]);
  await expectFinished(page);
});

test("without JavaScript the finished drawing and caption are there", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  const figure = figureOf(page);
  await figure.scrollIntoViewIfNeeded();
  await expect(figure).toHaveAttribute("data-stage", "still");
  await expect(figure.locator("svg.reach-svg:visible")).toHaveCount(1);
  await expect(figure.locator("figcaption")).toContainText("Drawn from the recorded sample change.");
  await expect(figure.locator(".reach-toggle")).toBeHidden();
  await expectFinished(page);
  await context.close();
});

test("print shows the finished drawing without the button", async ({ page }) => {
  await page.goto("/");
  const figure = figureOf(page);
  await page.emulateMedia({ media: "print", colorScheme: "dark" });
  await expect(figure.locator(".reach-toggle")).toBeHidden();
  await expect(figure.locator("svg.reach-svg:visible")).toHaveCount(1);
  await expectFinished(page);

  const contrast = await figure.evaluate((element) => {
    const context = document.createElement("canvas").getContext("2d")!;
    const luminance = (color: string) => {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map((value) => {
        const part = value / 255;
        return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (one: string, two: string) => {
      const [dark, light] = [luminance(one), luminance(two)].sort((a, b) => a - b);
      return (light + 0.05) / (dark + 0.05);
    };
    const style = (selector: string) => getComputedStyle(element.querySelector(selector)!);
    return {
      addedLine: ratio(style(".reach-added-text").fill, style(".reach-added").fill),
      tick: ratio(style(".reach-tick").stroke, style(".reach-node-rect").fill),
    };
  });
  expect(contrast.addedLine).toBeGreaterThanOrEqual(4.5);
  expect(contrast.tick).toBeGreaterThanOrEqual(3);
});

for (const width of [320, 375] as const) {
  test(`no horizontal scroll at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.goto("/");
    await figureOf(page).scrollIntoViewIfNeeded();
    const size = await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    expect(size.scrollWidth).toBeLessThanOrEqual(size.clientWidth);
  });
}

for (const theme of ["dark", "light"] as const) {
  for (const width of [320, 1024, 1280] as const) {
    test(`drawing text is at least 12 px and inside its box at ${width} px, ${theme}`, async ({ page }) => {
      await page.addInitScript((selected) => {
        localStorage.setItem("ledgerful-theme", selected);
      }, theme);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const figure = figureOf(page);
      await figure.scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready);

      const result = await figure.evaluate((element) => {
        const svg = [...element.querySelectorAll<SVGSVGElement>("svg.reach-svg")].find(
          (candidate) => getComputedStyle(candidate).display !== "none",
        )!;
        const outside: string[] = [];
        const check = (text: Element, frame: Element) => {
          const inner = text.getBoundingClientRect();
          const outer = frame.getBoundingClientRect();
          if (
            inner.left < outer.left - 0.5 ||
            inner.right > outer.right + 0.5 ||
            inner.top < outer.top - 0.5 ||
            inner.bottom > outer.bottom + 0.5
          ) {
            outside.push(text.textContent ?? "");
          }
        };
        for (const node of svg.querySelectorAll(".reach-node")) {
          for (const text of node.querySelectorAll("text")) {
            check(text, node.querySelector("rect")!);
          }
        }
        const editor = svg.querySelector(".reach-editor")!;
        for (const text of svg.querySelectorAll(":scope > text, .reach-code text")) {
          check(text, editor);
        }
        const sizes = [...svg.querySelectorAll("text")].map(
          (text) => parseFloat(getComputedStyle(text).fontSize) * text.getScreenCTM()!.a,
        );
        return { outside, smallest: Math.min(...sizes) };
      });

      expect(result.outside).toEqual([]);
      // Half a hundredth for rounding in the screen matrix.
      expect(result.smallest).toBeGreaterThanOrEqual(11.995);
    });
  }
}
