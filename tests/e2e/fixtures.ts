/* eslint-disable react-hooks/rules-of-hooks -- Playwright fixtures receive `use`, not a React hook. */
import { test as base, expect } from "@playwright/test";
import { bypassHeaderFor } from "./bypass.mjs";

const baseOrigin = (() => {
  const value = process.env.PLAYWRIGHT_BASE_URL;
  if (!value) return undefined;
  try {
    return new URL(value).origin;
  } catch {
    return undefined;
  }
})();
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;

/**
 * Playwright test with the Preview bypass scoped to the deployment origin.
 *
 * The header is injected per request through `context.route` instead of the
 * global `extraHTTPHeaders`, so redirects and third-party requests never carry
 * the credential. When no bypass or base URL is configured the fixture is a
 * plain passthrough.
 */
export const test = base.extend({
  context: async ({ context }, use) => {
    if (bypass && baseOrigin) {
      await context.route("**/*", async (route) => {
        const headers = bypassHeaderFor(route.request().url(), baseOrigin, bypass);
        await route.continue(headers ? { headers: { ...route.request().headers(), ...headers } } : {});
      });
    }
    await use(context);
  },
});

export { expect };
