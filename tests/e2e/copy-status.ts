import { expect, type Locator } from "@playwright/test";

/**
 * Playwright counts a clipped 1 by 1 pixel element as visible, so toBeVisible()
 * alone also passes for a message that only screen readers can reach.
 */
export async function expectReadableCopyFailure(status: Locator) {
  await expect(status).toHaveClass("copy-status");
  await expect(status).toBeVisible();
  const box = await status.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThan(100);
  expect(box!.height).toBeGreaterThan(20);
  expect(await status.evaluate((element) => getComputedStyle(element).clip)).toBe("auto");
}
