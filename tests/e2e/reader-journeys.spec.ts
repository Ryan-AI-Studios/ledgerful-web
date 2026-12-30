import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { codingAgentsConnect } from "../../src/lib/content/coding-agents";
import {
  BREW_COMMAND,
  SOURCE_TOOLCHAIN_SETUP,
} from "../../src/lib/content/install";

const DESKTOP = { width: 1440, height: 900 } as const;
const PHONE = { width: 375, height: 812 } as const;
const DEFAULT_BASE_URL = "http://127.0.0.1:4180";

type Modality = "keyboard" | "touch";

type RequestGuard = {
  external: string[];
  submissions: string[];
};

type ActiveInfo = {
  tag: string;
  text: string;
  href: string | null;
  ariaLabel: string | null;
  className: string;
  inTry: boolean;
};

async function guardServerOnly(
  context: BrowserContext,
  baseURL: string | undefined,
): Promise<RequestGuard> {
  const origin = new URL(baseURL ?? DEFAULT_BASE_URL).origin;
  const guard: RequestGuard = { external: [], submissions: [] };
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = request.url();
    let parsed: URL | null = null;
    try {
      parsed = new URL(url);
    } catch {
      parsed = null;
    }
    if (!parsed || parsed.origin !== origin) {
      guard.external.push(url);
      await route.abort("blockedbyclient");
      return;
    }
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) {
      guard.submissions.push(`${request.method()} ${url}`);
      await route.abort("blockedbyclient");
      return;
    }
    await route.fallback();
  });
  return guard;
}

function expectOnlyTestServer(guard: RequestGuard) {
  expect(
    guard.external,
    `requests left the test server: ${guard.external.join(", ")}`,
  ).toEqual([]);
  expect(
    guard.submissions,
    `a form or data submission was attempted: ${guard.submissions.join(", ")}`,
  ).toEqual([]);
}

function trackDocumentRedirects(page: Page) {
  const redirects: string[] = [];
  page.on("response", (response) => {
    const status = response.status();
    if (
      response.request().resourceType() === "document" &&
      status >= 300 &&
      status < 400
    ) {
      redirects.push(`${status} ${response.url()}`);
    }
  });
  return redirects;
}

async function activeInfo(page: Page): Promise<ActiveInfo> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement)) {
      return {
        tag: "",
        text: "",
        href: null,
        ariaLabel: null,
        className: "",
        inTry: false,
      };
    }
    return {
      tag: element.tagName,
      text: (element.textContent ?? "").replace(/\s+/g, " ").trim(),
      href: element.getAttribute("href"),
      ariaLabel: element.getAttribute("aria-label"),
      className: typeof element.className === "string" ? element.className : "",
      inTry: Boolean(element.closest("#try")),
    };
  });
}

async function tabUntil(
  page: Page,
  description: string,
  predicate: (info: ActiveInfo) => boolean,
  maxTabs = 400,
): Promise<ActiveInfo> {
  let info = await activeInfo(page);
  for (let index = 0; index < maxTabs; index += 1) {
    await page.keyboard.press("Tab");
    info = await activeInfo(page);
    if (predicate(info)) return info;
  }
  throw new Error(
    `Keyboard could not reach ${description}. Last focus: ${JSON.stringify(info)}`,
  );
}

async function clearFocus(page: Page) {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
}

async function installClipboardMock(context: BrowserContext) {
  await context.addInitScript(() => {
    let denied = false;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        async writeText(command: string) {
          if (denied) throw new Error("denied");
          document.documentElement.dataset.clipboardWrite = command;
        },
        async readText() {
          return document.documentElement.dataset.clipboardWrite ?? "";
        },
      },
    });
    (
      window as unknown as { __setClipboardDenied: (value: boolean) => void }
    ).__setClipboardDenied = (value: boolean) => {
      denied = value;
    };
  });
}

async function setClipboardDenied(page: Page, denied: boolean) {
  await page.evaluate((value) => {
    (
      window as unknown as { __setClipboardDenied: (next: boolean) => void }
    ).__setClipboardDenied(value);
  }, denied);
}

