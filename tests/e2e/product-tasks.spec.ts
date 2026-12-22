import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "./fixtures";
import { docTopics } from "../../src/lib/content/docs";
import { mcpTools } from "../../src/lib/content/docs-pages";
import { featureStates } from "../../src/lib/content/features";
import { pillars } from "../../src/lib/content/pillars";
import { matrixGroups } from "../../src/lib/content/pricing";
import { indexableRoutes } from "../../src/lib/content/routes";
import { pillarSentences, productGroups } from "../../src/lib/content/product-tasks";
import { trustDataFlows } from "../../src/lib/content/trust";

const groupOrder = ["explore", "understand", "review", "verify", "remember", "integrate"];

// Track 0679 inventory rows. 58 rows are in scope: 31 with disposition "guide" and 27 routed to
// this track. Each row has exactly one of three outcomes below. These lists are a hand-maintained
// copy of 0679 coverage-baseline.json, which is not in this repository. Nothing in this file can
// detect a wrong or missing row in the copy; the coordinator compares it with the hub file
// (plan 4.1). Test 4 only checks the copy's internal consistency.

// Outcome 1: carried by an entry (20 guide rows).
const entryIds = [
  "cli.scan",
  "cli.index",
  "cli.baseline.create",
  "cli.baseline.compare",
  "cli.architecture.check",
  "cli.architecture.propose",
  "cli.web.start",
  "cli.web.stop",
  "cli.web.status",
  "cli.change-evidence.prepare",
  "cli.change-evidence.attest-baseline",
  "dashboard.ledger",
  "cli.verify",
  "cli.policy.check",
  "cli.demo",
  "cli.ledger.export-public",
  "cli.export.evidence",
  "cli.mcp",
  "integration.mcp-wrapper",
  "integration.github-action",
];

// Outcome 2: reached through the page's install and first-commands links.
const installPathIds = [
  "cli.init",
  "cli.doctor",
  "integration.github-release",
  "integration.homebrew",
  "integration.scoop",
  "integration.winget",
];

// Outcome 3: held (32 rows). 27 are routed to this track with an unresolved public claim status;
// 5 are guide rows held pending a separate command-level review.
const held: Record<string, { reason: string; ids: string[] }> = {
  graph: {
    reason:
      "No runtime witness of graph export or path queries. The released dashboard Graph view requests /api/graph while the Engine mounts /api/knowledge-graph; the paired Engine merge and release are open.",
    ids: [
      "cli.graph.export",
      "cli.graph.path",
      "cli-mode.graph.export.cypher",
      "cli-mode.graph.export.graphml",
      "dashboard.graph",
    ],
  },
  federation: {
    reason: "Federation file and trust prerequisites are unverified; read-only status is not separated from export and scan.",
    ids: ["cli.federate.export", "cli.federate.scan", "cli.federate.status"],
  },
  "dependency-evidence": {
    reason:
      "The dependency guide shows the flag in an example, but the 0679 inventory leaves its public claim unresolved. The page names plain ledgerful index only.",
    ids: ["cli-mode.index.dependency-evidence"],
  },
  "team-sync-status": {
    reason:
      "Local team sync carries the owner's Beta label on the public site (ledgerful-team-sync-label A). These command rows stay held in a separate command-level review. The released CLI help labels sync Available - opt-in shared-folder v1, and the product entry lists no commands.",
    ids: ["cli.sync.init", "cli.sync.run", "cli.sync.status", "cli.sync.verify", "cli.sync.log"],
  },
  "index-modes": {
    reason: "Prerequisites and a usable example are unconfirmed, for example --docs needs a nonempty [docs].include list.",
    ids: [
      "cli-mode.index.docs",
      "cli-mode.index.contracts",
      "cli-mode.index.scip",
      "cli-mode.index.auto-scip",
      "cli-mode.index.graph",
    ],
  },
  "routes-and-symbols": {
    reason: "Route, language and index coverage are unverified.",
    ids: ["cli-mode.endpoints.changed", "cli-mode.endpoints.include-fixtures", "cli-mode.symbols.path"],
  },
  "data-models": {
    reason: "Extraction coverage is unverified; released help says SQL migrations are not extracted.",
    ids: ["cli.data-models.list", "cli.data-models.impact"],
  },
  "dashboard-hotspots": {
    reason: "Data and configuration gates of the embedded view are unconfirmed under the released build.",
    ids: ["dashboard.hotspots"],
  },
  "hotspots-commands": {
    reason: "Released help names the commands; no guide or example exists and prerequisites are unconfirmed.",
    ids: ["cli.hotspots.budget", "cli.hotspots.explain", "cli.hotspots.trend"],
  },
  "baseline-inspection": {
    reason: "Released help names the commands; no guide or example exists.",
    ids: ["cli.baseline.list", "cli.baseline.show"],
  },
  dependencies: {
    reason: "Released help names the commands; no guide exists and the default source is Cargo files only.",
    ids: ["cli.dependencies.list", "cli.dependencies.audit"],
  },
};

