import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  capabilityLabel,
  checkCapabilityCoverage,
  extractPageSections,
  resolveCommand,
} from "../scripts/lib/capability-coverage.mjs";
import {
  loadProductEntries,
  loadSiteFacts,
  verifyDecisionSources,
} from "../scripts/check-capability-coverage.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHA = {
  action: "a".repeat(40),
  engine: "e".repeat(40),
  frontend: "f".repeat(40),
};
const REVIEWED = { by: "Reviewer", date: "2026-12-21" };

function clone(value) {
  return structuredClone(value);
}

function mcpTable(tools) {
  const rows = tools
    .map(
      (name) =>
        `<tr><th scope="row"><code>${name}</code></th><td>Description for ${name}</td></tr>`,
    )
    .join("");
  return `<table aria-label="Ledgerful MCP tools"><thead><tr><th scope="col">Tool</th><th scope="col">Description</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function baseFixture() {
  const released = {
    schemaVersion: 1,
    release: {
      engineTag: "v1.0.0",
      engineCommit: SHA.engine,
      frontendCommit: SHA.frontend,
      mcpPackageVersion: "1.2.3",
      mcpEngineTag: "v1.0.0",
      actionCommit: SHA.action,
    },
    capabilities: [
      { id: "cli.ledger", interface: "cli", name: "ledgerful ledger", status: "available" },
      {
        id: "cli.ledger.status",
        interface: "cli",
        name: "ledgerful ledger status",
        status: "available",
        aliases: ["ledgerful ledger list"],
      },
      { id: "cli.scan", interface: "cli", name: "ledgerful scan", status: "available" },
      { id: "cli.search", interface: "cli", name: "ledgerful search", status: "available" },
      { id: "mcp.scan", interface: "mcp", name: "scan", status: "available" },
    ],
  };
  const decisions = {
    schemaVersion: 1,
    engineTag: "v1.0.0",
    decisions: [
      {
        id: "cli.ledger",
        decision: "reference",
        owner: "engine CLI owner",
        reviewed: { ...REVIEWED },
        source: "README.md#L1",
        shows: "ledgerful ledger",
      },
      {
        id: "cli.ledger.status",
        decision: "reference",
        owner: "engine CLI owner",
        reviewed: { ...REVIEWED },
        source: "README.md#L2-L4",
        shows: "ledgerful ledger status",
      },
      {
        id: "cli.scan",
        decision: "guide",
        owner: "website docs lead",
        reviewed: { ...REVIEWED },
        page: "/docs/cli",
        shows: "ledgerful scan",
      },
      {
        id: "cli.search",
        decision: "guide",
        owner: "website docs lead",
        reviewed: { ...REVIEWED },
        page: "/docs/cli",
        shows: "ledgerful search",
      },
      {
        id: "mcp.scan",
        decision: "reference",
        owner: "engine MCP owner",
        reviewed: { ...REVIEWED },
        page: "/docs/mcp",
        shows: "scan",
      },
    ],
  };
  const facts = {
    engineTag: "v1.0.0",
    mcpPackageVersion: "1.2.3",
    mcpEngineTag: "v1.0.0",
    actionPins: [SHA.action],
    capturedReleaseTag: "v1.0.0",
    engineCommit: SHA.engine,
    frontendCommit: SHA.frontend,
  };
  const pages = {
    "/docs/cli":
      '<!doctype html><html><head><title>ledgerful scan</title></head><body><main><h2 id="one">One</h2><p>Run <code>ledgerful scan</code> and <code>ledgerful search</code>.</p></main></body></html>',
    "/docs/mcp": `<!doctype html><html><body><main><section id="available-tools"><h2>Available tools</h2>${mcpTable(["scan"])}</section></main></body></html>`,
  };
  const productEntries = [{ id: "scan-changes", capabilityIds: ["cli.scan"] }];
  return { released, decisions, facts, pages, productEntries };
}

/** Records each decision as reviewed for the capability the release has now. */
function reviewNow({ released, decisions }) {
  for (const decision of decisions.decisions) {
    const capability = released.capabilities.find((entry) => entry.id === decision.id);
    if (capability && decision.reviewed) decision.reviewed.capability = capabilityLabel(capability);
  }
}

function run(fixture, overrides = {}) {
  const input = { ...fixture, ...overrides };
  reviewNow(input);
  return checkCapabilityCoverage(input);
}

test("base fixture passes", () => {
  assert.deepEqual(run(baseFixture()), []);
});

test("pins: changed engine tag, MCP version, MCP engine tag, decisions tag, action commit and invoice capture", () => {
  const engine = baseFixture();
  engine.released.release.engineTag = "v1.0.1";
  assert.deepEqual(run(engine), [
    "capability snapshot is for v1.0.1, but its engineCommit is the one of v1.0.0. Take the commits from the new release.",
    "capability snapshot is for v1.0.1, but the site says v1.0.0. Compare the release and refresh both files.",
  ]);

  const mcp = baseFixture();
  mcp.released.release.mcpPackageVersion = "1.2.4";
  assert.deepEqual(run(mcp), [
    "capability snapshot is for 1.2.4, but the site says 1.2.3. Compare the release and refresh both files.",
  ]);

  const mcpTag = baseFixture();
  mcpTag.released.release.mcpEngineTag = "v0.9.0";
  assert.deepEqual(run(mcpTag), [
    "capability snapshot is for v0.9.0, but the site says v1.0.0. Compare the release and refresh both files.",
  ]);

  const decisionsTag = baseFixture();
  decisionsTag.decisions.engineTag = "v0.9.9";
  assert.deepEqual(run(decisionsTag), [
    "capability snapshot is for v0.9.9, but the site says v1.0.0. Compare the release and refresh both files.",
  ]);

  const action = baseFixture();
  action.released.release.actionCommit = "b".repeat(40);
  assert.deepEqual(run(action), [
    `capability snapshot is for ${"b".repeat(40)}, but the site says ${SHA.action}. Compare the release and refresh both files.`,
  ]);

  const engineCommit = baseFixture();
  engineCommit.released.release.engineCommit = "1".repeat(40);
  assert.deepEqual(run(engineCommit), [
    `capability snapshot is for ${"1".repeat(40)}, but the site says ${SHA.engine}. Compare the release and refresh both files.`,
  ]);

  const frontendCommit = baseFixture();
  frontendCommit.released.release.frontendCommit = "2".repeat(40);
  assert.deepEqual(run(frontendCommit), [
    `capability snapshot is for ${"2".repeat(40)}, but the site says ${SHA.frontend}. Compare the release and refresh both files.`,
  ]);

  const olderCapture = baseFixture();
  olderCapture.facts.capturedReleaseTag = "v0.9.0";
  olderCapture.facts.engineCommit = "1".repeat(40);
  olderCapture.facts.frontendCommit = "2".repeat(40);
  assert.deepEqual(run(olderCapture), []);

  // New tags with the commits of the release before.
  const oldCommits = baseFixture();
  oldCommits.facts.capturedReleaseTag = "v0.9.0";
  assert.deepEqual(run(oldCommits), [
    "capability snapshot is for v1.0.0, but its engineCommit is the one of v0.9.0. Take the commits from the new release.",
  ]);
  const noFrontend = clone(olderCapture);
  delete noFrontend.released.release.frontendCommit;
  assert.deepEqual(run(noFrontend), ["capability snapshot: frontendCommit must be a full commit."]);
});

test("a promised mode must name the flags the release uses", () => {
  const fixture = baseFixture();
  fixture.released.capabilities.unshift({
    id: "cli-mode.search.regex",
    interface: "cli-mode",
    name: "ledgerful search --regex",
    status: "available",
  });
  fixture.decisions.decisions.unshift({
    id: "cli-mode.search.regex",
    decision: "guide",
    owner: "website docs lead",
    reviewed: { ...REVIEWED },
    page: "/docs/cli",
    shows: "ledgerful search --regex",
  });
  fixture.pages["/docs/cli"] = fixture.pages["/docs/cli"].replace(
    "</p></main>",
    "</p><pre><code>ledgerful search --regex x</code></pre></main>",
  );
  assert.deepEqual(run(fixture), []);
  fixture.released.capabilities[0].name = "ledgerful search --regexp";
  assert.deepEqual(run(fixture), [
    "cli-mode.search.regex: shows does not name --regexp, which the release uses.",
  ]);
});

test("menus, closed dialogs and hidden text do not keep a promise", () => {
  const promise = (html) => {
    const fixture = baseFixture();
    const decision = fixture.decisions.decisions.find((entry) => entry.id === "cli.scan");
    decision.page = "/docs/cli#last";
    decision.shows = "Scan your changes";
    fixture.pages["/docs/cli"] = fixture.pages["/docs/cli"].replace("</main></body>", `${html}</body>`);
    return run(fixture);
  };
  const missing = ['cli.scan: "Scan your changes" is not in /docs/cli#last.'];
  assert.deepEqual(promise('<h2 id="last">Last</h2><p>Scan your changes</p></main>'), []);
  for (const html of [
    '<h2 id="last">Last</h2></main><p>Scan your changes</p>',
    '<section id="last"><nav>Scan your changes</nav></section></main>',
    '<section id="last"><dialog>Scan your changes</dialog></section></main>',
    '<section id="last"><span class="sr-only">Scan your changes</span></section></main>',
    '<section id="last"><p style="display: none">Scan your changes</p></section></main>',
  ]) {
    assert.deepEqual(promise(html), missing, html);
  }
  assert.deepEqual(
    promise('<section id="last"><dialog open>Scan your changes</dialog></section></main>'),
    [],
  );
});

test("unreviewed: null, empty by, missing by and impossible dates fail", () => {
  for (const reviewed of [
    null,
    { by: "", date: "2026-12-21" },
    { by: "Reviewer", date: "2026-02-30" },
    { by: "Reviewer", date: "21-12-2026" },
    { by: "Reviewer" },
  ]) {
    const fixture = baseFixture();
    fixture.decisions.decisions.find((entry) => entry.id === "cli.scan").reviewed = reviewed;
    assert.deepEqual(run(fixture), ["cli.scan: decision is not reviewed."]);
  }
});

test("ids: missing decision, extra decision, duplicate and unsorted", () => {
  const added = baseFixture();
  added.released.capabilities.push({
    id: "cli.zz-new",
    interface: "cli",
    name: "ledgerful zz-new",
    status: "available",
  });
  added.released.capabilities.sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(run(added), ["cli.zz-new: released but has no coverage decision."]);

  const removed = baseFixture();
  removed.released.capabilities = removed.released.capabilities.filter(
    (capability) => capability.id !== "cli.ledger.status",
  );
  assert.deepEqual(run(removed), [
    "cli.ledger.status: has a decision but is not in the release.",
  ]);

  const duplicateCapability = baseFixture();
  duplicateCapability.released.capabilities.push({
    id: "cli.scan",
    interface: "cli",
    name: "ledgerful scan",
    status: "available",
  });
  duplicateCapability.released.capabilities.sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(run(duplicateCapability), [
    "released capabilities: duplicate id cli.scan.",
  ]);

  const duplicateDecision = baseFixture();
  duplicateDecision.decisions.decisions.push({
    ...clone(duplicateDecision.decisions.decisions.find((entry) => entry.id === "cli.scan")),
    reviewed: { ...REVIEWED },
  });
  duplicateDecision.decisions.decisions.sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(run(duplicateDecision), ["coverage decisions: duplicate id cli.scan."]);

  const unsortedCapability = baseFixture();
  const caps = unsortedCapability.released.capabilities;
  [caps[2], caps[3]] = [caps[3], caps[2]];
  assert.deepEqual(run(unsortedCapability), ["released capabilities: ids are not sorted."]);

  const unsortedDecision = baseFixture();
  const list = unsortedDecision.decisions.decisions;
  [list[2], list[3]] = [list[3], list[2]];
  assert.deepEqual(run(unsortedDecision), ["coverage decisions: ids are not sorted."]);
});

test("shape: shows, page/source exclusivity, page requirement, deferred, excluded, unknown values and extra keys", () => {
  const noShows = baseFixture();
  delete noShows.decisions.decisions.find((entry) => entry.id === "cli.search").shows;
  assert.deepEqual(run(noShows), ["cli.search: guide decision needs shows."]);

  const referenceBoth = baseFixture();
  Object.assign(referenceBoth.decisions.decisions.find((entry) => entry.id === "mcp.scan"), {
    source: "README.md#L9",
  });
  assert.deepEqual(run(referenceBoth), [
    "mcp.scan: reference decision needs exactly one of page or source.",
  ]);

  const referenceNeither = baseFixture();
  delete referenceNeither.decisions.decisions.find((entry) => entry.id === "mcp.scan").page;
  assert.deepEqual(run(referenceNeither), [
    "mcp.scan: reference decision needs exactly one of page or source.",
  ]);

  const guideSourceAndPage = baseFixture();
  Object.assign(guideSourceAndPage.decisions.decisions.find((entry) => entry.id === "cli.scan"), {
    source: "README.md#L9",
  });
  assert.deepEqual(run(guideSourceAndPage), [
    "cli.scan: guide decision needs exactly one of page or source.",
  ]);

  const guideSourceOnly = baseFixture();
  const guide = guideSourceOnly.decisions.decisions.find((entry) => entry.id === "cli.scan");
  delete guide.page;
  guide.source = "README.md#L9";
  assert.deepEqual(run(guideSourceOnly), ["cli.scan: guide decision needs a page."]);

  const productSourceOnly = baseFixture();
  const product = productSourceOnly.decisions.decisions.find((entry) => entry.id === "cli.search");
  product.decision = "product";
  delete product.page;
  product.source = "README.md#L9";
  productSourceOnly.productEntries = [];
  assert.deepEqual(run(productSourceOnly), ["cli.search: product decision needs a page."]);

  const deferredMissingReconsider = baseFixture();
  const deferred = deferredMissingReconsider.decisions.decisions.find(
    (entry) => entry.id === "cli.search",
  );
  for (const key of ["page", "shows"]) delete deferred[key];
  deferred.decision = "deferred";
  deferred.reason = "Not yet documented.";
  assert.deepEqual(run(deferredMissingReconsider), [
    "cli.search: deferred decision needs a reconsider.",
  ]);

  const deferredMissingReason = baseFixture();
  const deferred2 = deferredMissingReason.decisions.decisions.find(
    (entry) => entry.id === "cli.search",
  );
  for (const key of ["page", "shows"]) delete deferred2[key];
  deferred2.decision = "deferred";
  deferred2.reconsider = "Write the guide.";
  assert.deepEqual(run(deferredMissingReason), [
    "cli.search: deferred decision needs a reason.",
  ]);

  const excludedMissingReason = baseFixture();
  const excluded = excludedMissingReason.decisions.decisions.find(
    (entry) => entry.id === "cli.search",
  );
  for (const key of ["page", "shows"]) delete excluded[key];
  excluded.decision = "excluded";
  assert.deepEqual(run(excludedMissingReason), [
    "cli.search: excluded decision needs a reason.",
  ]);

  const unknownDecision = baseFixture();
  unknownDecision.decisions.decisions.find((entry) => entry.id === "cli.search").decision =
    "deprecated";
  assert.deepEqual(run(unknownDecision), ['cli.search: unknown decision "deprecated".']);

  const unknownStatus = baseFixture();
  unknownStatus.released.capabilities.find((capability) => capability.id === "cli.scan").status =
    "hidden";
  assert.deepEqual(run(unknownStatus), ['cli.scan: unknown status "hidden".']);

  const extraDecisionKey = baseFixture();
  extraDecisionKey.decisions.decisions.find((entry) => entry.id === "cli.search").note = "extra";
  assert.deepEqual(run(extraDecisionKey), ['cli.search: unexpected key "note".']);

  const extraCapabilityKey = baseFixture();
  extraCapabilityKey.released.capabilities.find((capability) => capability.id === "cli.scan").note =
    "extra";
  assert.deepEqual(run(extraCapabilityKey), ['cli.scan: unexpected key "note".']);

  const extraDeferredKey = baseFixture();
  const deferredExtra = extraDeferredKey.decisions.decisions.find(
    (entry) => entry.id === "cli.search",
  );
  for (const key of ["page", "shows"]) delete deferredExtra[key];
  deferredExtra.decision = "deferred";
  deferredExtra.reason = "Reason.";
  deferredExtra.reconsider = "Reconsider.";
  deferredExtra.page = "/docs/cli";
  assert.deepEqual(run(extraDeferredKey), ['cli.search: unexpected key "page".']);
});

test("pages: missing route, missing fragment, missing text and section scoping", () => {
  const missingPage = baseFixture();
  missingPage.decisions.decisions.find((entry) => entry.id === "cli.search").page =
    "/docs/made-up";
  assert.deepEqual(run(missingPage), ["cli.search: /docs/made-up is not a built page."]);

  const missingFragment = baseFixture();
  missingFragment.decisions.decisions.find((entry) => entry.id === "cli.search").page =
    "/docs/cli#missing";
  assert.deepEqual(run(missingFragment), [
    'cli.search: /docs/cli#missing has no section "missing".',
  ]);

  const missingText = baseFixture();
  missingText.decisions.decisions.find((entry) => entry.id === "cli.search").shows =
    "ledgerful not-there";
  assert.deepEqual(run(missingText), [
    'cli.search: "ledgerful not-there" is not in /docs/cli.',
  ]);

  const otherSection = baseFixture();
  otherSection.pages["/docs/cli"] =
    '<html><body><main><h2 id="one">One</h2><p>ledgerful scan ledgerful search</p><h2 id="two">Two</h2><p>ledgerful second</p></main></body></html>';
  otherSection.decisions.decisions.find((entry) => entry.id === "cli.search").page =
    "/docs/cli#one";
  otherSection.decisions.decisions.find((entry) => entry.id === "cli.search").shows =
    "ledgerful second";
  assert.deepEqual(run(otherSection), [
    'cli.search: "ledgerful second" is not in /docs/cli#one.',
  ]);

  const scriptOnly = baseFixture();
  scriptOnly.pages["/docs/cli"] =
    '<html><body><main><p>ledgerful scan ledgerful search</p><script>const x = "ledgerful script-only";</script></main></body></html>';
  scriptOnly.decisions.decisions.find((entry) => entry.id === "cli.search").shows =
    "ledgerful script-only";
  assert.deepEqual(run(scriptOnly), [
    'cli.search: "ledgerful script-only" is not in /docs/cli.',
  ]);

  const hiddenOnly = baseFixture();
  hiddenOnly.pages["/docs/cli"] =
    '<html><body><main><p>ledgerful scan ledgerful search</p><p hidden>ledgerful hidden-one</p><div aria-hidden="true"><span>ledgerful hidden-two</span></div></main></body></html>';
  hiddenOnly.decisions.decisions.find((entry) => entry.id === "cli.search").shows =
    "ledgerful hidden-one";
  assert.deepEqual(run(hiddenOnly), [
    'cli.search: "ledgerful hidden-one" is not in /docs/cli.',
  ]);
  const hiddenTwo = baseFixture();
  hiddenTwo.pages["/docs/cli"] = hiddenOnly.pages["/docs/cli"];
  hiddenTwo.decisions.decisions.find((entry) => entry.id === "cli.search").shows =
    "ledgerful hidden-two";
  assert.deepEqual(run(hiddenTwo), [
    'cli.search: "ledgerful hidden-two" is not in /docs/cli.',
  ]);

  const whitespace = baseFixture();
  whitespace.decisions.decisions.find((entry) => entry.id === "cli.search").shows =
    "Run   ledgerful scan and ledgerful search.";
  assert.deepEqual(run(whitespace), []);
});

test("extractPageSections: heading scopes, empty anchors, inline/block spacing, hidden and script, code lines", () => {
  const html = [
    "<html><head><title>ledgerful head</title></head><body><main>",
    '<h2 id="alpha">Alpha <em>title</em></h2>',
    '<p>inline <strong>ledger</strong><span>ful</span> text</p>',
    '<table><tr><td>cell-a</td><td>cell-b</td></tr></table>',
    '<h3 id="sub">Sub</h3><p>sub text</p>',
    '<h2 id="beta">Beta</h2><p>beta text</p>',
    '<a id="empty-anchor"></a><h2>Anchored</h2><p>anchor text</p><h2>After</h2><p>after text</p>',
    '<p hidden>hidden text</p><p aria-hidden="true">aria hidden</p>',
    "<script>ledgerful script</script><style>.x{}</style><template>template text</template><noscript>noscript text</noscript>",
    '<pre><code>ledgerful scan --json\n$ ledgerful search refund_cents</code></pre>',
    '<pre><code>ledgerful scan --json</code></pre>',
    "</main></body></html>",
  ].join("");
  const data = extractPageSections(html);
  assert.equal(data.sections.alpha, "Alpha title inline ledgerful text cell-a cell-b Sub sub text");
  assert.equal(data.sections.sub, "Sub sub text");
  assert.equal(data.sections.beta, "Beta beta text");
  assert.equal(data.sections["empty-anchor"], "Anchored anchor text");
  assert.equal(
    data.mainText,
    "Alpha title inline ledgerful text cell-a cell-b Sub sub text Beta beta text Anchored anchor text After after text ledgerful scan --json $ ledgerful search refund_cents ledgerful scan --json",
  );
  assert.ok(!data.mainText.includes("hidden"));
  assert.ok(!data.mainText.includes("script"));
  assert.ok(!data.mainText.includes("template"));
  assert.ok(!data.mainText.includes("noscript"));
  assert.deepEqual(data.codeLines, [
    "ledgerful scan --json",
    "$ ledgerful search refund_cents",
  ]);
  assert.deepEqual(data.tablesBySection, { alpha: [[["cell-a", "cell-b"]]] });
  const withTable = extractPageSections(
    '<main><section id="available-tools"><table><thead><tr><th>Tool</th></tr></thead><tbody><tr><th><code>scan</code></th><td>Desc</td></tr></tbody></table></section></main>',
  );
  assert.deepEqual(withTable.tablesBySection["available-tools"], [[["scan", "Desc"]]]);
});

test("beta needs the word Beta in visible main text; gated cannot be product or guide", () => {
  const beta = baseFixture();
  beta.released.capabilities.find((capability) => capability.id === "cli.scan").status = "beta";
  assert.deepEqual(run(beta), [
    "cli.scan: is beta in the release and /docs/cli does not say Beta.",
  ]);

  const betaShown = baseFixture();
  betaShown.released.capabilities.find((capability) => capability.id === "cli.scan").status =
    "beta";
  betaShown.pages["/docs/cli"] = betaShown.pages["/docs/cli"].replace(
    "<main>",
    "<main><p>Beta</p>",
  );
  assert.deepEqual(run(betaShown), []);

  const betaInScript = baseFixture();
  betaInScript.released.capabilities.find((capability) => capability.id === "cli.scan").status =
    "beta";
  betaInScript.pages["/docs/cli"] = betaInScript.pages["/docs/cli"].replace(
    "</main>",
    "<script>Beta</script></main>",
  );
  assert.deepEqual(run(betaInScript), [
    "cli.scan: is beta in the release and /docs/cli does not say Beta.",
  ]);

  const gated = baseFixture();
  gated.released.capabilities.find((capability) => capability.id === "cli.scan").status = "gated";
  assert.deepEqual(run(gated), [
    "cli.scan: is gated in the release and cannot be promoted.",
    "product entry scan-changes: cli.scan is gated in the release and cannot be promoted.",
  ]);

  const gatedProduct = baseFixture();
  gatedProduct.released.capabilities.find((capability) => capability.id === "cli.scan").status =
    "gated";
  gatedProduct.decisions.decisions.find((entry) => entry.id === "cli.scan").decision = "product";
  assert.deepEqual(run(gatedProduct), [
    "cli.scan: is gated in the release and cannot be promoted.",
    "product entry scan-changes: cli.scan is gated in the release and cannot be promoted.",
  ]);

  const gatedDeferred = baseFixture();
  gatedDeferred.released.capabilities.find((capability) => capability.id === "cli.scan").status =
    "gated";
  const deferred = gatedDeferred.decisions.decisions.find((entry) => entry.id === "cli.scan");
  delete deferred.page;
  delete deferred.shows;
  deferred.decision = "deferred";
  deferred.reason = "Behind a flag.";
  deferred.reconsider = "When the flag is removed.";
  gatedDeferred.productEntries = [];
  // The old example is still on the page.
  assert.deepEqual(run(gatedDeferred), [
    '/docs/cli: shows "ledgerful scan", but cli.scan is gated in the release.',
  ]);
  gatedDeferred.pages["/docs/cli"] = gatedDeferred.pages["/docs/cli"].replace("<code>ledgerful scan</code> and ", "");
  assert.deepEqual(run(gatedDeferred), []);

  // A gated mode: its flags count, the plain command stays allowed.
  const gatedMode = baseFixture();
  gatedMode.released.capabilities.push({
    id: "cli-mode.scan.deep",
    interface: "cli-mode",
    name: "ledgerful scan --deep",
    status: "gated",
  });
  gatedMode.decisions.decisions.push({
    ...deferred,
    id: "cli-mode.scan.deep",
    reviewed: { ...REVIEWED },
  });
  for (const list of [gatedMode.released.capabilities, gatedMode.decisions.decisions]) {
    list.sort((left, right) => (left.id < right.id ? -1 : 1));
  }
  assert.deepEqual(run(gatedMode), []);
  gatedMode.pages["/docs/cli"] = gatedMode.pages["/docs/cli"].replace(
    "</p></main>",
    "</p><pre><code>ledgerful scan --full --deep</code></pre></main>",
  );
  assert.deepEqual(run(gatedMode), [
    '/docs/cli: shows "ledgerful scan --full --deep", but cli-mode.scan.deep is gated in the release.',
  ]);

  // A mode with a value: only that value is gated.
  const gatedFormat = baseFixture();
  for (const [id, status] of [["cli-mode.scan.format.a", "gated"], ["cli-mode.scan.format.b", "available"]]) {
    gatedFormat.released.capabilities.push({
      id,
      interface: "cli-mode",
      name: `ledgerful scan --format ${id.at(-1)}`,
      status,
    });
    gatedFormat.decisions.decisions.push({ ...deferred, id, reviewed: { ...REVIEWED } });
  }
  for (const list of [gatedFormat.released.capabilities, gatedFormat.decisions.decisions]) {
    list.sort((left, right) => (left.id < right.id ? -1 : 1));
  }
  const withFormat = (text) => ({
    ...gatedFormat,
    pages: {
      ...gatedFormat.pages,
      "/docs/cli": gatedFormat.pages["/docs/cli"].replace("</p></main>", `</p><pre><code>${text}</code></pre></main>`),
    },
  });
  assert.deepEqual(run(withFormat("ledgerful scan --format b")), []);
  for (const text of ["ledgerful scan --format a", "ledgerful scan --format=a --json"]) {
    assert.deepEqual(run(withFormat(text)), [
      `/docs/cli: shows "${text}", but cli-mode.scan.format.a is gated in the release.`,
    ]);
  }
  // Two conditions of one command: the text does not say which one is meant.
  gatedFormat.released.capabilities.forEach((entry) => {
    if (entry.id.startsWith("cli-mode.scan.format.")) entry.name = `ledgerful scan --format x (${entry.id.at(-1)})`;
  });
  assert.deepEqual(run(withFormat("ledgerful scan --format x")), []);

  // A reference in the engine's own documents allows the command on no page.
  const gatedSource = baseFixture();
  gatedSource.released.capabilities.find((entry) => entry.id === "cli.ledger.status").status = "gated";
  assert.deepEqual(run(gatedSource), []);
  gatedSource.pages["/docs/cli"] = gatedSource.pages["/docs/cli"].replace(
    "</p></main>",
    "</p><pre><code>ledgerful ledger status</code></pre></main>",
  );
  assert.deepEqual(run(gatedSource), [
    '/docs/cli: shows "ledgerful ledger status", but cli.ledger.status is gated in the release.',
  ]);

  const gatedReference = baseFixture();
  gatedReference.released.capabilities.find((capability) => capability.id === "cli.scan").status =
    "gated";
  gatedReference.decisions.decisions.find((entry) => entry.id === "cli.scan").decision = "reference";
  assert.deepEqual(run(gatedReference), [
    "product entry scan-changes: cli.scan is gated in the release and cannot be promoted.",
  ]);
  gatedReference.productEntries = [];
  gatedReference.pages["/install"] = "<main><pre><code>ledgerful scan</code></pre></main>";
  assert.deepEqual(run(gatedReference), [
    '/install: shows "ledgerful scan", but cli.scan is gated in the release.',
  ]);
});

test("aliases: valid in claims, never a capability, unique and not equal to a capability name", () => {
  const fixture = baseFixture();
  fixture.pages["/docs/cli"] = fixture.pages["/docs/cli"].replace(
    "</p></main>",
    '</p><pre><code>ledgerful ledger list</code></pre></main>',
  );
  assert.deepEqual(run(fixture), []);

  const aliasCollision = baseFixture();
  aliasCollision.released.capabilities.find((capability) => capability.id === "cli.scan").aliases =
    ["ledgerful ledger"];
  assert.deepEqual(run(aliasCollision), [
    'cli.scan: alias "ledgerful ledger" equals a capability name.',
  ]);

  const duplicateAlias = baseFixture();
  duplicateAlias.released.capabilities.find((capability) => capability.id === "cli.scan").aliases =
    ["ledgerful ledger list"];
  assert.deepEqual(run(duplicateAlias), [
    'alias "ledgerful ledger list" is listed more than once.',
  ]);

  const aliasDecision = baseFixture();
  aliasDecision.decisions.decisions.push({
    id: "ledgerful ledger list",
    decision: "reference",
    owner: "engine CLI owner",
    reviewed: { ...REVIEWED },
    source: "README.md#L5",
    shows: "ledgerful ledger list",
  });
  aliasDecision.decisions.decisions.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  assert.deepEqual(run(aliasDecision), [
    "ledgerful ledger list: has a decision but is not in the release.",
  ]);
});

test("a decision counts only for the capability it was reviewed for", () => {
  const fixture = baseFixture();
  reviewNow(fixture);
  assert.deepEqual(checkCapabilityCoverage(fixture), []);
  const status = "cli: ledgerful ledger status, ledgerful ledger list (available)";
  for (const [change, now] of [
    [{ aliases: ["ledgerful ledger ls"] }, "cli: ledgerful ledger status, ledgerful ledger ls (available)"],
    [{ name: "ledgerful ledger state" }, "cli: ledgerful ledger state, ledgerful ledger list (available)"],
    [{ status: "beta" }, "cli: ledgerful ledger status, ledgerful ledger list (beta)"],
  ]) {
    const later = clone(fixture);
    Object.assign(later.released.capabilities.find((entry) => entry.id === "cli.ledger.status"), change);
    assert.deepEqual(checkCapabilityCoverage(later), [
      `cli.ledger.status: reviewed as "${status}", but the release has "${now}". Review the decision again.`,
    ]);
  }
  delete fixture.decisions.decisions[0].reviewed.capability;
  assert.deepEqual(checkCapabilityCoverage(fixture), [
    'cli.ledger: reviewed as "(missing)", but the release has "cli: ledgerful ledger (available)". Review the decision again.',
  ]);
});

test("claims: flags pass, nested words after subcommand parents must exist, unknown commands fail", () => {
  const pass = baseFixture();
  pass.pages["/docs/cli"] = pass.pages["/docs/cli"].replace(
    "</p></main>",
    [
      "</p><pre><code>",
      "ledgerful --version",
      "$ ledgerful --version",
      "PS> ledgerful scan --json",
      "ledgerful search refund_cents",
      "ledgerful ledger list",
      "ledgerful  scan",
      "</code></pre></main>",
    ].join("\n"),
  );
  assert.deepEqual(run(pass), []);

  const unknown = baseFixture();
  unknown.pages["/docs/cli"] = unknown.pages["/docs/cli"].replace(
    "</p></main>",
    "</p><pre><code>ledgerful frobnicate\nledgerful ledger frobnicate</code></pre></main>",
  );
  assert.deepEqual(run(unknown), [
    '/docs/cli: shows "ledgerful frobnicate", which the release does not have.',
    '/docs/cli: shows "ledgerful ledger frobnicate", which the release does not have.',
  ]);

  const renamedAlias = baseFixture();
  renamedAlias.pages["/docs/cli"] = renamedAlias.pages["/docs/cli"].replace(
    "</p></main>",
    "</p><pre><code>ledgerful ledger list</code></pre></main>",
  );
  renamedAlias.released.capabilities.find((entry) => entry.id === "cli.ledger.status").aliases = [
    "ledgerful ledger ls",
  ];
  assert.deepEqual(run(renamedAlias), [
    '/docs/cli: shows "ledgerful ledger list", which the release does not have.',
  ]);
  // The control: while the release has the `tour` alias, those spellings pass.
  const withTour = clone(baseFixture().released.capabilities);
  withTour.find((entry) => entry.id === "cli.scan").aliases = ["ledgerful tour"];
  for (const line of ["PS C:\\repo> ledgerful.exe tour", "(ledgerful tour)", "ledgerful  tour"]) {
    assert.equal(resolveCommand(line, withTour).ok, true, line);
  }
  for (const line of [
    "ledgerful  ledger list",
    "ledgerful\tledger list",
    "$ ledgerful  ledger  list",
    "ledgerful  tour",
    "ledgerful\ttour",
    "$ ledgerful  tour  now  please",
    "ledgerful tour>out.txt",
    "PS>  ledgerful tour",
    "PS C:\\repo> ledgerful.exe tour",
    "ledgerful.exe tour",
    "(ledgerful tour)",
    "ledgerful tour)",
  ]) {
    const resolved = resolveCommand(line, renamedAlias.released.capabilities);
    assert.deepEqual([resolved.checked, resolved.ok], [true, false], line);
  }
  // A row of another tool's table is not a command.
  const row = resolveCommand("ledgerful  ledgerful  mcp   -    -    enabled", renamedAlias.released.capabilities);
  assert.equal(row.checked, false);
  for (const line of ["ledgerful scan>scan.txt", "ledgerful scan <in.txt", "ledgerful search '<name>'", "ledgerful search <name>", "ledgerful scan)", "(ledgerful scan )", 'ledgerful search "f(x)"', "ledgerful.exe scan"]) {
    const resolved = resolveCommand(line, renamedAlias.released.capabilities);
    assert.deepEqual([resolved.checked, resolved.ok], [true, true], line);
  }

  const chained = baseFixture();
  chained.pages["/docs/cli"] = chained.pages["/docs/cli"].replace(
    "</p></main>",
    '</p><pre><code>PS&gt; ledgerful scan; ledgerful search "a; ledgerful b"\nledgerful scan &amp;&amp; ledgerful nope</code></pre></main>',
  );
  assert.deepEqual(run(chained), [
    '/docs/cli: shows "ledgerful nope", which the release does not have.',
  ]);

  const renamed = baseFixture();
  renamed.released.capabilities.find((capability) => capability.id === "cli.scan").name =
    "ledgerful inspect";
  renamed.pages["/docs/cli"] = renamed.pages["/docs/cli"].replace(
    "ledgerful search</code>",
    "ledgerful search</code> and <code>ledgerful inspect</code>",
  );
  assert.deepEqual(run(renamed), [
    '/docs/cli: shows "ledgerful scan", which the release does not have.',
  ]);

  const prompt = baseFixture();
  prompt.pages["/docs/cli"] = prompt.pages["/docs/cli"].replace(
    "</p></main>",
    '</p><p><code>PS&gt; ledgerful nope</code></p></main>',
  );
  assert.deepEqual(run(prompt), [
    '/docs/cli: shows "PS> ledgerful nope", which the release does not have.',
  ]);

  const direct = resolveCommand("ledgerful ledger frobnicate", baseFixture().released.capabilities);
  assert.equal(direct.checked, true);
  assert.equal(direct.ok, false);
  assert.equal(direct.matched, "ledgerful ledger");
  assert.equal(direct.missing, "ledgerful ledger frobnicate");
  assert.equal(resolveCommand("plain text", []).checked, false);
});

test("MCP table: removed tool, added unknown tool and missing table", () => {
  const removedFromTable = baseFixture();
  removedFromTable.released.capabilities.push({
    id: "mcp.search",
    interface: "mcp",
    name: "search",
    status: "available",
  });
  removedFromTable.decisions.decisions.push({
    id: "mcp.search",
    decision: "reference",
    owner: "engine MCP owner",
    reviewed: { ...REVIEWED },
    page: "/docs/mcp",
    shows: "search",
  });
  removedFromTable.decisions.decisions.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  removedFromTable.pages["/docs/mcp"] = removedFromTable.pages["/docs/mcp"].replace(
    "<main>",
    "<main><p>search</p>",
  );
  assert.deepEqual(run(removedFromTable), [
    '/docs/mcp: released MCP tool "search" is missing from the available tools table.',
  ]);

  const extraInTable = baseFixture();
  extraInTable.pages["/docs/mcp"] = extraInTable.pages["/docs/mcp"].replace(
    "</tbody>",
    '<tr><th scope="row"><code>ghost</code></th><td>Ghost</td></tr></tbody>',
  );
  assert.deepEqual(run(extraInTable), [
    '/docs/mcp: available tools table lists "ghost", which is not an available MCP tool of the release.',
  ]);

  const missingTable = baseFixture();
  missingTable.pages["/docs/mcp"] =
    "<html><body><main><p>scan</p></main></body></html>";
  assert.deepEqual(run(missingTable), ["/docs/mcp: available tools table is missing."]);

  // An id on the table or on its wrapper leaves it in the section.
  const withIds = baseFixture();
  withIds.pages["/docs/mcp"] = withIds.pages["/docs/mcp"]
    .replace("<table ", '<div id="wrapper"><table id="mcp-tools" ')
    .replace("</table>", "</table></div>");
  assert.match(withIds.pages["/docs/mcp"], /<div id="wrapper"><table id="mcp-tools" /);
  assert.deepEqual(run(withIds), []);

  // The id may sit on the heading instead; a table under the next heading is not in it.
  const onHeading = baseFixture();
  onHeading.pages["/docs/mcp"] = `<main><section><h2 id="available-tools">Available tools</h2>${mcpTable(["scan"])}<h2>Other</h2>${mcpTable(["ghost"])}</section></main>`;
  assert.deepEqual(run(onHeading), []);
  onHeading.pages["/docs/mcp"] = onHeading.pages["/docs/mcp"].replace("<h2>Other</h2>", "<h3>Other</h3>");
  assert.deepEqual(run(onHeading), [
    '/docs/mcp: available tools table lists "ghost", which is not an available MCP tool of the release.',
  ]);
});

test("a gated MCP tool leaves the available tools table", () => {
  const gated = baseFixture();
  gated.released.capabilities.find((entry) => entry.id === "mcp.scan").status = "gated";
  Object.assign(gated.decisions.decisions, {
    4: { id: "mcp.scan", decision: "deferred", owner: "engine MCP owner", reviewed: { ...REVIEWED }, reason: "Gated.", reconsider: "When it opens." },
  });
  assert.deepEqual(run(gated), [
    '/docs/mcp: available tools table lists "scan", which is not an available MCP tool of the release.',
  ]);
  gated.pages["/docs/mcp"] = `<main><section id="available-tools">${mcpTable([])}</section></main>`;
  assert.deepEqual(run(gated), []);
});

test("a product entry names only flags that its capabilities have", () => {
  const fixture = baseFixture();
  const mode = { id: "cli-mode.search.auto-index", interface: "cli-mode", name: "ledgerful search --auto-index", status: "available" };
  fixture.released.capabilities.unshift(mode);
  fixture.decisions.decisions.unshift({
    id: mode.id, decision: "guide", owner: "website docs lead", reviewed: { ...REVIEWED }, page: "/docs/search", shows: "ledgerful search --auto-index",
  });
  fixture.pages["/docs/search"] = "<main><code>ledgerful search --auto-index</code></main>";
  fixture.productEntries = [
    { id: "search-index", capabilityIds: ["cli.search", mode.id], summary: { kind: "text", text: "Add --auto-index first." } },
  ];
  assert.deepEqual(run(fixture), []);
  // The release renames the flag and the guide follows, but the product text does not.
  mode.name = "ledgerful search --refresh";
  fixture.decisions.decisions[0].shows = mode.name;
  fixture.pages["/docs/search"] = "<main><code>ledgerful search --refresh</code></main>";
  assert.deepEqual(run(fixture), [
    "product entry search-index: names --auto-index, which none of its capabilities has.",
  ]);
});

test("product entries need a product, guide or reference decision", () => {
  const fixture = baseFixture();
  const decision = fixture.decisions.decisions.find((entry) => entry.id === "cli.search");
  for (const key of ["page", "shows"]) delete decision[key];
  decision.decision = "deferred";
  decision.reason = "Not documented yet.";
  decision.reconsider = "Write the guide.";
  fixture.productEntries = [{ id: "search-entry", capabilityIds: ["cli.scan", "cli.search"] }];
  assert.deepEqual(run(fixture), [
    "product entry search-entry: cli.search is not covered by a product, guide or reference decision.",
  ]);

  const unknown = baseFixture();
  unknown.productEntries = [{ id: "ghost-entry", capabilityIds: ["cli.not-a-capability"] }];
  assert.deepEqual(run(unknown), [
    "product entry ghost-entry: cli.not-a-capability is not covered by a product, guide or reference decision.",
  ]);

  const referenceAndGuide = baseFixture();
  referenceAndGuide.productEntries = [
    { id: "ok-entry", capabilityIds: ["cli.scan", "cli.ledger", "mcp.scan"] },
  ];
  assert.deepEqual(run(referenceAndGuide), []);
});

test("--sources helper reads git show with an argument array and checks the recorded lines", () => {
  const fixture = baseFixture();
  const calls = [];
  const execFile = (file, args, options) => {
    calls.push({ file, args, options });
    if (args[0] === "rev-parse") return `${SHA.engine}\n`;
    if (args[1].endsWith("frontend-pin.sha")) return `${SHA.frontend}\n`;
    if (args[1].endsWith("README.md")) {
      return ["ledgerful ledger", "second line", "third line", "ledgerful ledger status", "line five"].join("\n");
    }
    throw new Error("missing object");
  };
  const failures = verifyDecisionSources({
    released: fixture.released,
    decisions: fixture.decisions,
    sourcesRoot: "/engine",
    execFile,
  });
  assert.deepEqual(failures, []);
  assert.deepEqual(calls[0].args, ["rev-parse", "--verify", "v1.0.0^{commit}"]);
  assert.deepEqual(calls[2], {
    file: "git",
    args: ["show", `${SHA.engine}:README.md`],
    options: {
      cwd: "/engine",
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    },
  });

  const stalePins = clone(fixture.released);
  stalePins.release.engineCommit = "1".repeat(40);
  stalePins.release.frontendCommit = "2".repeat(40);
  assert.deepEqual(
    verifyDecisionSources({ released: stalePins, decisions: { decisions: [] }, sourcesRoot: "/engine", execFile }),
    [
      "engineCommit is not the commit of v1.0.0 in the engine checkout.",
      "frontendCommit is not the dashboard pin of v1.0.0.",
    ],
  );

  const wrongLine = clone(fixture.decisions);
  wrongLine.decisions.find((entry) => entry.id === "cli.ledger.status").source = "README.md#L2";
  const lineFailures = verifyDecisionSources({
    released: fixture.released,
    decisions: wrongLine,
    sourcesRoot: "/engine",
    execFile,
  });
  assert.deepEqual(lineFailures, [
    'cli.ledger.status: "ledgerful ledger status" is not in README.md#L2.',
  ]);

  const missing = clone(fixture.decisions);
  missing.decisions.find((entry) => entry.id === "cli.ledger").source = "docs/missing.md#L1";
  const missingFailures = verifyDecisionSources({
    released: fixture.released,
    decisions: missing,
    sourcesRoot: "/engine",
    execFile,
  });
  assert.deepEqual(missingFailures, [
    "cli.ledger: could not read docs/missing.md#L1 from the engine checkout.",
  ]);
});

test("approved exclusion, two identical runs and no input mutation", () => {
  const fixture = baseFixture();
  const decision = fixture.decisions.decisions.find((entry) => entry.id === "cli.search");
  for (const key of ["page", "shows"]) delete decision[key];
  decision.decision = "excluded";
  decision.reason = "Only sends the reader to another page.";
  fixture.productEntries = [];
  reviewNow(fixture);
  const before = JSON.stringify(fixture);
  const first = run(fixture);
  const second = run(fixture);
  assert.deepEqual(first, []);
  assert.deepEqual(second, first);
  assert.equal(JSON.stringify(fixture), before);

  const failing = baseFixture();
  failing.released.release.engineTag = "v9.9.9";
  failing.decisions.decisions.find((entry) => entry.id === "cli.scan").reviewed = null;
  reviewNow(failing);
  const failingBefore = JSON.stringify(failing);
  const firstFailure = run(failing);
  const secondFailure = run(failing);
  assert.deepEqual(secondFailure, firstFailure);
  assert.equal(JSON.stringify(failing), failingBefore);
  assert.deepEqual(firstFailure, [...firstFailure].sort());
});

for (const change of ["none", "gated", "removed"]) {
test(`real data files are consistent, now and after the next release, with pages built from their own shows text (MCP tool: ${change})`, async () => {
  const released = JSON.parse(
    await readFile(path.join(root, "scripts/data/released-capabilities.json"), "utf8"),
  );
  const decisions = JSON.parse(
    await readFile(path.join(root, "scripts/data/capability-decisions.json"), "utf8"),
  );
  const promoted = new Set((await loadProductEntries(root)).flatMap((entry) => entry.capabilityIds ?? []));
  // Any tool that no product entry names, so a release may drop every one of today's.
  const capability = released.capabilities.find(
    (entry) => entry.interface === "mcp" && entry.status !== "gated" && !promoted.has(entry.id),
  );
  if (change === "removed" && capability) {
    released.capabilities = released.capabilities.filter((entry) => entry !== capability);
    decisions.decisions = decisions.decisions.filter((entry) => entry.id !== capability.id);
  }
  if (change === "gated" && capability) {
    capability.status = "gated";
    const decision = decisions.decisions.find((entry) => entry.id === capability.id);
    delete decision.page;
    delete decision.source;
    delete decision.shows;
    decision.decision = "deferred";
    decision.reason = "Behind a flag.";
    decision.reconsider = "When the flag is removed.";
    decision.reviewed.capability = capabilityLabel(capability);
  }
  const facts = await loadSiteFacts(root);
  const productEntries = await loadProductEntries(root);

  const escapeHtml = (value) =>
    String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  const pageShows = new Map();
  const fragmentShows = new Map();
  for (const decision of decisions.decisions) {
    if (typeof decision.page !== "string" || typeof decision.shows !== "string") continue;
    const [route, fragment] = decision.page.split("#");
    if (fragment) {
      if (!fragmentShows.has(route)) fragmentShows.set(route, new Map());
      const sections = fragmentShows.get(route);
      if (!sections.has(fragment)) sections.set(fragment, []);
      sections.get(fragment).push(decision.shows);
    } else {
      if (!pageShows.has(route)) pageShows.set(route, []);
      pageShows.get(route).push(decision.shows);
    }
  }
  const pages = {};
  const mcpTools = released.capabilities
    .filter((capability) => capability.interface === "mcp" && capability.status !== "gated")
    .map((capability) => capability.name);
  if (!fragmentShows.has("/docs/mcp")) fragmentShows.set("/docs/mcp", new Map());
  const mcpSections = fragmentShows.get("/docs/mcp");
  if (!mcpSections.has("available-tools")) mcpSections.set("available-tools", []);
  const routes = new Set([...pageShows.keys(), ...fragmentShows.keys()]);
  for (const route of routes) {
    const parts = (pageShows.get(route) ?? []).map((shows) => `<p>${escapeHtml(shows)}</p>`);
    for (const [fragment, showsList] of fragmentShows.get(route) ?? []) {
      const paragraphs = showsList.map((shows) => `<p>${escapeHtml(shows)}</p>`).join("");
      const table = route === "/docs/mcp" && fragment === "available-tools" ? mcpTable(mcpTools) : "";
      parts.push(`<section id="${fragment}"><h2>${fragment}</h2>${paragraphs}${table}</section>`);
    }
    pages[route] = `<html><body><main><p>Beta</p>${parts.join("")}</main></body></html>`;
  }
  const failures = checkCapabilityCoverage({
    released,
    decisions,
    facts,
    pages,
    productEntries,
  });
  assert.deepEqual(failures, []);

  // The next release, by the documented steps: the dated printout stays.
  const captured = facts.capturedReleaseTag;
  const next = "v99.0.0";
  const later = {
    released: {
      ...released,
      release: { ...released.release, engineTag: next, engineCommit: "1".repeat(40) },
    },
    decisions: { ...decisions, engineTag: next },
    facts: { ...facts, engineTag: next },
    pages: {
      ...pages,
      "/install": `<main><pre><code>ledgerful ${captured.slice(1)} (${facts.engineCommit.slice(0, 12)})</code></pre>${pages["/install"] ?? ""}</main>`,
    },
    productEntries,
  };
  assert.deepEqual(checkCapabilityCoverage(later), []);
  assert.ok(checkCapabilityCoverage({ ...later, released }).length > 0);

  const withNullReview = clone(decisions);
  for (const decision of withNullReview.decisions) decision.reviewed = null;
  const unreviewed = checkCapabilityCoverage({
    released,
    decisions: withNullReview,
    facts,
    pages,
    productEntries,
  });
  assert.equal(unreviewed.length, decisions.decisions.length);
  assert.ok(unreviewed.every((message) => message.endsWith(": decision is not reviewed.")));
});
}

test("a version printout of the current release must show its commit; an older one is a dated capture", () => {
  const release = { engineTag: "v0.2.25", engineCommit: `f9ae8007a756${"0".repeat(28)}` };
  assert.equal(resolveCommand("ledgerful 0.2.25 (f9ae8007a756)", [], release).ok, true);
  assert.equal(resolveCommand("ledgerful 0.2.25 (f03a71ad8c9a)", [], release).ok, false);
  assert.equal(resolveCommand("ledgerful 0.2.24 (f03a71ad8c9a)", [], release).ok, true);
});

test("an old alias written with a path, an .exe in any case or a cmd prompt is still found", () => {
  const withTour = clone(baseFixture().released.capabilities);
  withTour.find((entry) => entry.id === "cli.scan").aliases = ["ledgerful tour"];
  const renamed = clone(withTour);
  renamed.find((entry) => entry.id === "cli.scan").aliases = ["ledgerful walkthrough"];
  for (const line of [
    "./ledgerful tour",
    ".\\ledgerful.exe tour",
    "PS> .\\ledgerful.exe tour",
    "Ledgerful.exe tour",
    "PS> Ledgerful.exe tour",
    "./ledgerful.exe tour",
    "(./ledgerful tour)",
    "C:\\repo> ledgerful tour",
    "C:\\repo>ledgerful tour",
  ]) {
    for (const [capabilities, ok] of [[withTour, true], [renamed, false]]) {
      const resolved = resolveCommand(line, capabilities);
      assert.deepEqual([resolved.checked, resolved.ok], [true, ok], line);
    }
  }
  // Prose that starts with the product name is not a command.
  assert.equal(resolveCommand("Ledgerful tour", renamed).checked, false);
});

/** The base fixture with one more code block on /docs/cli and one gated mode. */
function gatedModeFixture(name, block) {
  const fixture = baseFixture();
  fixture.released.capabilities.push({ id: "cli-mode.scan.gated", interface: "cli-mode", name, status: "gated" });
  fixture.decisions.decisions.push({
    id: "cli-mode.scan.gated", decision: "deferred", owner: "engine CLI owner", reviewed: { ...REVIEWED }, reason: "Gated.", reconsider: "When it opens.",
  });
  for (const list of [fixture.released.capabilities, fixture.decisions.decisions]) {
    list.sort((left, right) => (left.id < right.id ? -1 : 1));
  }
  fixture.pages["/docs/cli"] = fixture.pages["/docs/cli"].replace("</p></main>", () => `</p><pre><code>${block}</code></pre></main>`);
  return fixture;
}

const gatedShown = (line) => [`/docs/cli: shows "${line}", but cli-mode.scan.gated is gated in the release.`];

test("a command split over lines is read as one command", () => {
  for (const mark of ["\\", "`"]) {
    assert.deepEqual(
      run(gatedModeFixture("ledgerful scan --format cypher", `ledgerful scan ${mark}\n  --format ${mark}\n  cypher`)),
      gatedShown("ledgerful scan --format cypher"),
      mark,
    );
    const wrapped = gatedModeFixture("ledgerful scan --deep", `ledgerful ${mark}\n  scan`);
    assert.deepEqual(run(wrapped), [], mark);
  }
  // Two blocks that share their continuation line are both read whole.
  const twice = gatedModeFixture("ledgerful scan --deep", "ledgerful scan \\\n  --json</code></pre><pre><code>ledgerful search \\\n  --json\nledgerful scan \\\n  --deep");
  assert.deepEqual(run(twice), gatedShown("ledgerful scan --deep"));
  // Another program's continuation does not swallow the command on the next line.
  assert.deepEqual(run(gatedModeFixture("ledgerful scan --deep", "docker run image \\\nledgerful nope")), [
    '/docs/cli: shows "ledgerful nope", which the release does not have.',
  ]);
  // A path that ends in a backslash is not a continuation.
  assert.deepEqual(run(gatedModeFixture("ledgerful scan --deep", "ledgerful scan C:\\repo\\\nledgerful nope")), [
    '/docs/cli: shows "ledgerful nope", which the release does not have.',
  ]);
});