async function homeToWorkedExample(
  page: Page,
  context: BrowserContext,
  baseURL: string | undefined,
  modality: Modality,
) {
  const guard = await guardServerOnly(context, baseURL);
  const redirects = trackDocumentRedirects(page);
  const response = await page.goto("/", { waitUntil: "load" });
  expect(response?.status(), "home page status").toBe(200);

  const homeLink = page.getByRole("link", {
    name: "See an example change",
    exact: true,
  });
  if (modality === "keyboard") {
    await tabUntil(
      page,
      "home link See an example change",
      (info) =>
        info.tag === "A" &&
        info.href === "/docs/change-review" &&
        info.text.includes("See an example change"),
    );
    await page.keyboard.press("Enter");
  } else {
    await homeLink.tap();
  }

  await expect(page).toHaveURL(/\/docs\/change-review$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Review one change, from edit to result.",
  );
  expect(redirects, "unexpected redirect to the worked example").toEqual([]);

  const firstPath = page.locator("details.change-example-path").first();
  const firstSummary = firstPath.locator("summary");
  if (modality === "keyboard") {
    await clearFocus(page);
    await tabUntil(
      page,
      "first observed path summary",
      (info) =>
        info.tag === "SUMMARY" &&
        info.className.includes("change-example-path-summary"),
    );
    await page.keyboard.press("Enter");
  } else {
    await firstSummary.tap();
  }

  await expect(firstPath).toHaveAttribute("open", "");
  const panel = firstPath.locator(".change-example-path-panel");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("src/invoice.ts");
  await expect(panel).toContainText("Recorded value");
  await expect(panel).toContainText(
    "ledgerful baseline compare invoice-parent --json",
  );
  expectOnlyTestServer(guard);
}

async function workedExampleToInstall(
  page: Page,
  context: BrowserContext,
  baseURL: string | undefined,
  modality: Modality,
) {
  await installClipboardMock(context);
  const guard = await guardServerOnly(context, baseURL);
  const redirects = trackDocumentRedirects(page);
  const response = await page.goto("/docs/change-review#try", {
    waitUntil: "load",
  });
  expect(response?.status(), "worked example status").toBe(200);

  const trySection = page.locator("#try");
  const installLink = trySection.getByRole("link", {
    name: "Install Ledgerful",
    exact: true,
  });
  await expect(installLink).toHaveAttribute("href", "/install");

  if (modality === "keyboard") {
    await clearFocus(page);
    await tabUntil(
      page,
      "Install Ledgerful link in #try",
      (info) =>
        info.tag === "A" &&
        info.href === "/install" &&
        info.text === "Install Ledgerful" &&
        info.inTry,
    );
    await page.keyboard.press("Enter");
  } else {
    await installLink.tap();
  }

  await expect(page).toHaveURL(/\/install$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Install Ledgerful locally",
  );
  expect(redirects, "unexpected redirect to /install").toEqual([]);
  await expect(page.getByText(SOURCE_TOOLCHAIN_SETUP, { exact: true })).toBeVisible();

  const heroCommand = page.locator(".install-hero .install-command--expanded");
  const commandText = heroCommand.locator("pre code");
  await expect(commandText.first()).toHaveText(BREW_COMMAND);
  const copyButton = heroCommand.locator("button.install-command-copy").first();
  const status = heroCommand.locator('[role="status"]').first();
  await expect(copyButton).toBeEnabled();

  if (modality === "keyboard") {
    await clearFocus(page);
    await tabUntil(
      page,
      "hero copy install command button",
      (info) =>
        info.tag === "BUTTON" &&
        (info.ariaLabel ?? info.text).includes("Copy install command"),
      240,
    );
    await page.keyboard.press("Enter");
  } else {
    await copyButton.tap();
  }

  await expect(copyButton).toHaveAccessibleName("Install command for macOS and Linux copied");
  await expect(status).toHaveText("Install command for macOS and Linux copied to clipboard.");
  expect(
    await page.locator("html").getAttribute("data-clipboard-write"),
  ).toBe(BREW_COMMAND);

  await setClipboardDenied(page, true);
  if (modality === "keyboard") {
    await page.keyboard.press("Enter");
  } else {
    await copyButton.tap();
  }

  await expect(status).toBeVisible();
  await expect(status).toHaveText("Copy failed. Select the command and copy it.");
  await expect(copyButton).toHaveAccessibleName("Copy install command for macOS and Linux");
  await expect(commandText.first()).toHaveText(BREW_COMMAND);
  expectOnlyTestServer(guard);
}

