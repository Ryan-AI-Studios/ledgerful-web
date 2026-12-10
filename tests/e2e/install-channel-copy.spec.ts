import { expect, test } from "@playwright/test";

const availableChannelIds = [
  "homebrew",
  "cargo-binstall",
  "scoop",
  "winget",
  "cargo-source",
  "install-sh",
  "install-ps1",
];

test("every available install channel copies its exact displayed command", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/install");

  for (const id of availableChannelIds) {
    const card = page.locator(`.install-channel-card[data-channel="${id}"]`);
    const command = await card.locator("pre code").textContent();
    expect(command).toBeTruthy();
    const name = await card.locator("h3").innerText();
    const button = card.getByRole("button", { name: `Copy ${name} command` });
    await expect(button).toBeEnabled();
    await button.click();
    await expect(card.getByRole("button", { name: `${name} command copied` })).toBeVisible();
    await expect(card.getByRole("status")).toHaveText(`${name} command copied to clipboard.`);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(command);
  }
});

test("Scoop copies its displayed commands in order with one newline", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/install");
  const card = page.locator('.install-channel-card[data-channel="scoop"]');
  const expected =
    "scoop bucket add ledgerful https://github.com/Ryan-AI-Studios/scoop-bucket\nscoop install ledgerful";
  await card.getByRole("button", { name: "Copy Scoop command" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(expected);
  expect(await card.locator("pre code").textContent()).toBe(expected);
});

test("adjacent channel copy controls follow tab order and activate from the keyboard", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/install");
  const homebrewCard = page.locator('.install-channel-card[data-channel="homebrew"]');
  const binstallCard = page.locator('.install-channel-card[data-channel="cargo-binstall"]');
  const homebrewButton = homebrewCard.getByRole("button", { name: "Copy Homebrew command" });
  const binstallButton = binstallCard.getByRole("button", { name: "Copy cargo binstall command" });

  await expect(homebrewButton).toBeEnabled();
  await expect(binstallButton).toBeEnabled();
  await homebrewButton.focus();
  await expect(homebrewButton).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(binstallButton).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(homebrewButton).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(homebrewCard.getByRole("button", { name: "Homebrew command copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "brew install Ryan-AI-Studios/tap/ledgerful",
  );
});

test("clipboard denial is announced and leaves the command visible", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async () => { throw new Error("denied"); } },
    });
  });
  await page.goto("/install");
  const card = page.locator('.install-channel-card[data-channel="homebrew"]');
  await card.getByRole("button", { name: "Copy Homebrew command" }).click();
  await expect(card.getByRole("status")).toHaveText(
    "Could not copy the Homebrew command. Select and copy the command above.",
  );
  await expect(card.locator("pre code")).toHaveText("brew install Ryan-AI-Studios/tap/ledgerful");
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
    await expect(card.getByRole("button", { name: "Copy Scoop command" })).toBeDisabled();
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