// Local team sync carries the owner's Beta label (ledgerful-team-sync-label A).
const betaTopics: Record<string, "beta"> = { "Local team sync": "beta" };

const entries = productGroups.flatMap((group) => group.entries);

test("0680 task groups are well formed and in order", () => {
  expect(productGroups.map((group) => group.id)).toEqual(groupOrder);
  const entryNames = entries.map((entry) => entry.id);
  expect(new Set(entryNames).size).toBe(entryNames.length);
  for (const name of entryNames) expect(groupOrder, `entry id ${name} collides with a group id`).not.toContain(name);
  for (const group of productGroups) {
    expect(group.label.length, group.id).toBeGreaterThan(0);
    expect(group.question.length, group.id).toBeGreaterThan(0);
    expect(group.intro.basis.length, `${group.id} intro needs a basis`).toBeGreaterThan(0);
    expect(group.entries.length, `${group.id} has fewer than two entries`).toBeGreaterThanOrEqual(2);
  }
  for (const entry of entries) {
    expect(entry.task.length, entry.id).toBeGreaterThan(0);
    expect(entry.links.length, `${entry.id} has no onward link`).toBeGreaterThan(0);
    if (entry.note) expect(entry.note.basis.length, `${entry.id} note needs a basis`).toBeGreaterThan(0);
  }
});

test("0680 every onward link is a published route with its fragment", async ({ request }) => {
  const groupIds = new Set<string>(groupOrder);
  const hrefs = new Set<string>();
  for (const entry of entries) for (const link of entry.links) hrefs.add(link.href);
  for (const href of hrefs) {
    if (href.startsWith("#")) {
      expect(groupIds.has(href.slice(1)), `${href} is not a group anchor`).toBe(true);
      continue;
    }
    const [route, fragment] = href.split("#");
    expect((indexableRoutes as readonly string[]).includes(route), `${route} is not in indexableRoutes`).toBe(true);
    expect(route).not.toBe("/product");
    const response = await request.get(route);
    expect(response.status(), href).toBe(200);
    if (fragment) expect(await response.text(), `${href} has no element with that id`).toContain(`id="${fragment}"`);
  }
});

test("0680 every source resolves and every entry points at its own guide", () => {
  for (const entry of entries) {
    const topic = docTopics.find((candidate) => candidate.title === entry.topic);
    expect(topic, `${entry.id}: missing docs topic ${entry.topic}`).toBeDefined();
    expect(topic?.href, `${entry.id}: topic has no guide`).toBeDefined();
    expect(topic?.maturity, `${entry.id}: unexpected maturity for ${entry.topic}`).toBe(betaTopics[entry.topic] ?? "available");
    const linkedRoutes = entry.links.map((link) => link.href.split("#")[0]);
    expect(linkedRoutes, `${entry.id} does not link its topic guide`).toContain(topic?.href);

    const source = entry.summary;
    if (source.kind === "topic") {
      expect(docTopics.some((candidate) => candidate.title === source.title), `${entry.id}: topic ${source.title}`).toBe(true);
    } else if (source.kind === "tool") {
      expect(mcpTools.some((tool) => tool.name === source.name), `${entry.id}: tool ${source.name}`).toBe(true);
    } else if (source.kind === "text") {
      expect(source.text.trim().length, `${entry.id}: text summary is empty`).toBeGreaterThan(0);
    } else {
      const pillar = pillars.find((candidate) => candidate.id === source.id);
      expect(pillar, `${entry.id}: pillar ${source.id}`).toBeDefined();
      const sentences = pillarSentences(pillar?.description ?? "");
      expect(source.sentence ?? 0, `${entry.id}: sentence index`).toBeLessThan(sentences.length);
    }
  }

  const searchEntry = entries.find((entry) => entry.id === "search-index");
  expect(searchEntry?.summary).toEqual({
    kind: "text",
    text: "Find code and text in the indexed repository by name, words or pattern. Add --auto-index to refresh a stale index first.",
  });
  const searchTool = mcpTools.find((tool) => tool.name === "search");
  expect(searchTool?.description).toBe(
    "Find code and text in the indexed repository by name, words or pattern. Refreshes a stale local index first.",
  );
});

test("0680 Local team sync shared statuses stay Beta", () => {
  expect(docTopics.find((topic) => topic.title === "Local team sync")?.maturity).toBe("beta");
  expect(featureStates.find((feature) => feature.name === "Local team sync foundation")?.maturity).toBe(
    "beta",
  );
  const syncRow = matrixGroups
    .flatMap((group) => group.rows)
    .find((row) => row.feature === "Local team sync (opt-in)");
  expect(syncRow?.cells.map((cell) => cell?.maturity)).toEqual(["beta", "beta", "beta", "beta"]);
  expect(syncRow?.cells.map((cell) => cell?.deployment)).toEqual([
    "runs-locally",
    "runs-locally",
    "runs-locally",
    "runs-locally",
  ]);
  expect(trustDataFlows.find((flow) => flow.title === "Local sync (dir://)")?.maturity).toBe("beta");
});

