import { expect, test, type Page } from "@playwright/test";
import { expectReadableCopyFailure } from "./copy-status";

const availableChannelIds = [
  "homebrew",
  "cargo-binstall",
  "scoop",
  "winget",
  "cargo-source",
  "install-sh",
  "install-ps1",
];

async function recordClipboardWrites(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        async writeText(command: string) {
          document.documentElement.dataset.clipboardWrite = command;
        },
      },
    });
  });
}

test("every available install channel copies its exact displayed command", async ({ page }) => {
  await recordClipboardWrites(page);
  await page.goto("/install");

  for (const id of availableChannelIds) {
    const card = page.locator(`.install-channel-card[data-channel="${id}"]`);
    const command = await card.locator("pre code").textContent();
    expect(command).toBeTruthy();
    const name = await card.locator("h3").innerText();
    const button = card.getByRole("button", { name: `Copy command for ${name}`, exact: true });
    await expect(button).toBeEnabled();
    await button.click();
    await expect(card.getByRole("button", { name: `Copied for ${name}`, exact: true })).toBeVisible();
    await expect(card.getByRole("status")).toHaveText(`${name} command copied to clipboard.`);
    expect(await page.locator("html").getAttribute("data-clipboard-write")).toBe(command);
  }
});

test("Scoop copies its displayed commands in order with one newline", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/install");
  const card = page.locator('.install-channel-card[data-channel="scoop"]');
  const expected =
    "scoop bucket add ledgerful https://github.com/Ryan-AI-Studios/scoop-bucket\nscoop install ledgerful";
  await card.getByRole("button", { name: "Copy command for Scoop" }).click();
  await expect(card.getByRole("button", { name: "Copied for Scoop" })).toBeVisible();
  // The Windows clipboard uses CRLF for plain text. The API input is tested above.
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboard.replaceAll("\r\n", "\n")).toBe(expected);
  expect(await card.locator("pre code").textContent()).toBe(expected);
});

test("adjacent channel copy controls follow tab order and activate from the keyboard", async ({ page }) => {
  await recordClipboardWrites(page);
  await page.goto("/install");
  const homebrewCard = page.locator('.install-channel-card[data-channel="homebrew"]');
  const binstallCard = page.locator('.install-channel-card[data-channel="cargo-binstall"]');
  const homebrewButton = homebrewCard.getByRole("button", { name: "Copy command for Homebrew" });
  const binstallButton = binstallCard.getByRole("button", { name: "Copy command for cargo binstall" });

  await expect(homebrewButton).toBeEnabled();
  await expect(binstallButton).toBeEnabled();
  await homebrewButton.focus();
  await expect(homebrewButton).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(binstallButton).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(homebrewButton).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(homebrewCard.getByRole("button", { name: "Copied for Homebrew" })).toBeVisible();
  expect(await page.locator("html").getAttribute("data-clipboard-write")).toBe(
    "brew install Ryan-AI-Studios/tap/ledgerful",
  );
});

test("clipboard denial is shown, announced, and cleared by the next successful copy", async ({
  page,
}) => {
  await page.addInitScript(() => {
    let denied = true;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        async writeText(command: string) {
          if (denied) throw new Error("denied");
          document.documentElement.dataset.clipboardWrite = command;
        },
      },
    });
    (
      window as unknown as { __setClipboardDenied: (value: boolean) => void }
    ).__setClipboardDenied = (value: boolean) => {
      denied = value;
    };
  });
  await page.goto("/install");
  const card = page.locator('.install-channel-card[data-channel="homebrew"]');
  const button = card.getByRole("button", { name: "Copy command for Homebrew" });
  const status = card.getByRole("status");
  const expected = "brew install Ryan-AI-Studios/tap/ledgerful";
  await expect(status).toHaveClass("visually-hidden");
  await button.click();
  await expectReadableCopyFailure(status);
  await expect(status).toHaveText("Copy failed. Select the command and copy it.");
  await expect(button).toBeEnabled();
  await expect(card.locator("pre code")).toHaveText(expected);

  await page.evaluate(() => {
    (
      window as unknown as { __setClipboardDenied: (value: boolean) => void }
    ).__setClipboardDenied(false);
  });
  await button.click();
  await expect(card.getByRole("button", { name: "Copied for Homebrew" })).toBeVisible();
  await expect(status).toHaveText("Homebrew command copied to clipboard.");
  await expect(status).not.toContainText("Copy failed");
  await expect(status).toHaveClass("visually-hidden");
  expect(await page.locator("html").getAttribute("data-clipboard-write")).toBe(expected);
});

test.describe("install page without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("commands remain selectable and copy actions stay inert", async ({ page }) => {
    await page.goto("/install");

    const card = page.locator('.install-channel-card[data-channel="scoop"]');
    const command = card.locator("pre code");
    await expect(command).toHaveText(
      "scoop bucket add ledgerful https://github.com/Ryan-AI-Studios/scoop-bucket\nscoop install ledgerful",
    );
    await expect(card.getByRole("button", { name: "Copy command for Scoop", exact: true })).toBeDisabled();
    const selectedText = await command.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      return selection?.toString();
    });
    expect(selectedText).toBe(await command.textContent());
  });
});

test("channel copy controls fit the install page at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto("/install");
  const buttons = page.locator(".install-channel-card .install-channel-copy");
  await expect(buttons).toHaveCount(availableChannelIds.length);
  await expect(page.locator('.install-channel-card[data-status="coming"] .install-channel-copy')).toHaveCount(0);

  const targets = await buttons.evaluateAll((controls) => controls.map((button) => {
    const target = button.getBoundingClientRect();
    const card = button.closest("article")?.getBoundingClientRect();
    return Boolean(card && target.height >= 44 && target.left >= card.left && target.right <= card.right);
  }));
  expect(targets.every(Boolean)).toBe(true);
  const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  expect(horizontalOverflow).toBe(false);
});
