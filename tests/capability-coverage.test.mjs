import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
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
  return `<table><thead><tr><th scope="col">Tool</th><th scope="col">Description</th></tr></thead><tbody>${rows}</tbody></table>`;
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

function run(fixture, overrides = {}) {
  return checkCapabilityCoverage({ ...clone(fixture), ...overrides });
}

test("base fixture passes", () => {
  assert.deepEqual(run(baseFixture()), []);
});

test("pins: changed engine tag, MCP version, MCP engine tag, decisions tag, action commit and invoice capture", () => {
  const engine = baseFixture();
  engine.released.release.engineTag = "v1.0.1";
  assert.deepEqual(run(engine), [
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
  assert.deepEqual(data.tablesBySection, {});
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
  ]);

  const gatedProduct = baseFixture();
  gatedProduct.released.capabilities.find((capability) => capability.id === "cli.scan").status =
    "gated";
  gatedProduct.decisions.decisions.find((entry) => entry.id === "cli.scan").decision = "product";
  assert.deepEqual(run(gatedProduct), [
    "cli.scan: is gated in the release and cannot be promoted.",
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
  assert.deepEqual(run(gatedDeferred), []);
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
    '/docs/mcp: available tools table lists "ghost", which is not a released MCP tool.',
  ]);

  const missingTable = baseFixture();
  missingTable.pages["/docs/mcp"] =
    "<html><body><main><p>scan</p></main></body></html>";
  assert.deepEqual(run(missingTable), ["/docs/mcp: available tools table is missing."]);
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
  assert.deepEqual(calls[0], {
    file: "git",
    args: ["show", `${SHA.engine}:README.md`],
    options: {
      cwd: "/engine",
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    },
  });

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
  const before = JSON.stringify(fixture);
  const first = run(fixture);
  const second = run(fixture);
  assert.deepEqual(first, []);
  assert.deepEqual(second, first);
  assert.equal(JSON.stringify(fixture), before);

  const failing = baseFixture();
  failing.released.release.engineTag = "v9.9.9";
  failing.decisions.decisions.find((entry) => entry.id === "cli.scan").reviewed = null;
  const failingBefore = JSON.stringify(failing);
  const firstFailure = run(failing);
  const secondFailure = run(failing);
  assert.deepEqual(secondFailure, firstFailure);
  assert.equal(JSON.stringify(failing), failingBefore);
  assert.deepEqual(firstFailure, [...firstFailure].sort());
});

test("real data files pass with reviewed filled in and pages built from their own shows text", async () => {
  const released = JSON.parse(
    await readFile(path.join(root, "scripts/data/released-capabilities.json"), "utf8"),
  );
  const decisions = JSON.parse(
    await readFile(path.join(root, "scripts/data/capability-decisions.json"), "utf8"),
  );
  const reviewedDecisions = clone(decisions);
  for (const decision of reviewedDecisions.decisions) {
    decision.reviewed = { by: "Test reviewer", date: "2026-12-21" };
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
  for (const decision of reviewedDecisions.decisions) {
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
  const routes = new Set([...pageShows.keys(), ...fragmentShows.keys()]);
  for (const route of routes) {
    const parts = (pageShows.get(route) ?? []).map((shows) => `<p>${escapeHtml(shows)}</p>`);
    for (const [fragment, showsList] of fragmentShows.get(route) ?? []) {
      const paragraphs = showsList.map((shows) => `<p>${escapeHtml(shows)}</p>`).join("");
      parts.push(`<section id="${fragment}"><h2>${fragment}</h2>${paragraphs}</section>`);
    }
    pages[route] = `<html><body><main>${parts.join("")}</main></body></html>`;
  }
  const mcpTools = released.capabilities
    .filter((capability) => capability.interface === "mcp")
    .map((capability) => capability.name);
  pages["/docs/mcp"] = `<html><body><main>${(pageShows.get("/docs/mcp") ?? []).map((shows) => `<p>${escapeHtml(shows)}</p>`).join("")}<section id="available-tools"><h2>Available tools</h2>${mcpTable(mcpTools)}</section></main></body></html>`;
  pages["/docs/sync"] = `<html><body><main><p>Beta</p>${(pageShows.get("/docs/sync") ?? []).map((shows) => `<p>${escapeHtml(shows)}</p>`).join("")}${[...(fragmentShows.get("/docs/sync") ?? new Map())].map(([fragment, showsList]) => `<section id="${fragment}"><h2>${fragment}</h2>${showsList.map((shows) => `<p>${escapeHtml(shows)}</p>`).join("")}</section>`).join("")}</main></body></html>`;

  const failures = checkCapabilityCoverage({
    released,
    decisions: reviewedDecisions,
    facts,
    pages,
    productEntries,
  });
  assert.deepEqual(failures, []);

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

test("a version printout passes only for the released version", () => {
  const capabilities = [{ id: "cli.scan", interface: "cli", name: "ledgerful scan", status: "available" }];
  assert.equal(resolveCommand("ledgerful 0.2.25 (f9ae8007a756)", capabilities, "v0.2.25").ok, true);
  assert.equal(resolveCommand("ledgerful 0.2.24 (f03a71ad8c9a)", capabilities, "v0.2.25").ok, false);
  assert.equal(resolveCommand("ledgerful 0.2.25", capabilities).ok, false);
});
