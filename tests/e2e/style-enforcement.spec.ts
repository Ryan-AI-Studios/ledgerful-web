import type { Page, Response } from "@playwright/test";
import { deploymentFetch } from "../../scripts/lib/deployment-requests.mjs";
import { expect, test } from "./fixtures";
import { assertApprovedRuntimeStyles } from "./runtime-style-assertions";

// The trusted harness derives this mode from the attested package. Legacy
// packages remain inspectable without pretending these strict tests ran.
test.skip(process.env.DEPLOYMENT_STYLE_POLICY !== "strict", "Strict style policy was not attested for this deployment");

async function observeStyleViolations(page: Page) {
  await page.addInitScript(() => {
    const state = window as unknown as { __styleViolations: string[] };
    state.__styleViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      if (event.effectiveDirective.startsWith("style-src")) {
        state.__styleViolations.push(event.effectiveDirective);
      }
    });
  });
}

async function assertStrictDocument(page: Page, response: Response | null) {
  expect(response, "navigation returned a document response").not.toBeNull();
  expect(response?.status()).toBe(200);
  const csp = response?.headers()["content-security-policy"] ?? "";
  const directives = csp.split(";").map((item) => item.trim().split(/\s+/)).filter((item) => item[0]);
  const style = directives.filter(([name]) => name.toLowerCase() === "style-src");
  expect(style).toEqual([["style-src", "'self'"]]);
  expect(directives.filter(([name]) => /^style-src-(attr|elem)$/i.test(name))).toEqual([]);
  expect(response?.headers()["content-security-policy-report-only"]).toBeUndefined();

  await assertApprovedRuntimeStyles(page);
}

async function assertNoStyleViolations(page: Page) {
  const violations = await page.evaluate(() =>
    (window as unknown as { __styleViolations: string[] }).__styleViolations,
  );
  expect(violations).toEqual([]);
}

