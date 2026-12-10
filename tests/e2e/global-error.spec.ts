import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { assertApprovedRuntimeStyles } from "./runtime-style-assertions";

test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL), "Requires the local compiled Next artifact");

type HeaderRule = {
  regex: string;
  headers: { key: string; value: string }[];
};

test("0636 compiled global error renders a styled HTTP 500 under the fallback CSP", async ({ page }) => {
  const build = resolve(".next");
  const errorPath = "/__artifact-error__/nested";
  const stylesheetPath = "/error-500.css";
  const [html, manifest, stylesheet] = await Promise.all([
    readFile(join(build, "server", "app", "_global-error.html")),
    readFile(join(build, "routes-manifest.json"), "utf8"),
    readFile(join("public", "error-500.css")),
  ]);
  const rules: HeaderRule[] = JSON.parse(manifest).headers;
  const policies = rules
    .filter((rule) => new RegExp(rule.regex).test(errorPath))
    .flatMap((rule) => rule.headers)
    .filter((header) => header.key.toLowerCase() === "content-security-policy");
  expect(policies).toHaveLength(1);
  const csp = policies[0].value;
  expect(csp.split(";").map((directive) => directive.trim()).filter((directive) => /^style-src\b/.test(directive)))
    .toEqual(["style-src 'self'"]);

  // Use the emitted bytes and fallback header without adding a fault path to the app.
  const server = createServer(async (request, response) => {
    const pathname = request.url?.split("?", 1)[0];
    if (pathname === errorPath) {
      response.writeHead(500, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": csp }).end(html);
      return;
    }
    if (pathname === stylesheetPath) {
      response.writeHead(200, { "Content-Type": "text/css; charset=utf-8" }).end(stylesheet);
      return;
    }

    const asset = pathname?.match(/^\/_next\/(static\/(?:[a-z\d_@-]+\/)*[a-z\d_.-]+\.(css|js))$/i);
    if (asset) {
      try {
        const contents = await readFile(join(build, asset[1]));
        const type = asset[2] === "css" ? "text/css" : "text/javascript";
        response.writeHead(200, { "Content-Type": type }).end(contents);
        return;
      } catch {
        // Make missing build assets observable as HTTP failures.
      }
    }
    response.writeHead(404).end();
  });
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (typeof address !== "object" || address === null) throw new Error("Expected a loopback HTTP port");
    const origin = `http://127.0.0.1:${address.port}`;
    await page.addInitScript(() => {
      const state = window as unknown as { __fallbackStyleViolations: string[] };
      state.__fallbackStyleViolations = [];
      document.addEventListener("securitypolicyviolation", (event) => {
        if (event.effectiveDirective.startsWith("style-src")) {
          state.__fallbackStyleViolations.push(event.effectiveDirective);
        }
      });
    });
    const documentResponse = await page.goto(origin + errorPath);
    expect(documentResponse?.status()).toBe(500);
    expect(documentResponse?.headers()["content-security-policy"]).toBe(csp);
    await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
    const retry = page.getByRole("button", { name: "Try again" });
    await expect(retry).toBeVisible();
    await expect(page.getByRole("link", { name: "Return home" })).toHaveAttribute("href", "/");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(16, 25, 27)");
    const loadedStyleUrls = await page.locator('link[rel="stylesheet"]').evaluateAll((links) =>
      links.flatMap((link) => (link as HTMLLinkElement).sheet?.href ?? []),
    );
    expect(loadedStyleUrls).toContain(origin + stylesheetPath);
    for (const url of loadedStyleUrls) expect(new URL(url).origin).toBe(origin);
    await assertApprovedRuntimeStyles(page);
    expect(await page.evaluate(() =>
      (window as unknown as { __fallbackStyleViolations: string[] }).__fallbackStyleViolations,
    )).toEqual([]);
    const retryResponse = page.waitForResponse((response) =>
      response.request().isNavigationRequest() &&
      response.request().method() === "GET" &&
      new URL(response.url()).pathname === errorPath,
    );
    await retry.click();
    expect((await retryResponse).status()).toBe(500);
    await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }
});
