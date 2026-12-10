import assert from "node:assert/strict";
import test from "node:test";
import { bypassHeaderFor, deploymentBypassOrigin, routeWithDeploymentBypass } from "../tests/e2e/bypass.mjs";

const origin = "https://ledgerful-gvlyog75l-ryan-bourgoin-s-projects.vercel.app";

test("protected browser setup requires the verified immutable origin and authorized trigger", () => {
  const preview = {
    PLAYWRIGHT_BASE_URL: origin,
    DEPLOYMENT_IMMUTABLE_ORIGIN: origin,
    DEPLOYMENT_TARGET: "immutable",
    DEPLOYMENT_ENVIRONMENT: "Preview",
    VERCEL_AUTOMATION_BYPASS_SECRET: "synthetic-credential",
  };
  assert.equal(deploymentBypassOrigin({}), undefined);
  assert.equal(deploymentBypassOrigin(preview), origin);
  assert.throws(() => deploymentBypassOrigin({ ...preview, PLAYWRIGHT_BASE_URL: "https://www.ledgerful.dev" }));
  assert.throws(() => deploymentBypassOrigin({ ...preview, DEPLOYMENT_TARGET: "public-alias" }));
  assert.throws(() => deploymentBypassOrigin({ ...preview, DEPLOYMENT_ENVIRONMENT: "Production" }));
  assert.equal(deploymentBypassOrigin({
    ...preview, DEPLOYMENT_ENVIRONMENT: "Production", DEPLOYMENT_TRUSTED_MAIN: "true",
  }), origin);
});

test("the Preview bypass is attached only to the deployment origin", () => {
  assert.deepEqual(bypassHeaderFor(`${origin}/`, origin, "secret"), {
    "x-vercel-protection-bypass": "secret",
    "x-vercel-skip-toolbar": "1",
  });
  assert.deepEqual(bypassHeaderFor(`${origin}/_next/static/app.js`, origin, "secret"),
    bypassHeaderFor(`${origin}/`, origin, "secret"));

  for (const other of [
    "https://www.ledgerful.dev/",
    "https://example.invalid/redirect",
    `${origin}.attacker.example/`,
    "http://127.0.0.1:4180/",
  ]) {
    assert.equal(bypassHeaderFor(other, origin, "secret"), undefined, other);
  }
});

test("the protected browser route scopes credentials to a fetch with redirects disabled", async () => {
  const calls = [];
  const response = { dispose: async () => { calls.push("disposed"); } };
  const route = {
    request: () => ({
      url: () => `${origin}/docs`,
      headers: () => ({ accept: "text/html" }),
      redirectedFrom: () => null,
    }),
    fetch: async (options) => {
      calls.push("fetch");
      assert.deepEqual(options, {
        headers: { accept: "text/html", ...bypassHeaderFor(origin, origin, "synthetic-credential") },
        maxRedirects: 0,
      });
      return response;
    },
    fulfill: async (options) => {
      assert.deepEqual(options, { response });
      calls.push("fulfill");
    },
    continue: () => assert.fail("Protected browser request received an override"),
  };
  await routeWithDeploymentBypass(route, origin, "synthetic-credential");
  assert.deepEqual(calls, ["fetch", "fulfill", "disposed"]);
});

test("third-party destinations and browser redirect requests receive no credential", async () => {
  for (const [url, redirectedFrom] of [["https://example.invalid/", null], [origin, {}]]) {
    let continued = false;
    const route = {
      request: () => ({ url: () => url, redirectedFrom: () => redirectedFrom }),
      fetch: () => assert.fail("An unrelated or redirected request must never receive the bypass"),
      continue: async (...args) => {
        assert.deepEqual(args, []);
        continued = true;
      },
    };
    await routeWithDeploymentBypass(route, origin, "synthetic-credential");
    assert.equal(continued, true);
  }
});

test("a protected fetch failure aborts without forwarding request diagnostics", async () => {
  const aborts = [];
  const route = {
    request: () => ({ url: () => origin, headers: () => ({}), redirectedFrom: () => null }),
    fetch: async () => { throw new Error("protected request diagnostic"); },
    abort: async (reason) => { aborts.push(reason); },
  };
  await routeWithDeploymentBypass(route, origin, "synthetic-credential");
  assert.deepEqual(aborts, ["blockedbyclient"]);
});

test("no secret, no origin, or an invalid URL means no bypass header", () => {
  assert.equal(bypassHeaderFor(`${origin}/`, origin, ""), undefined);
  assert.equal(bypassHeaderFor(`${origin}/`, origin, undefined), undefined);
  assert.equal(bypassHeaderFor(`${origin}/`, undefined, "secret"), undefined);
  assert.equal(bypassHeaderFor("not a url", origin, "secret"), undefined);
});
