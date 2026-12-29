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
    "The two callers in src still call invoiceTotal without a discount, so neither applies one yet.",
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

const examplePaths = [
  {
    path: "src/invoice.ts",
    role: "Edited file",
    otherRoles: ["Often changed together"],
    meaning: "The comparison lists this as a changed file.",
  },
  {
    path: "tests/invoice.test.ts",
    role: "Edited test file",
    otherRoles: ["Often changed together"],
    meaning: "The comparison lists this as a changed file.",
  },
  {
    path: "src/report.ts",
    role: "Caller",
    otherRoles: [],
    meaning:
      "The scan lists this as a must-touch file. Its output names a function here that calls the edited code.",
  },
  {
    path: "src/server.ts",
    role: "Caller",
    otherRoles: [],
    meaning:
      "The scan lists this as a must-touch file. Its output names a function here that calls the edited code.",
  },
  {
    path: "src/discount.ts",
    role: "Added dependency target",
    otherRoles: [],
    meaning: "The comparison found a new call from src/invoice.ts to this file.",
  },
  {
    path: "src/tax.ts",
    role: "Often changed together",
    otherRoles: [],
    meaning: "The scan reports 87% coupling with src/invoice.ts, based on past commits.",
  },
] as const;

test("0673 every observed path opens by mouse and keyboard and names itself in text", async ({
  page,
}) => {
  await page.goto("/docs/change-review");
  const rows = page.locator("details.change-example-path");
  await expect(rows).toHaveCount(examplePaths.length);
  const names = await rows.evaluateAll((elements) =>
    elements.map((element) => element.getAttribute("name")),
  );
  expect(names.every((name) => name !== null && name.length > 0)).toBe(true);
  expect(new Set(names).size).toBe(1);

  for (let index = 0; index < examplePaths.length; index += 1) {
    const expected = examplePaths[index];
    const row = rows.nth(index);
    const summary = row.locator("summary");
    await expect(summary).toContainText(expected.path);
    await expect(summary).toContainText(expected.role);
    for (const otherRole of expected.otherRoles) {
      await expect(summary).not.toContainText(otherRole);
    }
    await summary.click();
    await expect(row).toHaveAttribute("open", "");
    const panel = row.locator(".change-example-path-panel");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText(expected.path);
    await expect(panel).toContainText(expected.role);
    for (const otherRole of expected.otherRoles) {
      await expect(panel).toContainText(otherRole);
    }
    await expect(panel).toContainText(expected.meaning);
    await expect(panel).toContainText("Command");
    await expect(panel).toContainText("Recorded value");
    await summary.click();
    await expect(row).not.toHaveAttribute("open", "");
  }

  for (let index = 0; index < examplePaths.length; index += 1) {
    const expected = examplePaths[index];
    const row = rows.nth(index);
    const summary = row.locator("summary");
    await summary.focus();
    await expect(summary).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(row).toHaveAttribute("open", "");
    const panel = row.locator(".change-example-path-panel");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText(`Evidence for ${expected.path}`);
    await expect(panel).toContainText(expected.meaning);
    await page.keyboard.press(index === 0 ? "Space" : "Enter");
    await expect(row).not.toHaveAttribute("open", "");
  }
});

test("0673 change example keeps the same facts with JavaScript disabled", async ({
  browser,
}) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 1280, height: 900 },
  });
  try {
    const page = await context.newPage();
    await page.goto("/docs/change-review");
    const main = page.locator("main");
    for (const fact of [
      "Edited file",
      "src/invoice.ts",
      "Callers",
      "src/report.ts",
      "src/server.ts",
      "Added dependency",
      "src/discount.ts",
      "4 planned, 4 recorded, 4 passed",
    ]) {
      await expect(main).toContainText(fact);
    }
    const summaryLink = page.locator('.change-example-summary a[href="#impact"]');
    await expect(summaryLink).toBeVisible();
    await expect(summaryLink).toHaveText("Inspect each path");
    await expect(
      page.locator('.change-example-summary a[href="/docs/change-review"]'),
    ).toHaveCount(0);
    const impact = page.locator("#impact");
    await expect(impact.locator(".change-example-paths")).toBeVisible();
    await expect(impact).toContainText("Observed paths");
    const rows = impact.locator("details.change-example-path");
    await expect(rows).toHaveCount(examplePaths.length);
    for (let index = 0; index < examplePaths.length; index += 1) {
      const summary = rows.nth(index).locator("summary");
      await expect(summary).toContainText(examplePaths[index].path);
      await expect(summary).toContainText(examplePaths[index].role);
    }
    const checks = page.locator("#checks");
    await expect(checks.locator(".change-example-commands")).toBeVisible();
    for (const fact of [
      "Planned commands (dry run, nothing executed)",
      "Recorded results",
      "git diff --cached --check",
      "npm run build",
      "Planned",
      "Passed",
      "scope requested: full, scope executed: full",
    ]) {
      await expect(checks).toContainText(fact);
    }
    await expect(checks).not.toContainText("Observed paths");
    await expect(impact).not.toContainText("Recorded results");
    const first = rows.first();
    await first.locator("summary").click();
    await expect(first).toHaveAttribute("open", "");
    const panel = first.locator(".change-example-path-panel");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("src/invoice.ts");
    await expect(panel).toContainText("ledgerful baseline compare invoice-parent --json");
    await expect(panel).toContainText('"src/invoice.ts"');
    await expect(panel).toContainText("The comparison lists this as a changed file.");
    await expect(panel).toContainText(
      "The scan reports 87% coupling with src/tax.ts, based on past commits.",
    );
  } finally {
    await context.close();
  }
});

