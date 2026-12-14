import assert from "node:assert/strict";
import test from "node:test";

import { verifyReviewedPreviewConfig } from "../scripts/lib/reviewed-preview-config.mjs";

import { previewConfigFixture } from "./fixtures/reviewed-preview-config.mjs";

function fixture() {
  return {
    config: previewConfigFixture("a".repeat(40), ["/", "/architecture"]),
    inputs: {
      expectedSha: "a".repeat(40),
      publicRoutes: ["/", "/architecture"],
      cspManifest: { "/": [], "/architecture": [], "/_not-found": [], "/_global-error": [] },
    },
  };
}

function reversedKeys(value) {
  if (Array.isArray(value)) return value.map(reversedKeys);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reversedKeys(item)]));
  }
  return value;
}

test("accepts the recorded route profile with reordered object keys and a new concrete page", () => {
  const { config, inputs } = fixture();
  const testedSha = "b".repeat(40);
  config.routes.find((rule) => rule.headers?.["cache-control"]).src =
    config.routes.find((rule) => rule.headers?.["cache-control"]).src.replace(inputs.expectedSha, testedSha);
  inputs.expectedSha = testedSha;
  config.routes.splice(5, 0, {
    src: "^/docs(?:/)?$", headers: { "content-security-policy": "script-src 'self'" }, continue: true,
  });
  inputs.publicRoutes.push("/docs");
  inputs.cspManifest["/docs"] = [];
  const policy = verifyReviewedPreviewConfig(reversedKeys(config), inputs);
  assert.equal(policy.policies.size, 3);
});

test("rejects a changed redirect, phase, RSC condition and cache rule", () => {
  for (const change of [
    (config) => { config.routes.find((rule) => rule.status === 301).headers.Location = "/roadmap"; },
    (config) => { config.routes.find((rule) => rule.handle === "rewrite").handle = "resource"; },
    (config) => {
      config.routes.find((rule) => rule.dest === "/index.rsc" && rule.has).has[0].value = "0";
    },
    (_config, inputs) => { inputs.expectedSha = "c".repeat(40); },
  ]) {
    const { config, inputs } = fixture();
    change(config, inputs);
    assert.throws(() => verifyReviewedPreviewConfig(config, inputs), /protected policy/);
  }
});

test("rejects unrelated ordinary headers on concrete CSP rules and changed fallback values", () => {
  const { config, inputs } = fixture();
  config.routes[3].headers["content-language"] = "en";
  assert.throws(() => verifyReviewedPreviewConfig(config, inputs), /response headers/);
  delete config.routes[3].headers["content-language"];
  config.routes[2].headers["Referrer-Policy"] = "same-origin";
  assert.throws(() => verifyReviewedPreviewConfig(config, inputs), /response headers/);
});

test("rejects mismatched CSP coverage between the manifest, observed HTML and routing", () => {
  const { config, inputs } = fixture();
  inputs.cspManifest["/docs"] = [];
  assert.throws(() => verifyReviewedPreviewConfig(config, inputs), /route roster/);
  delete inputs.cspManifest["/docs"];
  config.routes[4].src = "^/docs(?:/)?$";
  assert.throws(() => verifyReviewedPreviewConfig(config, inputs), /concrete CSP rule/);
});

test("rejects changed image, override, framework and schedule metadata", () => {
  for (const [change, diagnostic] of [
    [(config) => { config.images.minimumCacheTTL++; }, /image policy/],
    [(config) => { config.overrides["404.html"].contentType = "text/plain"; }, /static overrides/],
    [(config) => { config.framework.version = "16.6.0"; }, /framework metadata/],
    [(config) => { config.crons.push({ path: "/api/maintenance", schedule: "0 12 * * *" }); }, /cron metadata/],
  ]) {
    const { config, inputs } = fixture();
    change(config);
    assert.throws(() => verifyReviewedPreviewConfig(config, inputs), diagnostic);
  }
});