test("a flag in a shell comment is not used", () => {
  const name = "ledgerful scan --format cypher";
  for (const block of [
    "ledgerful scan --format graphml # --format cypher is unavailable",
    "ledgerful scan --format graphml; # ledgerful scan --format cypher",
    "ledgerful scan # don't use --format cypher \\\nledgerful search x",
  ]) {
    assert.deepEqual(run(gatedModeFixture(name, block)), [], block);
  }
  // A # inside quotes or inside a word starts no comment.
  for (const line of ['ledgerful search "a # b" --format cypher', "ledgerful search a#b --format cypher"]) {
    assert.deepEqual(run(gatedModeFixture("ledgerful search --format cypher", line)), gatedShown(line), line);
  }
});

test("a gated flag value with regex characters is matched as text", () => {
  for (const [value, other] of [["c++", "c"], ["v1.2", "v132"]]) {
    const name = `ledgerful scan --format ${value}`;
    assert.deepEqual(run(gatedModeFixture(name, name)), gatedShown(name), value);
    assert.deepEqual(run(gatedModeFixture(name, `ledgerful scan --format ${other}`)), [], value);
  }
});

test("only the table labelled as the MCP tool list is read as the tool list", () => {
  const settings = '<table aria-label="MCP settings"><tbody><tr><th><code>LEDGERFUL_NO_NETWORK=1</code></th><td>Disable model traffic</td></tr></tbody></table>';
  const fixture = baseFixture();
  fixture.pages["/docs/mcp"] = fixture.pages["/docs/mcp"].replace("</section>", `${settings}<table><tbody><tr><td>LEDGERFUL_X</td></tr></tbody></table></section>`);
  assert.deepEqual(run(fixture), []);
  fixture.pages["/docs/mcp"] = `<main><p>scan</p><section id="available-tools">${settings}</section></main>`;
  assert.deepEqual(run(fixture), ["/docs/mcp: available tools table is missing."]);
});

