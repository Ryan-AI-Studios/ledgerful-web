import assert from "node:assert/strict";
import test from "node:test";
import { bypassHeaderFor } from "../tests/e2e/bypass.mjs";

const origin = "https://ledgerful-gvlyog75l-ryan-bourgoin-s-projects.vercel.app";

test("the Preview bypass is attached only to the deployment origin", () => {
  assert.deepEqual(bypassHeaderFor(`${origin}/`, origin, "secret"), {
    "x-vercel-protection-bypass": "secret",
    "x-vercel-set-bypass-cookie": "true",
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

test("no secret, no origin, or an invalid URL means no bypass header", () => {
  assert.equal(bypassHeaderFor(`${origin}/`, origin, ""), undefined);
  assert.equal(bypassHeaderFor(`${origin}/`, origin, undefined), undefined);
  assert.equal(bypassHeaderFor(`${origin}/`, undefined, "secret"), undefined);
  assert.equal(bypassHeaderFor("not a url", origin, "secret"), undefined);
});