test("0673 paths stay in #impact and commands stay in #checks in story order", async ({
  page,
}) => {
  await page.goto("/docs/change-review");
  const summaryLink = page.locator(".change-example-summary a");
  await expect(summaryLink).toHaveAttribute("href", "#impact");
  await expect(summaryLink).toHaveText("Inspect each path");

  const impact = page.locator("#impact");
  await expect(impact.locator(".change-example-paths")).toBeVisible();
  await expect(impact).toContainText("Observed paths");
  await expect(impact.locator("details.change-example-path")).toHaveCount(examplePaths.length);
  await expect(impact).not.toContainText("Planned commands");
  await expect(impact).not.toContainText("Recorded results");

  const checks = page.locator("#checks");
  await expect(checks.locator(".change-example-commands")).toBeVisible();
  for (const fact of [
    "The executed attempt recorded 4 commands with exit code 0.",
    "The dry run planned 4 commands and executed none.",
    "Planned commands (dry run, nothing executed)",
    "Recorded results",
    "ledgerful verify --scope full --capture-change-evidence --json --dry-run",
    "ledgerful verify --scope full --capture-change-evidence --json",
    "npm run test:ci",
    "scope requested: full, scope executed: full",
    "What remains unknown",
  ]) {
    await expect(checks).toContainText(fact);
  }
  await expect(checks.locator(".change-example-commands")).not.toContainText(
    "What remains unknown",
  );
  await expect(
    checks.locator('table[aria-label="Planned commands from the dry run"] tbody tr'),
  ).toHaveCount(4);
  await expect(
    checks.locator('table[aria-label="Recorded command results"] tbody tr'),
  ).toHaveCount(4);
  await expect(page.locator("main")).not.toContainText("listed above");

  const checksText = await checks.innerText();
  const plannedIndex = checksText.indexOf("Planned commands (dry run, nothing executed)");
  const recordedIndex = checksText.indexOf("Recorded results");
  const scopeIndex = checksText.indexOf("scope requested: full, scope executed: full");
  const unknownIndex = checksText.indexOf("What remains unknown");
  expect(plannedIndex).toBeGreaterThanOrEqual(0);
  expect(recordedIndex).toBeGreaterThan(plannedIndex);
  expect(scopeIndex).toBeGreaterThan(recordedIndex);
  expect(unknownIndex).toBeGreaterThan(scopeIndex);

  const impactTop = await impact.evaluate(
    (element) => element.getBoundingClientRect().top + window.scrollY,
  );
  const checksTop = await checks.evaluate(
    (element) => element.getBoundingClientRect().top + window.scrollY,
  );
  expect(checksTop).toBeGreaterThan(impactTop);
});

