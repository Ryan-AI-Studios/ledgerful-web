import assert from "node:assert/strict";
import { test } from "node:test";
import { dashboardAuthCopyFailures } from "../scripts/lib/dashboard-auth-copy.mjs";

const currentExplanation = `<p>The browser clears the one-use fragment before exchange.
  It keeps the bearer in browser memory and sends the <code>Authorization</code> header.
  The daemon writes a session token file by default.</p>`;
const fullExplanation = { explainHandoff: true };

test("rejects the old dashboard URL in an accessible diagram description", () => {
  const diagram = `<svg><desc>Open <code>http://127.0.0.1:52001/?token=&lt;value&gt;</code>.</desc></svg>`;
  assert.deepEqual(dashboardAuthCopyFailures(currentExplanation + diagram, fullExplanation), [
    "describes a dashboard URL containing the session token",
  ]);
});

test("rejects the old disk claim even in the print-only instructions", () => {
  const print = `<div aria-hidden="true">The daemon never persists the token to disk.</div>`;
  assert.deepEqual(dashboardAuthCopyFailures(currentExplanation + print, fullExplanation), [
    "makes an unqualified claim that the session token is never written to disk",
  ]);
});

test("accepts browser-memory and daemon-file wording in the rendered copy", () => {
  const script = `<script>const oldCopy = "Open http://127.0.0.1:52001/?token=old";</script>`;
  assert.deepEqual(dashboardAuthCopyFailures(currentExplanation + script, fullExplanation), []);
});
