import { expect, test } from "./fixtures";

const sections = [
  { id: "edit", heading: "The edit" },
  { id: "impact", heading: "What it can affect" },
  { id: "dependencies", heading: "What changed in the dependencies" },
  { id: "checks", heading: "What actually ran" },
  { id: "record", heading: "The signed record" },
  { id: "try", heading: "Try it on your own change" },
];

const incomingRoutes = [
  "/",
  "/product",
  "/docs",
  "/docs/dashboard",
  "/docs/dependency-baselines",
  "/docs/golden-path",
];

test("0665 /docs/change-review shows every section heading and jump link", async ({ page }) => {
  await page.goto("/docs/change-review");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Review one change, from edit to result.",
  );
  await expect(page.locator(".page-hero .status-pill")).toHaveText("Available · Runs locally");
  for (const section of sections) {
    const region = page.locator(`#${section.id}`);
    await expect(region).toBeVisible();
    await expect(
      region.getByRole("heading", { level: 2, name: section.heading, exact: true }),
    ).toBeVisible();
  }
  const nav = page.getByRole("navigation", { name: "Change review sections" });
  await expect(nav.getByRole("link")).toHaveCount(sections.length);
  for (const section of sections) {
    await expect(
      nav.getByRole("link", { name: section.heading, exact: true }),
    ).toHaveAttribute("href", `#${section.id}`);
  }
});

test("0665 jump links land on their heading", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/docs/change-review");
  const nav = page.getByRole("navigation", { name: "Change review sections" });
  for (const section of sections) {
    await nav.getByRole("link", { name: section.heading, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#${section.id}$`));
    const heading = page.locator(`#${section.id} h2`);
    await expect(heading).toBeVisible();
    await expect
      .poll(async () =>
        heading.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return rect.top >= -1 && rect.top < window.innerHeight;
        }),
      )
      .toBe(true);
  }
});

for (const section of sections) {
  test(`0665 deep link /docs/change-review#${section.id} lands on its heading`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/docs/change-review#${section.id}`);
    await expect(page).toHaveURL(new RegExp(`#${section.id}$`));
    const heading = page.locator(`#${section.id} h2`);
    await expect(heading).toBeVisible();
    await expect
      .poll(async () =>
        heading.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return rect.top >= -1 && rect.top < window.innerHeight;
        }),
      )
      .toBe(true);
  });
}

test("0665 tab order reaches every jump link in order", async ({ page }) => {
  await page.goto("/docs/change-review");
  const expectedHrefs = sections.map((section) => `#${section.id}`);
  const seen: string[] = [];
  for (let step = 0; step < 120 && seen.length < expectedHrefs.length; step += 1) {
    await page.keyboard.press("Tab");
    const href = await page.evaluate(() => {
      const element = document.activeElement;
      return element instanceof HTMLAnchorElement ? element.getAttribute("href") : null;
    });
    if (href && expectedHrefs.includes(href) && !seen.includes(href)) {
      const ring = await page.evaluate(() => {
        const element = document.activeElement;
        if (!element) return null;
        const style = getComputedStyle(element);
        return { style: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) };
      });
      expect(ring?.style, `${href} has no focus outline`).not.toBe("none");
      expect(ring?.width ?? 0, `${href} outline is under 2px`).toBeGreaterThanOrEqual(2);
      seen.push(href);
    }
  }
  expect(seen).toEqual(expectedHrefs);
});

for (const route of incomingRoutes) {
  test(`0665 the link from ${route} reaches /docs/change-review`, async ({ page }) => {
    const response = await page.goto(route);
    expect(response?.ok(), route).toBe(true);
    const link = page
      .locator('a[href="/docs/change-review"], a[href^="/docs/change-review#"]')
      .first();
    await expect(link, `${route} has no link to /docs/change-review`).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(/\/docs\/change-review(?:#.*)?$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });
}

test("0665 /docs/change-review states the reading and the unknowns plainly", async ({ page }) => {
  await page.goto("/docs/change-review");
  const main = page.locator("main");
  await expect(main).toContainText("Our reading of the source, not tool output");
  await expect(main).toContainText(
    "Both callers still call invoiceTotal without a discount, so neither applies one yet.",
  );
  await expect(main).toContainText("not by itself a defect");
  await expect(main).toContainText("number of test cases");
  await expect(main).toContainText("Whether every affected test was included is unknown.");
  await expect(main).toContainText("testCasesRun: null");
  await expect(main).toContainText('testCaseCountStatus: "unavailable"');
  await expect(main).toContainText("selectionCompleteness");
  await expect(main).toContainText("not-established");
  await expect(main).toContainText("not altered since it was signed");
  await expect(main).toContainText("does not show that the code is right");
});

test("0665 /docs/change-review has no horizontal page overflow at 375px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/docs/change-review");
  const size = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(size.scrollWidth, JSON.stringify(size)).toBeLessThanOrEqual(size.clientWidth);
});
