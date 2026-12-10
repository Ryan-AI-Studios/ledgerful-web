/* eslint-disable react-hooks/rules-of-hooks -- Playwright fixtures receive `use`, not a React hook. */
import { test as base, expect } from "@playwright/test";
import { deploymentBypassOrigin, routeWithDeploymentBypass } from "./bypass.mjs";

const baseOrigin = deploymentBypassOrigin();
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;

/**
 * Playwright test with the Preview bypass scoped to the deployment origin.
 *
 * The route fixture sends the header using a single API request and fulfills
 * the browser response. The browser makes any redirect without the override.
 */
export const test = base.extend({
  context: async ({ context }, use) => {
    if (bypass && baseOrigin) {
      await context.route("**/*", (route) => routeWithDeploymentBypass(route, baseOrigin, bypass));
    }
    await use(context);
  },
});

export { expect };