test("0673 change example reading order matches document order and visible order", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto("/docs/change-review");
  const mainText = await page.locator("main").innerText();
  const heroTitle = mainText.indexOf("Review one change, from edit to result.");
  const compactStart = mainText.indexOf("Example change at a glance");
  expect(heroTitle).toBeGreaterThanOrEqual(0);
  expect(compactStart).toBeGreaterThan(heroTitle);
  expect(await page.locator(".change-example-summary dt").allInnerTexts()).toEqual([
    "Edited file",
    "Callers",
    "Added dependency",
    "Commands",
  ]);
  const compactBox = await page.locator(".change-example-summary").evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { top: rect.top + window.scrollY, bottom: rect.bottom + window.scrollY };
  });
  const heroBox = await page.locator(".page-hero").evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { top: rect.top + window.scrollY, bottom: rect.bottom + window.scrollY };
  });
  expect(compactBox.top).toBeGreaterThanOrEqual(heroBox.bottom - 1);
  const editTop = await page
    .locator("#edit")
    .evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
  expect(compactBox.bottom).toBeLessThanOrEqual(editTop);
  const pathsSectionId = await page
    .locator(".change-example-paths")
    .evaluate((element) => element.closest("section")?.id ?? null);
  expect(pathsSectionId).toBe("impact");
  const commandsSectionId = await page
    .locator(".change-example-commands")
    .evaluate((element) => element.closest("section")?.id ?? null);
  expect(commandsSectionId).toBe("checks");

  const pathOrder = await page.locator("details.change-example-path").evaluateAll((elements) =>
    elements.map((element) => ({
      path: element.querySelector("summary code")?.textContent ?? "",
      top: element.getBoundingClientRect().top + window.scrollY,
    })),
  );
  expect(pathOrder.map((row) => row.path)).toEqual(examplePaths.map((row) => row.path));
  for (let index = 1; index < pathOrder.length; index += 1) {
    expect(pathOrder[index].top).toBeGreaterThanOrEqual(pathOrder[index - 1].top);
  }
  expect(await page.locator(".change-example-command-group h3").allInnerTexts()).toEqual([
    "Planned commands (dry run, nothing executed)",
    "Recorded results",
  ]);
  const pathsText = await page.locator("#impact .change-example-detail").innerText();
  const observedIndex = pathsText.indexOf("Observed paths");
  expect(observedIndex).toBeGreaterThanOrEqual(0);
  expect(pathsText.indexOf("history from past commits, not a dependency")).toBeGreaterThan(
    observedIndex,
  );
  const impactText = await page.locator("#impact").innerText();
  expect(impactText.indexOf("Planned commands")).toBe(-1);
  expect(impactText.indexOf("Recorded results")).toBe(-1);
  const checksText = await page.locator("#checks").innerText();
  const plannedIndex = checksText.indexOf("Planned commands (dry run, nothing executed)");
  const recordedIndex = checksText.indexOf("Recorded results");
  const unknownIndex = checksText.indexOf("What remains unknown");
  expect(plannedIndex).toBeGreaterThanOrEqual(0);
  expect(recordedIndex).toBeGreaterThan(plannedIndex);
  expect(unknownIndex).toBeGreaterThan(recordedIndex);
});

test("0673 change example keeps its details usable with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/docs/change-review");
  const row = page.locator("details.change-example-path").first();
  await row.locator("summary").click();
  await expect(row).toHaveAttribute("open", "");
  await expect(row.locator(".change-example-path-panel")).toBeVisible();
  const motion = await page.evaluate(() => {
    const summary = document.querySelector("details.change-example-path > summary");
    const summaryStyle = summary ? getComputedStyle(summary) : null;
    const toMs = (value: string) =>
      value.endsWith("ms") ? Number.parseFloat(value) : Number.parseFloat(value) * 1000;
    return {
      reduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
      transitionMs: summaryStyle
        ? summaryStyle.transitionDuration.split(",").map((value) => toMs(value.trim()))
        : [],
      animationMs: summaryStyle
        ? summaryStyle.animationDuration.split(",").map((value) => toMs(value.trim()))
        : [],
    };
  });
  expect(motion.reduced).toBe(true);
  expect(motion.scrollBehavior).toBe("auto");
  for (const duration of [...motion.transitionMs, ...motion.animationMs]) {
    expect(duration).toBeLessThanOrEqual(0.011);
  }
});

for (const width of [320, 375] as const) {
  test(`0673 change example has no horizontal overflow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/docs/change-review");
    const assertNoOverflow = async (label: string) => {
      const size = await page.evaluate(() => ({
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
      }));
      expect(size.scrollWidth, `${label}: ${JSON.stringify(size)}`).toBeLessThanOrEqual(
        size.clientWidth,
      );
    };
    await expect(page.locator(".change-example-summary")).toBeVisible();
    await assertNoOverflow("closed");
    const rows = page.locator("details.change-example-path");
    const count = await rows.count();
    for (let index = 0; index < count; index += 1) {
      const summary = rows.nth(index).locator("summary");
      await summary.click();
      await expect(rows.nth(index)).toHaveAttribute("open", "");
      await assertNoOverflow(`open ${examplePaths[index].path}`);
      await summary.click();
    }
  });
}

for (const width of [375, 1280] as const) {
  test(`0673 change example controls meet the 44px minimum at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/docs/change-review");
    const controls = page.locator(
      ".change-example-summary-link, details.change-example-path > summary",
    );
    const count = await controls.count();
    expect(count).toBe(examplePaths.length + 1);
    for (let index = 0; index < count; index += 1) {
      const control = controls.nth(index);
      await control.scrollIntoViewIfNeeded();
      const box = await control.boundingBox();
      expect(box, `control ${index} has no box`).not.toBeNull();
      expect(box?.height ?? 0, `control ${index} height`).toBeGreaterThanOrEqual(44);
      expect(box?.width ?? 0, `control ${index} width`).toBeGreaterThanOrEqual(44);
    }
    const firstSummary = page.locator("details.change-example-path > summary").first();
    await firstSummary.focus();
    await expect(firstSummary).toBeFocused();
    const outline = await firstSummary.evaluate((element) => {
      const style = getComputedStyle(element);
      return { style: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) };
    });
    expect(outline.style).not.toBe("none");
    expect(outline.width).toBeGreaterThanOrEqual(2);
  });
}