async function homeToCodingAgents(
  page: Page,
  context: BrowserContext,
  baseURL: string | undefined,
  modality: Modality,
) {
  const guard = await guardServerOnly(context, baseURL);
  const redirects = trackDocumentRedirects(page);
  const response = await page.goto("/", { waitUntil: "load" });
  expect(response?.status(), "home page status").toBe(200);

  const agentLink = page.getByRole("link", {
    name: "See the coding agent example",
    exact: true,
  });
  if (modality === "keyboard") {
    await tabUntil(
      page,
      "home link See the coding agent example",
      (info) =>
        info.tag === "A" &&
        info.href === "/docs/coding-agents" &&
        info.text.includes("See the coding agent example"),
    );
    await page.keyboard.press("Enter");
  } else {
    await agentLink.tap();
  }

  await expect(page).toHaveURL(/\/docs\/coding-agents$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Give your coding agent the project's rules before it edits.",
  );
  expect(redirects, "unexpected redirect to /docs/coding-agents").toEqual([]);

  const sectionNav = page.getByRole("navigation", {
    name: "Coding agent sections",
  });
  const connectLink = sectionNav.getByRole("link", {
    name: "Connect your agent",
    exact: true,
  });
  if (modality === "keyboard") {
    await clearFocus(page);
    await tabUntil(
      page,
      "Connect your agent jump link",
      (info) =>
        info.tag === "A" &&
        info.href === "#connect" &&
        info.text === "Connect your agent",
      120,
    );
    await page.keyboard.press("Enter");
  } else {
    await connectLink.tap();
  }

  await expect(page).toHaveURL(/\/docs\/coding-agents#connect$/);
  const connect = page.locator("#connect");
  const connectHeading = connect.getByRole("heading", {
    level: 2,
    name: "Connect your agent",
    exact: true,
  });
  await expect(connectHeading).toBeVisible();
  await expect
    .poll(async () =>
      connectHeading.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return rect.top >= -1 && rect.top < window.innerHeight;
      }),
    )
    .toBe(true);

  const claudeCommand = connect.locator(".terminal-window", {
    hasText: codingAgentsConnect.claude.addCommand,
  });
  const codexCommand = connect.locator(".terminal-window", {
    hasText: codingAgentsConnect.codex.addCommand,
  });
  await expect(claudeCommand).toBeVisible();
  await expect(claudeCommand).toContainText(codingAgentsConnect.claude.addCommand);
  await expect(codexCommand).toBeVisible();
  await expect(codexCommand).toContainText(codingAgentsConnect.codex.addCommand);
  expectOnlyTestServer(guard);
}

async function fullScrollWithKeyboard(page: Page) {
  let stalled = 0;
  for (let index = 0; index < 120; index += 1) {
    const state = await page.evaluate(() => ({
      y: window.scrollY,
      height: document.documentElement.scrollHeight,
      viewport: window.innerHeight,
    }));
    if (state.y + state.viewport >= state.height - 2) break;
    await page.keyboard.press("PageDown");
    await page.waitForTimeout(120);
    const after = await page.evaluate(() => window.scrollY);
    if (after <= state.y + 1) {
      stalled += 1;
      if (stalled >= 2) {
        await page.evaluate((distance) => window.scrollBy(0, distance), Math.round(state.viewport * 0.75));
        await page.waitForTimeout(140);
      }
    } else {
      stalled = 0;
    }
  }
  await page.keyboard.press("End");
  await page.waitForTimeout(300);
}

async function fullScrollWithTouch(page: Page) {
  const client = await page.context().newCDPSession(page);
  try {
    let stalled = 0;
    for (let index = 0; index < 160; index += 1) {
      const state = await page.evaluate(() => ({
        y: window.scrollY,
        height: document.documentElement.scrollHeight,
        viewport: window.innerHeight,
      }));
      if (state.y + state.viewport >= state.height - 2) break;
      const before = state.y;
      try {
        await client.send("Input.synthesizeScrollGesture", {
          x: 187,
          y: 650,
          yDistance: -600,
          gestureSourceType: "touch",
          speed: 1200,
          preventFling: true,
        });
      } catch {
        // The fallback scroll below still covers the page if touch gestures are unavailable.
      }
      await page.waitForTimeout(120);
      const after = await page.evaluate(() => window.scrollY);
      if (after <= before + 1) {
        stalled += 1;
        if (stalled >= 2) {
          await page.evaluate(() => window.scrollBy(0, 480));
          await page.waitForTimeout(160);
        }
      } else {
        stalled = 0;
      }
    }
    await page.evaluate(() =>
      window.scrollTo(0, document.documentElement.scrollHeight),
    );
    await page.waitForTimeout(200);
  } finally {
    await client.detach().catch(() => {});
  }
}