test("0680 Local team sync renders Beta on product, docs, security, and editions", async ({
  page,
}) => {
  const expected = "Beta · Runs locally";

  await page.goto("/product");
  await expect(page.locator("#team-sync .status-pill")).toHaveText(expected);

  await page.goto("/docs");
  const docsCard = page.locator("a.doc-card-link").filter({
    has: page.getByRole("heading", { level: 3, name: "Local team sync", exact: true }),
  });
  await expect(docsCard).toHaveCount(1);
  await expect(docsCard.locator(".status-pill")).toHaveText(expected);

  await page.goto("/docs/sync");
  await expect(page.locator(".page-hero .status-pill")).toHaveText(expected);

  await page.goto("/docs/security");
  const flow = page.locator("#data-flow article").filter({
    has: page.getByRole("heading", { level: 3, name: "Local sync (dir://)", exact: true }),
  });
  await expect(flow).toHaveCount(1);
  await expect(flow.locator(".status-pill")).toHaveText(expected);

  await page.goto("/editions");
  const row = page.getByRole("row").filter({
    has: page.getByRole("rowheader", { name: "Local team sync (opt-in)", exact: true }),
  });
  await expect(row).toHaveCount(1);
  await expect(row.locator("td .status-pill")).toHaveCount(4);
  await expect(row.locator("td .status-pill")).toHaveText([expected, expected, expected, expected]);
  const item = page.locator(".available-today-list li").filter({
    hasText: "Local team sync foundation",
  });
  await expect(item).toHaveCount(1);
  await expect(item.locator(".status-pill")).toHaveText(expected);
});

test("0680 the outcome record is internally consistent (a record check, not an evidence check)", () => {
  const carried = entries.flatMap((entry) => entry.capabilityIds);
  expect(new Set(carried).size, "a row appears in two entries").toBe(carried.length);
  expect([...carried].sort(), "an entry names a row with no recorded outcome, or the reverse").toEqual([...entryIds].sort());

  const heldIds = Object.values(held).flatMap((group) => group.ids);
  for (const [name, group] of Object.entries(held)) expect(group.reason.length, name).toBeGreaterThan(0);
  expect(entryIds).toHaveLength(20);
  expect(installPathIds).toHaveLength(6);
  expect(heldIds).toHaveLength(32);

  const all = [...carried, ...installPathIds, ...heldIds];
  expect(all).toHaveLength(58);
  expect(new Set(all).size, "a row has two outcomes").toBe(58);
});

test("0680 every command appears on a guide the same entry links, and concrete commands have their inventory row", async ({ request }) => {
  const decodeEntities = (text: string) =>
    text
      .replace(/&quot;/g, '"')
      .replace(/&#x27;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&");
  const visibleText = (html: string) =>
    decodeEntities(
      html
        .replace(/<script[\s\S]*?<\/script>/g, "")
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/<[^>]+>/g, ""),
    ).replace(/\s+/g, " ");
  const placeholderCommands = new Set([
    "ledgerful search <name>",
    'ledgerful search --regex "<pattern>"',
    'ledgerful ledger search "<words>"',
  ]);
  for (const entry of entries) {
    if (entry.commands.length === 0) continue;
    const routes = [...new Set(entry.links.map((link) => link.href.split("#")[0]).filter((href) => href.startsWith("/")))];
    const texts = await Promise.all(routes.map(async (route) => visibleText(await (await request.get(route)).text())));
    for (const command of entry.commands) {
      const pattern = new RegExp(`${command}(?![\\w-])`);
      expect(texts.some((text) => pattern.test(text)), `${entry.id}: "${command}" is not on ${routes.join(" or ")}`).toBe(true);
      // These placeholder forms document a family of invocations and have no
      // 0679 inventory row. Do not invent capability ids for them.
      if (placeholderCommands.has(command)) continue;
      const row = `cli.${command.split(" ").slice(1).join(".")}`;
      expect(entry.capabilityIds, `${entry.id}: ${command} has no inventory row ${row}`).toContain(row);
    }
  }
});

test("0680 task copy makes no future promise, release number or inventory id", () => {
  const strings: string[] = [];
  for (const group of productGroups) {
    strings.push(group.label, group.question, group.intro.text);
    for (const entry of group.entries) {
      strings.push(entry.task, ...entry.commands, ...entry.links.map((link) => link.label));
      if (entry.summary.kind === "text") strings.push(entry.summary.text);
      if (entry.note) strings.push(entry.note.text);
    }
  }
  for (const text of strings) {
    expect(text, text).not.toMatch(/\b(soon|upcoming|roadmap|planned|will be|coming)\b/i);
    expect(text, text).not.toMatch(/\b(cli|cli-mode|dashboard|integration|api)\.[a-z][a-z0-9-]*/);
    expect(text, text).not.toMatch(/\b\d+\.\d+\.\d+\b/);
    expect(text, text).not.toMatch(/immutable/i);
  }
  const source = readFileSync(path.join(process.cwd(), "src/lib/content/product-tasks.ts"), "utf8");
  expect(source).not.toMatch(/\b\d+\.\d+\.\d+\b/);
  expect(source).not.toMatch(/immutable/i);
});