test("a removed MCP tool that keeps its decision is named after the table is corrected", () => {
  const fixture = baseFixture();
  fixture.released.capabilities = fixture.released.capabilities.filter((entry) => entry.id !== "mcp.scan");
  fixture.pages["/docs/mcp"] = `<main><p>scan</p><section id="available-tools">${mcpTable([])}</section></main>`;
  assert.deepEqual(run(fixture), ["mcp.scan: has a decision but is not in the release."]);
  fixture.decisions.decisions = fixture.decisions.decisions.filter((entry) => entry.id !== "mcp.scan");
  assert.deepEqual(run(fixture), []);
});

test("text in an SVG description is not visible text", () => {
  const data = extractPageSections('<main><section id="a"><svg><desc>ledgerful audit</desc><text>shown</text></svg></section></main>');
  assert.equal(data.sections.a, "shown");
  assert.equal(data.mainText, "shown");
});

test("a product entry's link labels name only flags that its capabilities have", () => {
  const fixture = baseFixture();
  fixture.productEntries = [
    { id: "search-index", capabilityIds: ["cli.search"], links: [{ href: "/docs/cli", label: "Use --auto-index" }] },
  ];
  assert.deepEqual(run(fixture), ["product entry search-index: names --auto-index, which none of its capabilities has."]);
});

test("the product browser test expects the search tool description only while the release has the tool", async () => {
  const { expectedSearchToolDescription } = await import("./e2e/search-tool.ts");
  const tool = { id: "mcp.search", interface: "mcp", name: "search", status: "available" };
  const described = "Find code and text in the indexed repository by name, words or pattern. Refreshes a stale local index first.";
  assert.equal(expectedSearchToolDescription([tool]), described);
  assert.equal(expectedSearchToolDescription([{ ...tool, status: "beta" }]), described);
  assert.equal(expectedSearchToolDescription([{ ...tool, status: "gated" }]), undefined);
  assert.equal(expectedSearchToolDescription([{ ...tool, interface: "cli", name: "ledgerful search" }]), undefined);
  assert.equal(expectedSearchToolDescription([]), undefined);
});
