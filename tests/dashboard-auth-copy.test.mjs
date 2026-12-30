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

test("the dashboard server is held to the same rules as the daemon", () => {
  const server = currentExplanation.replace("The daemon writes", "The dashboard server writes");
  assert.deepEqual(dashboardAuthCopyFailures(server, { explainHandoff: true }), []);
  for (const claim of ["The dashboard server never persists the token to disk.", "The dashboard server binds to 127.0.0.1:52001."]) {
    assert.notDeepEqual(dashboardAuthCopyFailures(`<p>${claim}</p>`), [], claim);
  }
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

test("rejects absolute bind assertions and keeps independent clauses separate", () => {
  for (const claim of [
    "The dashboard listens on 127.0.0.1.",
    "The daemon serves on 127.0.0.1.",
    "The dashboard is bound to 127.0.0.1.",
    "The dashboard is served by the CLI on 127.0.0.1:52001 with an ephemeral local token. Nothing is hosted externally.",
    "The dashboard is a local web UI served by the Ledgerful daemon, bound to 127.0.0.1:52001 with an ephemeral session token. It is not accessible from the internet or other machines on your network.",
    "Local dashboard is loopback-only",
    "None — bind address is 127.0.0.1 only",
    "The dashboard bind address is 127.0.0.1:52001; CORS is restricted to loopback origins",
    "The dashboard has no network access.",
    "By default the daemon binds only to 127.0.0.1.",
    "By default the dashboard bind address is 127.0.0.1:52001 only.",
    "By default the dashboard binds to 127.0.0.1;loopback-only, no external bind.",
    '<p>The daemon listens on <span>127.0.0.1</span>.</p>',
    '<p>The daemon listens on <code title="Example address">127.0.0.1</code>.</p>',
    "Default bind: 127.0.0.1; loopback-only, no external bind.",
    '<svg><text>Default bind</text><text>loopback-only</text></svg>',
    '<p title="Default bind">The daemon listens on 127.0.0.1.</p>',
  ]) {
    assert.deepEqual(dashboardAuthCopyFailures(claim), ["describes the loopback bind address as an unconditional restriction"], claim);
  }
  assert.deepEqual(dashboardAuthCopyFailures('<p><span>The browser never writes the token to disk.</span><span>The daemon never writes the token to disk.</span></p>'),
    ["makes an unqualified claim that the session token is never written to disk"]);
  assert.deepEqual(dashboardAuthCopyFailures('<p>The daemon listens on 127.0.0.1 by default.</p>'), []);
  assert.deepEqual(dashboardAuthCopyFailures('<p>The daemon listens on <code title="Example address">127.0.0.1</code> by default.</p>'), []);
  assert.deepEqual(dashboardAuthCopyFailures('<p>The server grants CORS access only to loopback hosts.</p>'), []);
  assert.deepEqual(dashboardAuthCopyFailures('<p>CI has no network access. Nothing is hosted externally.</p>'), []);
});

test("required handoff prose cannot come from hidden or SVG descriptions", () => {
  for (const wrapper of [
    (text) => `<div hidden>${text}</div>`,
    (text) => `<div aria-hidden="true">${text}</div>`,
    (text) => `<svg><desc>${text}</desc></svg>`,
  ]) {
    assert.ok(dashboardAuthCopyFailures(wrapper(currentExplanation), fullExplanation).some((failure) => failure.startsWith("omits ")));
  }
});

test("catches legacy URL and adjacent dashboard reachability claims", () => {
  for (const claim of [
    "The daemon binds to http://127.0.0.1:52001.",
    "The dashboard listens at https://127.0.0.1:52001.",
    "The dashboard bind address is http://127.0.0.1:52001 only.",
    "The dashboard is not reachable from your network or the internet.",
    "The dashboard is not accessible from any other machine.",
    "The dashboard binds to 127.0.0.1 by default. It is not accessible from the internet or other machines on your network.",
    "The daemon binds to http://127.0.0.1:52001 and writes a token file by default.",
    "The daemon binds by default to 127.0.0.1:52001 and the dashboard binds to 127.0.0.1:52001.",
    "The daemon binds to 127.0.0.1:52001 and the dashboard binds by default to 127.0.0.1:52001.",
  ]) assert.deepEqual(dashboardAuthCopyFailures(`<p>${claim}</p>`), ["describes the loopback bind address as an unconditional restriction"], claim);
  for (const claim of [
    "The daemon binds to http://127.0.0.1:52001 by default.",
    "Open http://127.0.0.1:52001 to sign in.",
    "The dashboard binds to 127.0.0.1 by default. The report is not accessible from the internet.",
    "The dashboard shows a report. It is not accessible from the internet.",
    "By default, the dashboard listens at 127.0.0.1:52001 and uses a session token.",
    "The daemon binds by default to http://127.0.0.1:52001.",
    "The dashboard binds to 127.0.0.1:52001 by default and uses a session token.",
    '<a href="http://127.0.0.1:52001">Open the dashboard</a>',
    "The server grants CORS access only to loopback hosts.",
  ]) assert.deepEqual(dashboardAuthCopyFailures(`<p>${claim}</p>`), [], claim);
});

test("separates compound storage claims and checks metadata and inline tokens", () => {
  assert.deepEqual(dashboardAuthCopyFailures('<p>The browser never writes the bearer token to disk and the daemon never persists it to disk.</p>'),
    ["makes an unqualified claim that the session token is never written to disk"]);
  assert.deepEqual(dashboardAuthCopyFailures('<meta name="description" content="The dashboard is loopback-only">'),
    ["describes the loopback bind address as an unconditional restriction"]);
  assert.deepEqual(dashboardAuthCopyFailures('<p>The dashboard is <code>loopback</code>-only.</p>'),
    ["describes the loopback bind address as an unconditional restriction"]);
  assert.ok(dashboardAuthCopyFailures(`<head><title>${currentExplanation}</title></head>`, fullExplanation).some((f) => f.startsWith("omits ")));
});

test("rejects the legacy storage and listener clause corpus", () => {
  for (const claim of [
    "Tokens are per-session and are never persisted to disk.",
    "Authorization: Bearer abc. The daemon validates it constant-time and never persists it to disk.",
    "The browser never writes the bearer token to disk, while the daemon never persists the token to disk.",
    "The browser never writes the bearer token to disk, but the daemon never persists the token to disk.",
    "The browser never writes the bearer token to disk, nor the daemon never persists the token to disk.",
    "The browser never writes the bearer token to disk, nor does the daemon persist it to disk.",
    "The browser never writes the bearer token to disk and it is never persisted to disk.",
    '<p><strong>The browser never writes the token to disk.</strong><strong>The daemon never writes the token to disk.</strong></p>',
  ]) assert.deepEqual(dashboardAuthCopyFailures(claim), ["makes an unqualified claim that the session token is never written to disk"], claim);
  for (const claim of [
    "The daemon binds by default to 127.0.0.1, while the dashboard listens on 127.0.0.1.",
    "By default, the daemon binds to 127.0.0.1, but the dashboard listens on 127.0.0.1.",
    "The daemon defaults to http://127.0.0.1:52001. It is not accessible from the internet or other machines on your network.",
  ]) assert.deepEqual(dashboardAuthCopyFailures(claim), ["describes the loopback bind address as an unconditional restriction"], claim);
  assert.deepEqual(dashboardAuthCopyFailures("By default, the local dashboard binds to 127.0.0.1:52001."), []);
  assert.deepEqual(dashboardAuthCopyFailures("The browser never writes the bearer token to disk."), []);
  for (const apostrophe of ["'", "’"]) {
    assert.deepEqual(dashboardAuthCopyFailures(`The browser doesn${apostrophe}t write the bearer token to disk.`), []);
    assert.deepEqual(dashboardAuthCopyFailures(`The daemon doesn${apostrophe}t write the bearer token to disk.`),
      ["makes an unqualified claim that the session token is never written to disk"]);
    assert.deepEqual(dashboardAuthCopyFailures(`The browser isn${apostrophe}t storing the bearer token on disk.`), []);
    assert.deepEqual(dashboardAuthCopyFailures(`The daemon isn${apostrophe}t storing the bearer token on disk.`),
      ["makes an unqualified claim that the session token is never written to disk"]);
  }
  assert.deepEqual(dashboardAuthCopyFailures("The bearer token is short-lived. The daemon writes it to a local file by default. The browser never persists it to disk."), []);
  assert.deepEqual(dashboardAuthCopyFailures("The dashboard defaults to 127.0.0.1:52001."), []);
});

test("independent be26 source review matrix", () => {
  const bind = "describes the loopback bind address as an unconditional restriction";
  const storage = "makes an unqualified claim that the session token is never written to disk";
  for (const claim of [
    "The daemon binds to 127.0.0.1:52001 by default, and it is not accessible from the internet.",
    "The daemon writes a token file by default, and it binds to http://127.0.0.1:52001.",
    "The dashboard serves a local UI and it has no network access.",
    "The dashboard binds to 127.0.0.1:52001 by default. It has no network access.",
    "The daemon listens only at http://127.0.0.1:52001.",
    "The daemon serves only on 127.0.0.1:52001.",
    "The dashboard is bound only to 127.0.0.1:52001.",
    "By default, the daemon binds to http://127.0.0.1:52001 only.",
    "The daemon defaults to port 52001 and binds to 127.0.0.1:52001.",
    "Although the token file is written by default, the dashboard binds to 127.0.0.1:52001.",
  ]) assert.deepEqual(dashboardAuthCopyFailures(`<p>${claim}</p>`), [bind], claim);
  for (const claim of [
    "The bearer token is short-lived. The browser keeps it in memory. The daemon never persists it to disk.",
    "Session tokens are per-session. The daemon never persists them to disk.",
    "The browser never writes the bearer token to disk, nor does the server persist it to disk.",
    "The browser never writes the bearer token to disk, nor is it persisted to disk.",
    "The browser never writes the bearer token to disk, and the CLI never persists it to disk.",
    "The daemon doesn't write the session token to disk.",
    '<em>The browser never writes the token to disk.</em><em>The server never writes the token to disk.</em>',
    'The browser never writes the token to disk.<br>The server never writes the token to disk.',
  ]) assert.deepEqual(dashboardAuthCopyFailures(`<p>${claim}</p>`), [storage], claim);
  for (const claim of [
    "The browser never writes the daemon's bearer token to disk.",
    "The browser never writes the daemon’s bearer token to disk.",
    "The browser does not persist the token from the daemon to a local file.",
    "Unlike the daemon, the browser never writes the bearer token to disk.",
    "The browser never writes the bearer token to disk, whereas the daemon writes it to a local file by default.",
    "The browser never writes the bearer token to disk, and the Ledgerful daemon writes a token file by default.",
    'The browser <strong>never writes the bearer token to disk</strong>.',
    'By default, <strong>the dashboard binds to 127.0.0.1:52001</strong>.',
    '<strong>The daemon binds to http://127.0.0.1:52001</strong> by default.',
    '<span>The dashboard binds to 127.0.0.1 by default.</span><span>The report is not accessible from the internet.</span>',
    "The daemon's default bind address is http://127.0.0.1:52001.",
    "By default, the Ledgerful daemon binds to 127.0.0.1:52001.",
    "The daemon binds to http://127.0.0.1:52001/ by default.",
    "The daemon writes a token file, and it binds to http://127.0.0.1:52001 by default.",
    "The daemon listens on localhost.example.",
    "The daemon listens on 127.0.0.1.example.",
  ]) assert.deepEqual(dashboardAuthCopyFailures(`<p>${claim}</p>`), [], claim);
});

test("checks adjacent grid labels and explicit token subjects", () => {
  const bind = "describes the loopback bind address as an unconditional restriction";
  const storage = "makes an unqualified claim that the session token is never written to disk";
  for (const html of [
    '<div><span>Embedded UI</span><span>loopback only</span></div>',
    '<div><span>Embedded UI</span><span>loopback-only</span></div>',
  ]) assert.deepEqual(dashboardAuthCopyFailures(html), [bind]);
  assert.deepEqual(dashboardAuthCopyFailures('<div><span>One-use handoff</span><span>tokenized URL</span></div>'),
    ["describes a dashboard URL containing the session token"]);
  assert.deepEqual(dashboardAuthCopyFailures('<div><span>Session token</span><span>never persisted to disk</span></div>'), [storage]);
  for (const claim of [
    "The browser never writes the bearer token to disk, and the token is never persisted to disk.",
    "The browser never writes the bearer token to disk, nor is the token persisted to disk.",
    "The browser never writes the bearer token to disk, while session tokens are never stored on disk.",
  ]) assert.deepEqual(dashboardAuthCopyFailures(`<p>${claim}</p>`), [storage], claim);
  assert.deepEqual(dashboardAuthCopyFailures('<p>By default, <strong>the dashboard binds to 127.0.0.1:52001</strong>.</p>'), []);
  assert.deepEqual(dashboardAuthCopyFailures('<p>The browser <strong>never writes the bearer token to disk</strong>.</p>'), []);
  assert.deepEqual(dashboardAuthCopyFailures('<p>The dashboard is <code>loopback</code>-only.</p>'), [bind]);
});
