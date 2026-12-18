import { createHash } from "node:crypto";
import type { Page, TestInfo } from "@playwright/test";
import { expect, test } from "./fixtures";
import { docTopics } from "../../src/lib/content/docs";
import { deploymentLabels, maturityLabels } from "../../src/lib/content/features";
import { pageDescriptions } from "../../src/lib/content/navigation";
import { productGroups } from "../../src/lib/content/product-tasks";

const themes = ["dark", "light"] as const;
type Theme = (typeof themes)[number];

const entryCount = productGroups.reduce((total, group) => total + group.entries.length, 0);

async function openProduct(page: Page, width: number, theme: Theme, height = 812) {
  await page.addInitScript((value) => localStorage.setItem("ledgerful-theme", value), theme);
  await page.setViewportSize({ width, height });
  await page.goto("/product");
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

async function attachView(page: Page, testInfo: TestInfo, name: string, extra: Record<string, unknown>) {
  const body = await page.screenshot({ fullPage: true });
  const screenshotFile = `${createHash("sha1").update(body).digest("hex")}.png`;
  await testInfo.attach(`${name}.png`, { body, contentType: "image/png" });
  await testInfo.attach(`${name}.json`, {
    body: JSON.stringify({ probe: "0680-product", name, screenshotFile, ...extra }),
    contentType: "application/json",
  });
}

test("0680 /product lists the task sections in order with stable anchors", async ({ page }) => {
  await page.goto("/product");
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.locator("h1")).toHaveText("Start from the task you have.");
  const ids = await page.locator("main section[id]").evaluateAll((elements) => elements.map((element) => element.id));
  expect(ids).toEqual([...productGroups.map((group) => group.id), "get-started"]);

  const jump = page.getByRole("navigation", { name: "Product tasks" }).getByRole("link");
  await expect(jump).toHaveCount(productGroups.length);
  for (const [index, group] of productGroups.entries()) {
    await expect(jump.nth(index)).toHaveAttribute("href", `#${group.id}`);
    await expect(jump.nth(index)).toHaveText(group.label);
    await expect(page.locator(`#${group.id} h2`)).toHaveText(group.label);
    await expect(page.locator(`#${group.id} li.product-entry`)).toHaveCount(group.entries.length);
  }
});

test("0680 /product jump links work with JavaScript disabled", async ({ browser }) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    reducedMotion: "reduce",
    viewport: { width: 375, height: 812 },
  });
  const page = await context.newPage();
  await page.goto("/product");
  const nav = page.getByRole("navigation", { name: "Product tasks" });
  for (const group of productGroups) {
    await nav.getByRole("link", { name: group.label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#${group.id}$`));
    const top = await page.locator(`#${group.id}`).evaluate((element) => element.getBoundingClientRect().top);
    expect(top, `${group.id} did not scroll into view`).toBeGreaterThanOrEqual(-1);
    expect(top, `${group.id} is below the first screen`).toBeLessThan(812);
  }
  await context.close();
});

test("0680 /product serves every onward link in its HTML and each one resolves", async ({ request }) => {
  const html = await (await request.get("/product")).text();
  const expected = new Set<string>();
  for (const group of productGroups) for (const entry of group.entries) for (const link of entry.links) expected.add(link.href);
  for (const href of expected) expect(html, `${href} is missing from the served HTML`).toContain(`href="${href}"`);
  for (const href of expected) {
    if (href.startsWith("#")) {
      expect(html, href).toContain(`id="${href.slice(1)}"`);
      continue;
    }
    const [route, fragment] = href.split("#");
    const response = await request.get(route);
    expect(response.status(), href).toBe(200);
    if (fragment) expect(await response.text(), href).toContain(`id="${fragment}"`);
  }
  for (const href of ["/install", "/docs/cli", "/docs/releases"]) {
    expect(html, `${href} is missing from the served HTML`).toContain(`href="${href}"`);
  }
});