test("0636 strict responsive security styles and print", async ({ page }) => {
  await observeStyleViolations(page);
  await page.addInitScript(() => localStorage.setItem("ledgerful-theme", "system"));
  for (const { width, theme } of [
    { width: 375, theme: "dark" },
    { width: 1280, theme: "light" },
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce", media: "screen" });
    const response = await page.goto("/docs/security", { waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const inventory = page.locator(".network-inventory");
    await expect(inventory).toHaveCSS("margin-top", "32px");
    await expect(inventory.locator("article").first()).toHaveCSS("padding-top", width === 375 ? "16px" : "24px");
    await expect(inventory.getByRole("heading", { name: "Update checks" })).toBeVisible();
    expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
    const transitionDuration = await inventory.evaluate((element) => Number.parseFloat(getComputedStyle(element).transitionDuration));
    expect(transitionDuration).toBeCloseTo(0.00001, 8);
    await page.emulateMedia({ media: "print", reducedMotion: "reduce" });
    await expect(inventory).toHaveCSS("margin-top", "32px");
    const printZone = page.locator(".trust-dataflow-print .print-flow-zone--optional");
    await expect(printZone).toBeVisible();
    await expect(printZone).toHaveCSS("margin-top", "12px");
    await assertStrictDocument(page, response);
    await assertNoStyleViolations(page);
  }
});

test("0636 strict saved theme before hydration", async ({ page }) => {
  await observeStyleViolations(page);
  await page.addInitScript(() => localStorage.setItem("ledgerful-theme", "light"));
  // Suppress Next hydration while retaining the inline hashed head theme script.
  // This page-scoped route never attaches or forwards the protected bypass.
  await page.route("**/_next/static/**/*.js", (route) => route.abort());
  const response = await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator("html")).toHaveAttribute("data-theme-preference", "light");
  await expect(page.locator("html")).toHaveCSS("color-scheme", "light");
  await expect(page.locator(".theme-toggle--compact[aria-hidden='true']")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await assertStrictDocument(page, response);
  await assertNoStyleViolations(page);
});

test("0636 strict interactive theme keyboard and responsive images", async ({ page }) => {
  await observeStyleViolations(page);
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.addInitScript(() => localStorage.setItem("ledgerful-theme", "system"));
  const response = await page.goto("/", { waitUntil: "domcontentloaded" });
  const root = page.locator("html");
  const toggle = page.locator(".theme-toggle--compact[data-theme-choice]");
  await expect(toggle).toHaveAttribute("data-theme-choice", "system");
  await expect(root).toHaveAttribute("data-theme", "light");
  await toggle.focus();
  await expect(toggle).toBeFocused();
  const outline = await toggle.evaluate((element) => ({ style: getComputedStyle(element).outlineStyle, width: getComputedStyle(element).outlineWidth }));
  expect(outline.style).not.toBe("none");
  expect(Number.parseFloat(outline.width)).toBeGreaterThanOrEqual(2);
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("data-theme-choice", "dark");
  await expect(root).toHaveAttribute("data-theme", "dark");
  await expect(root).toHaveCSS("color-scheme", "dark");
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("data-theme-choice", "light");
  await expect(root).toHaveAttribute("data-theme", "light");
  await expect(root).toHaveCSS("color-scheme", "light");
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("data-theme-choice", "system");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(root).toHaveAttribute("data-theme", "dark");
  await expect(root).toHaveCSS("color-scheme", "dark");
  const pictures = page.locator(".evidence-frame picture");
  const pictureCount = await pictures.count();
  // Protected Preview uses the smoke suite from main. Check both approved
  // layouts during the transition, including the two shared dashboard images.
  const example = page.locator("#hero .hero-example .change-example-summary");
  const sources = await pictures.locator("img").evaluateAll((images) =>
    images.map((image) => image.getAttribute("src")).sort(),
  );
  const expected = [
    "/product/dashboard-change-evidence.webp",
    "/product/dashboard-dependency-changes.webp",
  ];
  if ((await example.count()) === 0) {
    expected.push("/product/dashboard-hotspots.webp");
  } else {
    await expect(example).toHaveCount(1);
    await expect(example).toBeVisible();
    await expect(example.getByRole("heading", { name: "Adding an optional invoice discount" })).toBeVisible();
    await expect(example.locator(".change-example-summary-grid")).toContainText("src/invoice.ts");
    const review = example.getByRole("link", { name: "Open the full change review" });
    await expect(review).toBeVisible();
    await expect(review).toHaveAttribute("href", "/docs/change-review");
  }
  expect(pictureCount).toBe(expected.length);
  expect(sources).toEqual(expected);
  for (let index = 0; index < pictureCount; index += 1) {
    const picture = pictures.nth(index);
    const formats = await picture.locator("source").evaluateAll((sources) =>
      sources.map((source) => source.getAttribute("type")),
    );
    expect(formats).toEqual(["image/avif", "image/webp"]);
    const image = picture.locator("img");
    await image.scrollIntoViewIfNeeded();
    await expect(image).toBeVisible();
    await expect(image).toHaveAttribute("width", /^[1-9]\d*$/);
    await expect(image).toHaveAttribute("height", /^[1-9]\d*$/);
    const width = Number(await image.getAttribute("width"));
    const height = Number(await image.getAttribute("height"));
    await expect(image).toHaveAttribute("loading", "lazy");
    await expect(image).toHaveAttribute("decoding", "async");
    await expect(image).toHaveAttribute("alt", /Ledgerful (?:local dashboard|Change Evidence)/);
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => ({
      width: element.naturalWidth,
      height: element.naturalHeight,
    }))).toEqual({ width, height });
    const selected = await image.evaluate((element: HTMLImageElement) => element.currentSrc);
    expect(new URL(selected).origin).toBe(new URL(page.url()).origin);
    expect(new URL(selected).pathname).toMatch(/\.(avif|webp)$/);
  }
  await assertStrictDocument(page, response);
  await assertNoStyleViolations(page);
});

test("0636 strict hosted verifier signed manifest and stylesheet", async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  await observeStyleViolations(page);
  if (!baseURL) throw new Error("A deployment base URL is required");
  const expectedOrigin = new URL(baseURL).origin;
  const assetResponse = (path: string) => page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.origin === expectedOrigin && url.pathname === path;
  });
  // Register the observations before navigation so fast fetches cannot be missed.
  const assets = ["/ledger/verifier.css", "/ledger/manifest.json", "/ledger/entries.ndjson"].map(assetResponse);
  const response = await page.goto("/ledger/verifier.html", { waitUntil: "domcontentloaded" });
  for (const asset of await Promise.all(assets)) expect(asset.status()).toBe(200);
  const stylesheet = page.locator('link[rel="stylesheet"][href="verifier.css"]');
  await expect(stylesheet).toHaveCount(1);
  expect(await stylesheet.evaluate((element: HTMLLinkElement) => element.sheet?.href)).toBe(new URL("/ledger/verifier.css", page.url()).href);
  await expect(page.locator("body")).toHaveCSS("margin", "32px");
  await expect(page.locator("#status")).toContainText(/Verification complete/i, { timeout: 150_000 });
  await expect(page.locator("#results p").first()).toContainText(/Manifest:\s*VALID/i);
  await expect(page.locator("#results")).toContainText(/Entries:\s*MATCH/i);
  await expect(page.locator("#results")).toContainText(/not re-verified offline/i);
  await assertStrictDocument(page, response);
  await assertNoStyleViolations(page);
});

test("0636 strict waitlist honeypot remains hidden", async ({ page }) => {
  await observeStyleViolations(page);
  const response = await page.goto("/waitlist", { waitUntil: "domcontentloaded" });
  const honeypot = page.locator('input[name="website"]');
  await expect(honeypot).toHaveCount(1);
  await expect(honeypot).toHaveAttribute("tabindex", "-1");
  await expect(honeypot).toHaveAttribute("aria-hidden", "true");
  await expect(honeypot).toHaveCSS("left", "-9999px");
  await assertStrictDocument(page, response);
  await assertNoStyleViolations(page);
});

test("0636 strict canonical landing pages behind permanent redirects", async ({ page, baseURL }) => {
  if (!baseURL) throw new Error("A deployment base URL is required");
  await observeStyleViolations(page);
  const fetchDeployment = deploymentFetch();
  for (const { source, status, destination } of [
    { source: "/pricing", status: 301, destination: "/editions" },
    { source: "/architecture/", status: 308, destination: "/architecture" },
  ]) {
    const initial = new URL(source, baseURL);
    const canonical = new URL(destination, baseURL);
    const redirect = await fetchDeployment(initial);
    await redirect.body?.cancel();
    expect(redirect.status).toBe(status);
    expect(new URL(redirect.headers.get("location") ?? "", initial).href).toBe(canonical.href);

    // On a protected immutable host make a fresh browser navigation after
    // validating Location. Its bypass header must never follow a redirect.
    const response = await page.goto(process.env.VERCEL_AUTOMATION_BYPASS_SECRET ? canonical.href : initial.href);
    await expect(page).toHaveURL(canonical.href);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await assertStrictDocument(page, response);
    await assertNoStyleViolations(page);
  }
});
