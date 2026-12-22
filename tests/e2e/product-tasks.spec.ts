import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "./fixtures";
import { expectedSearchToolDescription } from "./search-tool";
import { docTopics } from "../../src/lib/content/docs";
import { mcpTools } from "../../src/lib/content/docs-pages";
import { featureStates } from "../../src/lib/content/features";
import { pillars } from "../../src/lib/content/pillars";
import { matrixGroups } from "../../src/lib/content/pricing";
import { indexableRoutes } from "../../src/lib/content/routes";
import { pillarSentences, productGroups } from "../../src/lib/content/product-tasks";
import { trustDataFlows } from "../../src/lib/content/trust";

const groupOrder = ["explore", "understand", "review", "verify", "remember", "integrate"];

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
  // The CLI entry names the refresh flag as the release has it.
  const { capabilities } = JSON.parse(
    readFileSync(path.join(process.cwd(), "scripts/data/released-capabilities.json"), "utf8"),
  ) as { capabilities: { id: string; interface: string; name: string; status: string }[] };
  const refresh = capabilities.find((capability) => capability.id === "cli-mode.search.auto-index");
  const flag = refresh?.name.match(/--[a-z-]+/)?.[0];
  expect(flag).toBeDefined();
  const summary = searchEntry?.summary;
  expect(summary?.kind === "text" ? summary.text : "").toContain(` Add ${flag} to refresh a stale index first.`);
  const searchTool = mcpTools.find((tool) => tool.name === "search");
  expect(searchTool?.description).toBe(expectedSearchToolDescription(capabilities));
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
