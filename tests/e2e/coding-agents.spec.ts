import { expect, test } from "./fixtures";
import { mcpTools } from "../../src/lib/content/docs-pages";

const sections = [
  { id: "connect", heading: "Connect your agent" },
  { id: "ask", heading: "Ask before editing" },
  { id: "why", heading: "Find out why" },
  { id: "check", heading: "Make the edit and check it" },
  { id: "answers", heading: "Three kinds of answer" },
  { id: "data", heading: "What leaves your machine" },
];

const incomingRoutes = [
  "/product",
  "/docs",
  "/docs/mcp",
  "/docs/change-review",
  "/docs/dependency-baselines",
];

test("0666 /docs/coding-agents shows every section heading and jump link", async ({ page }) => {
  await page.goto("/docs/coding-agents");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Give your coding agent the project's rules before it edits.",
  );
  await expect(page.locator(".page-hero .status-pill")).toHaveText("Available · Runs locally");
  for (const section of sections) {
    const region = page.locator(`#${section.id}`);
    await expect(region).toBeVisible();
    await expect(
      region.getByRole("heading", { level: 2, name: section.heading, exact: true }),
    ).toBeVisible();
  }
  const nav = page.getByRole("navigation", { name: "Coding agent sections" });
  await expect(nav.getByRole("link")).toHaveCount(sections.length);
  for (const section of sections) {
    await expect(
      nav.getByRole("link", { name: section.heading, exact: true }),
    ).toHaveAttribute("href", `#${section.id}`);
  }
});

test("0666 jump links land on their heading", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/docs/coding-agents");
  const nav = page.getByRole("navigation", { name: "Coding agent sections" });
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
  test(`0666 deep link /docs/coding-agents#${section.id} lands on its heading`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/docs/coding-agents#${section.id}`);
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

test("0666 tab order reaches every jump link in order", async ({ page }) => {
  await page.goto("/docs/coding-agents");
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
  test(`0666 the link from ${route} reaches /docs/coding-agents`, async ({ page }) => {
    const response = await page.goto(route);
    expect(response?.ok(), route).toBe(true);
    const link = page
      .locator('a[href="/docs/coding-agents"], a[href^="/docs/coding-agents#"]')
      .first();
    await expect(link, `${route} has no link to /docs/coding-agents`).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(/\/docs\/coding-agents(?:#.*)?$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });
}

test("0666 /docs/coding-agents links to MCP setup and change review", async ({ page }) => {
  await page.goto("/docs/coding-agents");
  await expect(
    page.locator('main a[href="/docs/mcp"]').first(),
  ).toBeVisible();
  await expect(
    page.locator('main a[href="/docs/change-review"]').first(),
  ).toBeVisible();
});

test("0666 /docs/coding-agents states the recorded run and its limits plainly", async ({ page }) => {
  await page.goto("/docs/coding-agents");
  const main = page.locator("main");
  await expect(main).toContainText("sample repository");
  await expect(main).toContainText("separate local run");
  await expect(main).toContainText("hosted capture");
  await expect(main).toContainText("one recorded decision and one edit");
  await expect(main).toContainText("does not test the connection");
  await expect(main).toContainText("a line containing only ... marks lines omitted from a capture.");
  await expect(main).toContainText("An example prompt you can try:");
  await expect(main).toContainText("Apply the loyalty discount in the monthly report.");
  await expect(main).toContainText(
    "A script made the tool calls below. No agent conversation was recorded.",
  );
  await expect(main).toContainText("The answer is advice.");
  await expect(main).toContainText("permission is always unknown");
  await expect(main).toContainText("STORAGE_UNAVAILABLE");
  await expect(main).toContainText("ARCHITECTURE_STORAGE_UNAVAILABLE");
  await expect(main).toContainText("No new session is needed.");
  await expect(main).toContainText("right before this check");
  await expect(main).toContainText("Ledgerful reports that gap instead of hiding it.");
  await expect(main).toContainText("monthlyReport");
  await expect(main).toContainText('"mappingKind": "none"');
  await expect(main).toContainText(
    'git commit -m "Apply the loyalty discount in the monthly report"',
  );
  await expect(main).toContainText("The recorded run staged the edit with git add -A first.");
  await expect(main).toContainText(
    "The project's own commands pass, and the boundary check still fails.",
  );
  await expect(main).toContainText("No MCP tool ran the tests here.");
  await expect(main).toContainText("Your agent is a separate program.");
  await expect(main).toContainText("may be sent to its own model provider");
  await expect(main.locator("#data code")).toHaveText([
    "LEDGERFUL_MCP_ALLOW_CLOUD_EGRESS=1",
    "LEDGERFUL_NO_NETWORK=1",
  ]);
  await expect(main).toContainText("Tool responses are Ledgerful's.");
});

test("0666 /docs/mcp states that verify_plan predicts the plan and runs nothing", async ({
  page,
}) => {
  const tool = mcpTools.find((candidate) => candidate.name === "verify_plan");
  expect(tool?.description).toBe(
    "Predicts the verification plan for current changes and runs nothing.",
  );
  await page.goto("/docs/mcp");
  const table = page.locator('table[aria-label="Ledgerful MCP tools"]');
  const row = table.locator("tbody tr").filter({
    has: page.locator("th code", { hasText: /^verify_plan$/ }),
  });
  await expect(row).toHaveCount(1);
  await expect(row.locator("td")).toContainText(
    "Predicts the verification plan for current changes and runs nothing.",
  );
});

test("0666 /docs/mcp describes the repository root without layout.root", async ({ page }) => {
  await page.goto("/docs/mcp");
  const body = page.locator("body");
  await expect(body).toContainText("reads the repository root from the current working directory");
  await expect(body).not.toContainText("layout.root");
});

for (const width of [320, 375] as const) {
  test(`0666 /docs/coding-agents fits and its wide tables scroll by keyboard at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.goto("/docs/coding-agents");
    const size = await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    expect(size.scrollWidth, JSON.stringify(size)).toBeLessThanOrEqual(size.clientWidth);

    const wrappers = page.locator("main .table-scroll-wrapper");
    await expect(wrappers).toHaveCount(3);
    for (const wrapper of await wrappers.all()) {
      const overflow = await wrapper.evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      );
      if (overflow <= 0) continue;
      await expect(wrapper).toHaveAttribute("role", "region");
      await expect(wrapper).toHaveAttribute("aria-label", /horizontally scrollable/);
      await expect(wrapper).toHaveAttribute("tabindex", "0");
      await wrapper.focus();
      await page.keyboard.press("ArrowRight");
      await expect.poll(() => wrapper.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    }
  });
}