async function homeDashboardImageDownloads(
  page: Page,
  context: BrowserContext,
  baseURL: string | undefined,
  modality: Modality,
) {
  const guard = await guardServerOnly(context, baseURL);
  const redirects = trackDocumentRedirects(page);
  const imageRequests: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "image") imageRequests.push(request.url());
  });

  const response = await page.goto("/", { waitUntil: "load" });
  expect(response?.status(), "first visit to home page").toBe(200);
  // A new browser context has no cookies, cache or service worker, so this is a cold visit.

  if (modality === "keyboard") {
    await fullScrollWithKeyboard(page);
  } else {
    await fullScrollWithTouch(page);
  }

  await expect
    .poll(
      async () =>
        page.locator(".evidence-frame img").evaluateAll((images) =>
          images.map((image) => {
            const element = image as HTMLImageElement;
            return element.complete && element.naturalWidth > 0;
          }),
        ),
      { timeout: 15_000 },
    )
    .toEqual([true, true]);

  for (const asset of [
    "dashboard-change-evidence",
    "dashboard-dependency-changes",
  ]) {
    const requests = imageRequests.filter((url) => {
      const pathname = new URL(url).pathname;
      return pathname.startsWith(`/product/${asset}.`);
    });
    const formats = [
      ...new Set(
        requests.map((url) => new URL(url).pathname.split(".").pop() ?? ""),
      ),
    ];
    expect(
      requests.length,
      `/: ${asset} was requested ${requests.length} times during one cold visit: ${requests.join(", ")}`,
    ).toBeLessThanOrEqual(1);
    expect(
      formats.length,
      `/: both ${asset}.avif and .webp were downloaded during one cold visit.`,
    ).toBeLessThanOrEqual(1);
    expect(formats[0], `/: ${asset} was not downloaded during the full scroll`).toMatch(
      /^(avif|webp)$/,
    );
  }

  const rawPngRequests = imageRequests.filter((url) =>
    /\/evidence\/dashboard-[^/]+\.png$/i.test(new URL(url).pathname),
  );
  expect(
    rawPngRequests,
    "/: dashboard-changes.png or a raw dashboard PNG downloaded before the reader opened the raw screenshot.",
  ).toEqual([]);
  const productPngRequests = imageRequests.filter((url) =>
    /\/product\/[^/]+\.png$/i.test(new URL(url).pathname),
  );
  expect(productPngRequests, "/: raw PNG product image downloaded.").toEqual([]);
  expect(redirects, "unexpected redirect during the home page scroll").toEqual([]);
  expectOnlyTestServer(guard);
}

test.describe("reader journeys at 1440px by keyboard", () => {
  test.use({ viewport: DESKTOP });

  test("home to the worked example in one step, open one path and see the recorded result", async ({
    page,
    context,
    baseURL,
  }) => {
    await homeToWorkedExample(page, context, baseURL, "keyboard");
  });

  test("worked example to /install in one step from #try, copy and refused copy feedback", async ({
    page,
    context,
    baseURL,
  }) => {
    await workedExampleToInstall(page, context, baseURL, "keyboard");
  });

  test("home to /docs/coding-agents in one step, then reach #connect and its commands", async ({
    page,
    context,
    baseURL,
  }) => {
    await homeToCodingAgents(page, context, baseURL, "keyboard");
  });

  test("first home visit and full scroll downloads each dashboard picture in one format and no raw PNG", async ({
    page,
    context,
    baseURL,
  }) => {
    await homeDashboardImageDownloads(page, context, baseURL, "keyboard");
  });
});

test.describe("reader journeys at 375px by touch", () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

  test("home to the worked example in one step, open one path and see the recorded result", async ({
    page,
    context,
    baseURL,
  }) => {
    await homeToWorkedExample(page, context, baseURL, "touch");
  });

  test("worked example to /install in one step from #try, copy and refused copy feedback", async ({
    page,
    context,
    baseURL,
  }) => {
    await workedExampleToInstall(page, context, baseURL, "touch");
  });

  test("home to /docs/coding-agents in one step, then reach #connect and its commands", async ({
    page,
    context,
    baseURL,
  }) => {
    await homeToCodingAgents(page, context, baseURL, "touch");
  });

  test("first home visit and full scroll downloads each dashboard picture in one format and no raw PNG", async ({
    page,
    context,
    baseURL,
  }) => {
    await homeDashboardImageDownloads(page, context, baseURL, "touch");
  });
});
