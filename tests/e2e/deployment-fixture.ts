import { test as base } from "@playwright/test";
import {
  deploymentAccess,
  protectedBrowserCookie,
} from "../../scripts/lib/deployment-protection.mjs";

let browserCookie: ReturnType<typeof protectedBrowserCookie> | undefined;

export const test = base.extend({
  context: async ({ context, baseURL }, provide) => {
    if (process.env.PLAYWRIGHT_BASE_URL && baseURL) {
      const access = deploymentAccess(baseURL);
      if (access.secret) {
        browserCookie ??= protectedBrowserCookie(access);
        const cookie = await browserCookie;
        await context.addCookies([{ ...cookie, sameSite: "Lax" }]);
      }
    }
    await provide(context);
  },
});
