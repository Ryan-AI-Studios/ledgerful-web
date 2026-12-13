import assert from "node:assert/strict";
import { test } from "node:test";
import { dashboardAuthCopyFailures } from "../scripts/lib/dashboard-auth-copy.mjs";

const currentExplanation = `<p>The browser clears the one-use fragment before exchange.
  The browser keeps the bearer in browser memory and sends it in the <code>Authorization</code> header.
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

test("requires actual fragment removal and bearer header prose", () => {
  const incomplete = `<p>Sign-in uses a one-use fragment.</p>
    <pre>Remove-Item -Path $oldFile</pre>
    <p>The review tracks FedRAMP authorization and clearly separated roles.</p>
    <p title="The browser clears the one-use fragment.">The browser holds the bearer token in memory.</p>
    <p>The daemon writes a token file by default.</p>`;
  assert.deepEqual(dashboardAuthCopyFailures(incomplete, fullExplanation), [
    "omits the Authorization header",
    "omits removal of the URL fragment",
  ]);
});

test("requires fragment and bearer claims to stay together across inline markup", () => {
  const wrappedExplanation = `<p>Foreground sign-in uses a one-use fragment that the
    browser <em>clears</em> before exchange. The browser holds the bearer in memory
    and sends it in the <code>Authorization</code> header.</p>
    <p>The daemon writes a token file by default.</p>`;
  assert.deepEqual(dashboardAuthCopyFailures(wrappedExplanation, fullExplanation), []);

  const split = wrappedExplanation.replace("browser <em>clears</em> before exchange", "browser.</p><p>Clears old reports");
  assert.deepEqual(dashboardAuthCopyFailures(split, fullExplanation), ["omits removal of the URL fragment"]);
});

test("requires the daemon file disclosure on pages explaining sign-in", () => {
  const omitted = currentExplanation.replace("The daemon writes a session token file by default.", "");
  assert.deepEqual(dashboardAuthCopyFailures(omitted, fullExplanation), [
    "omits the daemon's default token file",
  ]);
  assert.deepEqual(dashboardAuthCopyFailures("<p>Read the dashboard guide for sign-in.</p>"), []);
});

test("rejects storage overclaims while allowing browser-only storage statements", () => {
  for (const claim of [
    "The token is not persisted to disk.",
    "The session token is never written to a local file.",
  ]) {
    assert.deepEqual(dashboardAuthCopyFailures(`<p>${claim}</p>`), [
      "makes an unqualified claim that the session token is never written to disk",
    ]);
  }
  assert.deepEqual(dashboardAuthCopyFailures("<p>The browser never writes the bearer token to disk.</p>"), []);
});

test("rejects the old architecture diagram bind claim", () => {
  assert.deepEqual(dashboardAuthCopyFailures(
    "<div><span>Embedded UI</span><span>loopback only · no external bind</span></div>",
  ), ["describes the loopback bind address as an unconditional restriction"]);
  assert.deepEqual(dashboardAuthCopyFailures("<div>Default bind · 127.0.0.1:52001</div>"), []);
  assert.deepEqual(dashboardAuthCopyFailures(
    "<dd>The dashboard daemon uses loopback and an ephemeral bearer token.</dd>",
  ), ["describes the loopback bind address as an unconditional restriction"]);
  assert.deepEqual(dashboardAuthCopyFailures("<dd>The dashboard daemon binds to loopback by default.</dd>"), []);
  assert.deepEqual(dashboardAuthCopyFailures("<p>The server grants CORS access only to loopback hosts.</p>"), []);
  assert.deepEqual(dashboardAuthCopyFailures("<p>The dashboard binds only to loopback.</p>"),
    ["describes the loopback bind address as an unconditional restriction"]);
  assert.deepEqual(dashboardAuthCopyFailures("<p>The daemon listens only on loopback.</p>"),
    ["describes the loopback bind address as an unconditional restriction"]);
});

test("checks accessible names, tooltips, and links for legacy handoff copy", () => {
  for (const html of [
    '<img alt="Open the tokenized URL">',
    '<button aria-label="Open the tokenized URL">Start</button>',
    '<span title="Open the tokenized URL">Start</span>',
    '<a href="http://127.0.0.1:52001/?next=%2F&amp;token=example">Dashboard</a>',
  ]) {
    assert.deepEqual(dashboardAuthCopyFailures(html), [
      "describes a dashboard URL containing the session token",
    ]);
  }
});