test("0680 /product states availability for every entry, taken from its docs topic", async ({ page }) => {
  await page.goto("/product");
  const rows = page.locator("li.product-entry");
  await expect(rows).toHaveCount(entryCount);
  const expected = productGroups.flatMap((group) =>
    group.entries.map((entry) => {
      const topic = docTopics.find((candidate) => candidate.title === entry.topic);
      return `${maturityLabels[topic!.maturity]} · ${deploymentLabels[topic!.deployment]}`;
    }),
  );
  for (let index = 0; index < entryCount; index += 1) {
    const pill = rows.nth(index).locator(".status-pill");
    const topic = docTopics.find((candidate) => candidate.title === productGroups.flatMap((group) => group.entries)[index].topic);
    await expect(pill).toHaveCount(1);
    await expect(pill).toHaveText(expected[index]);
    if (topic?.maturity === "beta") {
      await expect(pill).toContainText("Beta");
    } else {
      await expect(pill).not.toHaveText(/Beta|Planned/);
    }
  }
  const teamSync = page.locator("#team-sync");
  await expect(teamSync).toHaveCount(1);
  await expect(teamSync.locator(".status-pill")).toHaveText("Beta · Runs locally");
  await expect(teamSync.locator('a[href="/docs/sync"]')).toBeVisible();
  await expect(page.locator("#ask-repository")).toContainText("If you select a configured cloud model");
});

test("0680 /product metadata and sitemap agree and it has one robots tag", async ({ page, request }) => {
  await page.goto("/product");
  await expect(page).toHaveTitle("What Ledgerful does, by task");
  const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
  expect(new URL(canonical!).pathname).toBe("/product");
  const ogUrl = await page.locator('meta[property="og:url"]').getAttribute("content");
  expect(new URL(ogUrl!).pathname).toBe("/product");
  const ogImage = await page.locator('meta[property="og:image"]').getAttribute("content");
  expect(new URL(ogImage!).pathname).toBe("/og/home.png");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", pageDescriptions.product);
  await expect(page.locator('meta[name="robots"]')).toHaveCount(1);
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).toMatch(/<loc>[^<]+\/product<\/loc>/);
  expect(sitemap).not.toContain("#");
});

for (const theme of themes) {
  for (const width of [320, 375, 1280] as const) {
    test(`0680 /product is readable at ${width}px in ${theme}`, async ({ page }, testInfo) => {
      await openProduct(page, width, theme, width < 1000 ? 812 : 900);
      const size = await page.evaluate(() => ({
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
      }));
      expect(size.scrollWidth, JSON.stringify(size)).toBeLessThanOrEqual(size.clientWidth);

      const small = await page.locator(".product-jump a, .product-links a").evaluateAll((elements) =>
        elements
          .map((element) => {
            const rect = element.getBoundingClientRect();
            return { text: element.textContent?.trim() ?? "", width: rect.width, height: rect.height };
          })
          .filter((box) => box.height < 43.5),
      );
      expect(small, "links under 44px tall").toEqual([]);
      await attachView(page, testInfo, `product-${width}-${theme}`, { width, theme, ...size });
    });
  }
}

test("0680 /product jump links are keyboard reachable with a visible focus ring", async ({ page }) => {
  await page.goto("/product");
  const links = page.getByRole("navigation", { name: "Product tasks" }).getByRole("link");
  const count = productGroups.length;
  await links.first().focus();
  for (let index = 0; index < count; index += 1) {
    await expect(links.nth(index)).toBeFocused();
    const ring = await links.nth(index).evaluate((element) => {
      const style = getComputedStyle(element);
      return { style: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) };
    });
    expect(ring.style, `link ${index} has no focus outline`).not.toBe("none");
    expect(ring.width, `link ${index} outline is under 2px`).toBeGreaterThanOrEqual(2);
    if (index < count - 1) await page.keyboard.press("Tab");
  }
  await page.keyboard.press("Tab");
  const insideFirstGroup = await page.evaluate(() => Boolean(document.activeElement?.closest("#explore")));
  expect(insideFirstGroup, "focus did not move into the first task section").toBe(true);
});

test("0680 /product shows no inventory id and no unreleased wording", async ({ page }) => {
  await page.goto("/product");
  const text = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  expect(text).not.toMatch(/\b(cli|cli-mode|dashboard|integration|api)\.[a-z][a-z0-9-]*/);
  expect(text).not.toMatch(/\b(coming soon|roadmap|upcoming)\b/i);
  expect(text).not.toMatch(/\bPlanned\b/);
  const html = await page.content();
  expect(html).not.toContain("capabilityIds");
});
