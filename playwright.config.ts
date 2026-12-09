import { defineConfig, devices } from "@playwright/test";

const port = 4180;
const deployedBaseUrl = process.env.PLAYWRIGHT_BASE_URL?.replace(/\/+$/, "");
const previewBypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [["line"], ["html", { open: "never" }]] : "line",
  use: {
    baseURL: deployedBaseUrl ?? `http://127.0.0.1:${port}`,
    // The Preview bypass is injected per request by tests/e2e/fixtures.ts and
    // scoped to the deployment origin; never set it globally here.
    // Protected-preview runs still skip traces so the header is not persisted.
    trace: previewBypass ? "off" : "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  webServer: deployedBaseUrl
    ? undefined
    : {
        command: `npm run start -- --port ${port}`,
        url: `http://127.0.0.1:${port}`,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
      },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
