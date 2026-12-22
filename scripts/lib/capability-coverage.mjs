// capability-coverage.mjs
//
// Pure checks that connect the released capability snapshot
// (scripts/data/released-capabilities.json) with the website coverage
// decisions (scripts/data/capability-decisions.json), the built HTML pages and
// the product task entries. Everything takes data directly so the tests need
// no build output, no network and no engine checkout.

import { parse } from "parse5";

// `desc` is the description inside an SVG drawing, which is not shown.
const SKIPPED_TAGS = new Set(["head", "script", "style", "template", "noscript", "desc"]);
const BLOCK_TAGS = new Set([
  "html",
  "body",
  "main",
  "header",
  "footer",
  "nav",
  "aside",
  "section",
  "article",
  "div",
  "p",
  "blockquote",
  "pre",
  "figure",
  "figcaption",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "table",
  "caption",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "td",
  "th",
  "form",
  "fieldset",
  "legend",
  "details",
  "summary",
  "address",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
]);
const HEADING_RE = /^h([1-6])$/;
const STATUSES = new Set(["available", "beta", "gated"]);
const DECISION_KINDS = new Set(["product", "guide", "reference", "deferred", "excluded"]);
const DECISION_EXTRA_KEYS = Object.freeze({
  product: ["shows", "page", "source"],
  guide: ["shows", "page", "source"],
  reference: ["shows", "page", "source"],
  deferred: ["reason", "reconsider"],
  excluded: ["reason"],
});
const DECISION_COMMON_KEYS = ["id", "decision", "owner", "reviewed"];
const CAPABILITY_KEYS = new Set(["id", "interface", "name", "status", "aliases"]);
const COVERING_DECISIONS = new Set(["product", "guide", "reference"]);

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function nonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function collapseText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function normalizeRoute(route) {
  let value = String(route ?? "").trim();
  if (!value) return "/";
  if (!value.startsWith("/")) value = `/${value}`;
  const withoutTrailingSlash = value.replace(/\/+$/, "");
  return withoutTrailingSlash || "/";
}

function attributesOf(node) {
  const map = new Map();
  for (const attribute of node.attrs ?? []) {
    map.set(String(attribute.name).toLowerCase(), attribute.value ?? "");
  }
  return map;
}

function isHiddenElement(tagName, attributes) {
  if (SKIPPED_TAGS.has(tagName)) return true;
  if (attributes.has("hidden")) return true;
  if (tagName === "dialog" && !attributes.has("open")) return true;
  if (attributes.has("popover")) return true;
  if (/(?:^|\s)sr-only(?:\s|$)/.test(attributes.get("class") ?? "")) return true;
  if (/(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(attributes.get("style") ?? "")) {
    return true;
  }
  const ariaHidden = attributes.get("aria-hidden");
  return typeof ariaHidden === "string" && ariaHidden.trim().toLowerCase() === "true";
}

function tokensToText(tokens, start, end) {
  let text = "";
  for (let index = start; index < end; index += 1) {
    const token = tokens[index];
    if (token.type === "text") text += token.value;
    else if (token.type === "space") text += " ";
  }
  return text;
}

function rawVisibleText(node) {
  let text = "";
  function visit(current) {
    if (current.nodeName === "#text") {
      text += current.value;
      return;
    }
    if (current.nodeName === "#comment") return;
    if (!current.tagName) {
      for (const child of current.childNodes ?? []) visit(child);
      return;
    }
    const tag = current.tagName.toLowerCase();
    const attributes = attributesOf(current);
    if (isHiddenElement(tag, attributes)) return;
    if (tag === "br") {
      text += "\n";
      return;
    }
    for (const child of current.childNodes ?? []) visit(child);
  }
  visit(node);
  return text;
}

/**
 * Parse one HTML document and return the visible text slices the coverage
 * check needs:
 *   - sections: element id -> section text (menus in a navigation landmark do not count)
 *   - mainText: visible text of the first <main>
 *   - codeLines: trimmed, distinct lines inside visible <code>/<pre>; a `ledgerful`
 *     command split over lines is one line
 *   - tablesBySection: element id -> tables inside that same section (array of rows of cell text)
 *   - tableLabelsBySection: element id -> the aria-label of each of those tables, in the same order
 *
 * Hidden means the HTML says so: `hidden`, `aria-hidden`, a closed dialog, a
 * popover, `sr-only` or an inline style. Other stylesheet rules are not evaluated.
 */
export function extractPageSections(html) {
  const document = parse(String(html ?? ""));
  const tokens = [];
  const info = new Map();
  const parentMap = new Map();
  const visibleTables = [];
  const codeNodes = [];
  let mainNode = null;

  function walk(node, parent, inNav) {
    if (node.nodeName === "#text") {
      if (!inNav) tokens.push({ type: "text", value: node.value });
      return;
    }
    if (node.nodeName === "#comment") return;
    if (!node.tagName) {
      for (const child of node.childNodes ?? []) walk(child, parent, inNav);
      return;
    }
    const tag = node.tagName.toLowerCase();
    const attributes = attributesOf(node);
    if (isHiddenElement(tag, attributes)) return;
    const role = (attributes.get("role") ?? "").trim().toLowerCase();
    const nextInNav = inNav || tag === "nav" || role === "navigation";
    if (tag === "br") {
      tokens.push({ type: "space" });
      return;
    }
    const openIndex = tokens.length;
    const headingMatch = HEADING_RE.exec(tag);
    const level = headingMatch ? Number(headingMatch[1]) : 0;
    tokens.push({ type: "open", tag, level, node });
    if (BLOCK_TAGS.has(tag)) tokens.push({ type: "space" });
    info.set(node, { openIndex, closeIndex: -1, tag, level, attrs: attributes });
    parentMap.set(node, parent);
    if (tag === "main" && !mainNode) mainNode = node;
    if (tag === "code" || tag === "pre") codeNodes.push(node);
    if (tag === "table") visibleTables.push({ node, openIndex });
    for (const child of node.childNodes ?? []) walk(child, node, nextInNav);
    if (BLOCK_TAGS.has(tag)) tokens.push({ type: "space" });
    info.get(node).closeIndex = tokens.length;
    tokens.push({ type: "close", tag, level, node });
  }

  for (const child of document.childNodes ?? []) walk(child, null, false);

  function headingEnd(openIndex, level) {
    for (let index = openIndex + 1; index < tokens.length; index += 1) {
      const token = tokens[index];
      if (token.type === "open" && token.level > 0 && token.level <= level) return index;
      if (token.type === "close" && token.tag === "main") return index;
    }
    return tokens.length;
  }

  function containingHeading(node) {
    let current = parentMap.get(node) ?? null;
    while (current) {
      const entry = info.get(current);
      if (entry && entry.level > 0) return current;
      current = parentMap.get(current) ?? null;
    }
    return null;
  }

  /** The tokens that belong to the section an element with an id names. */
  function sectionRangeFor(node) {
    const entry = info.get(node);
    const own = [entry.openIndex + 1, entry.closeIndex];
    if (entry.level > 0) return [own[0], headingEnd(entry.openIndex, entry.level)];
    if (entry.tag !== "a" || collapseText(tokensToText(tokens, ...own)) !== "") return own;
    // An empty anchor names the heading around it, or else the next one.
    const heading = containingHeading(node);
    if (heading) {
      const { openIndex, level } = info.get(heading);
      return [openIndex + 1, headingEnd(openIndex, level)];
    }
    for (let index = entry.openIndex + 1; index < tokens.length; index += 1) {
      const token = tokens[index];
      if (token.type === "open" && token.level > 0) return [own[0], headingEnd(index, token.level)];
    }
    return own;
  }

  const sections = {};
  const ranges = {};
  function collectIds(node, hidden) {
    if (!node) return;
    if (!node.tagName) {
      for (const child of node.childNodes ?? []) collectIds(child, hidden);
      return;
    }
    const tag = node.tagName.toLowerCase();
    if (tag === "head") return;
    const attributes = attributesOf(node);
    const ownHidden = hidden || isHiddenElement(tag, attributes);
    const id = attributes.get("id");
    if (typeof id === "string" && id.length > 0) {
      const range = ownHidden || !info.has(node) ? null : sectionRangeFor(node);
      sections[id] = range ? collapseText(tokensToText(tokens, ...range)) : "";
      // The table itself may carry the id.
      if (range) ranges[id] = [range, [info.get(node).openIndex, info.get(node).closeIndex]];
    }
    if (SKIPPED_TAGS.has(tag)) return;
    for (const child of node.childNodes ?? []) collectIds(child, ownHidden);
  }
  for (const child of document.childNodes ?? []) collectIds(child, false);

  const mainText =
    mainNode && info.has(mainNode)
      ? collapseText(
          tokensToText(
            tokens,
            info.get(mainNode).openIndex + 1,
            info.get(mainNode).closeIndex,
          ),
        )
      : "";

  const codeLines = [];
  const seenLines = new Set();
  for (const node of codeNodes) {
    const raw = rawVisibleText(node);
    for (const line of joinContinuedLines(raw.split(/\r?\n/))) {
      if (line && !seenLines.has(line)) {
        seenLines.add(line);
        codeLines.push(line);
      }
    }
  }

  const tablesBySection = {};
  const tableLabelsBySection = {};
  for (const { node, openIndex } of visibleTables) {
    const sectionIds = Object.keys(ranges).filter((id) =>
      ranges[id].some(([start, end]) => start <= openIndex && openIndex < end),
    );
    if (sectionIds.length === 0) continue;
    const rows = [];
    function visitTable(current, inThead) {
      for (const child of current.childNodes ?? []) {
        if (!child.tagName) {
          visitTable(child, inThead);
          continue;
        }
        const tag = child.tagName.toLowerCase();
        if (tag === "table") continue;
        if (tag === "thead") {
          visitTable(child, true);
          continue;
        }
        if (tag === "tr") {
          if (inThead || !info.has(child)) continue;
          const cells = [];
          const cellElements = [];
          for (const cell of child.childNodes ?? []) {
            if (!cell.tagName) continue;
            const cellTag = cell.tagName.toLowerCase();
            if (cellTag !== "td" && cellTag !== "th") continue;
            cellElements.push(cell);
            const cellInfo = info.get(cell);
            cells.push(
              cellInfo
                ? collapseText(
                    tokensToText(tokens, cellInfo.openIndex + 1, cellInfo.closeIndex),
                  )
                : "",
            );
          }
          const columnHeaderRow =
            cellElements.length > 0 &&
            cellElements.every(
              (cell) =>
                cell.tagName.toLowerCase() === "th" &&
                String(attributesOf(cell).get("scope") ?? "").toLowerCase() === "col",
            );
          if (!columnHeaderRow && cells.length > 0) rows.push(cells);
          continue;
        }
        visitTable(child, inThead);
      }
    }
    visitTable(node, false);
    for (const id of sectionIds) {
      if (!Object.hasOwn(tablesBySection, id)) {
        tablesBySection[id] = [];
        tableLabelsBySection[id] = [];
      }
      tablesBySection[id].push(rows);
      tableLabelsBySection[id].push(attributesOf(node).get("aria-label") ?? "");
    }
  }

  return { sections, mainText, codeLines, tablesBySection, tableLabelsBySection };
}

/**
 * Trim each line and join a `ledgerful` command that ends in `\` or a backtick,
 * after a blank, with the line that continues it. Other lines stay apart, so
 * that another program's arguments cannot swallow a command.
 */
function joinContinuedLines(rawLines) {
  const lines = [];
  let pending = null;
  for (const rawLine of rawLines) {
    const line = pending === null ? rawLine.trim() : `${pending} ${rawLine.trim()}`.trim();
    const statement = splitStatements(line).at(-1) ?? "";
    if (/\s[\\`]$/.test(line) && /\s[\\`]$/.test(statement) && resolveCommand(statement, []).checked) {
      pending = line.slice(0, -1).trimEnd();
    } else {
      lines.push(line);
      pending = null;
    }
  }
  if (pending !== null) lines.push(pending);
  return lines;
}

function commandPathFromName(value, { requireFull = false } = {}) {
  if (typeof value !== "string") return null;
  const tokens = value.trim().replace(/\s+/g, " ").split(" ");
  if (tokens[0] !== "ledgerful") return null;
  if (requireFull) {
    return tokens.length >= 2 && tokens.every((token) => /^[a-z0-9][a-z0-9_-]*$/.test(token))
      ? tokens.join(" ")
      : null;
  }
  const path = [tokens[0]];
  for (let index = 1; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.startsWith("-")) break;
    if (/^[a-z0-9][a-z0-9_-]*$/.test(token)) path.push(token);
    else break;
  }
  return path.length > 1 ? path.join(" ") : null;
}

function buildCommandIndex(capabilities) {
  const paths = new Set();
  for (const capability of capabilities ?? []) {
    if (!isObject(capability)) continue;
    if (capability.interface !== "cli" && capability.interface !== "cli-mode") continue;
    const path = commandPathFromName(capability.name);
    if (path) paths.add(path);
    for (const alias of Array.isArray(capability.aliases) ? capability.aliases : []) {
      const aliasPath = commandPathFromName(alias, { requireFull: true });
      if (aliasPath) paths.add(aliasPath);
    }
  }
  const pathTokens = [...paths].map((path) => ({ path, tokens: path.split(" ") }));
  const withSubcommands = new Set();
  for (const { tokens } of pathTokens) {
    for (let length = 1; length < tokens.length; length += 1) {
      withSubcommands.add(tokens.slice(0, length).join(" "));
    }
  }
  return { paths, pathTokens, withSubcommands };
}

/**
 * Split a line of shell text at `;`, `|`, `&&` and `||`, outside quotes. A `#`
 * that starts a word outside quotes begins a comment, which is left out.
 */
export function splitStatements(text) {
  const statements = [];
  let current = "";
  let quote = null;
  for (const character of String(text ?? "")) {
    if (quote) {
      if (character === quote) quote = null;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === "#" && (current === "" || /\s$/.test(current))) {
      break;
    } else if (character === ";" || character === "|" || character === "&") {
      statements.push(current);
      current = "";
      continue;
    }
    current += character;
  }
  statements.push(current);
  return statements.map((statement) => statement.trim()).filter(Boolean);
}

/** The long flags in a capability name or a promised text. */
function longFlags(value) {
  return new Set(String(value ?? "").match(/(?<![\w-])--[a-z][a-z0-9-]*/g) ?? []);
}

/** The command that a capability name shows, without a condition such as `(Go tests)`. */
function commandOf(name) {
  return String(name ?? "").replace(/\s*\(.*$/, "");
}

/** One pattern for each flag of a command, with its value when it has one. */
function flagPatterns(command) {
  const tokens = command.split(/\s+/);
  return tokens.flatMap((token, position) => {
    if (!token.startsWith("--")) return [];
    const value = tokens[position + 1];
    const literal = value?.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const tail = value && !value.startsWith("-") ? `(?:=|\\s+)["']?${literal}` : "";
    return [new RegExp(`(?<![\\w-])${token}${tail}(?![\\w-])`)];
  });
}

/**
 * Resolve one line of text against the released capabilities. A checked line
 * starts with `ledgerful` or `ledgerful.exe` (the latter in any case), either
 * one also after `./` or `.\`, and a blank, optionally after a `$`, PowerShell
 * or `C:\...>` prompt or an opening parenthesis. A line without a prompt and with three or more wide gaps is a row of another tool's
 * table. Flags alone pass; otherwise the command path is matched longest
 * first, and a nested word after a command that has subcommands must exist.
 */
export function resolveCommand(text, capabilities, release = {}) {
  const line = String(text ?? "").trim();
  const stripped = line
    .replace(/^(?:\$|PS(?: [^>]*)?>)[ \t]+/, "")
    .replace(/^[A-Za-z]:\\[^>]*>[ \t]*/, "")
    .replace(/^\([ \t]*(?=(?:\.[\\/])?ledgerful)/i, "")
    .replace(/^(?:\.[\\/])?ledgerful\.exe(?=[ \t])/i, "ledgerful")
    .replace(/^\.[\\/]ledgerful(?=[ \t])/, "ledgerful");
  const tableRow = stripped === line && /^ledgerful {2,}\S/.test(line) && line.match(/ {2,}/g).length >= 3;
  if (tableRow || !/^ledgerful[ \t]+\S/.test(stripped)) {
    return { line, checked: false, ok: true, matched: null, missing: null };
  }
  const index = buildCommandIndex(capabilities);
  // `scan>out.txt` and `scan)` are the command `scan`; `<name>` and `(abc)` stay.
  const rest = stripped
    .split(/\s+/)
    .slice(1)
    .map((token) => token.replace(/^([^"'<>]+)[<>].*$/, "$1").replace(/^([^"'()]+)\)+$/, "$1"));
  // A version printout, such as `ledgerful <version> (<commit>)`, is output, not
  // a command. For the current release its commit must match. An older one is a
  // dated capture: check-capture-hygiene decides where an old version may stand.
  if (/^v?\d+\.\d+\.\d+$/.test(rest[0])) {
    const current = rest[0].replace(/^v/, "") === String(release.engineTag ?? "").replace(/^v/, "");
    const commit = /^\(([0-9a-f]+)\)$/.exec(rest[1] ?? "")?.[1];
    const ok = !current || !commit || String(release.engineCommit ?? "").startsWith(commit);
    return { line, checked: true, ok, matched: ok ? "ledgerful" : null, missing: null };
  }
  if (rest[0].startsWith("-")) {
    return { line, checked: true, ok: true, matched: "ledgerful", missing: null };
  }
  const lineTokens = ["ledgerful", ...rest];
  let matched = null;
  for (const candidate of index.pathTokens) {
    if (candidate.tokens.length > lineTokens.length) continue;
    let same = true;
    for (let position = 0; position < candidate.tokens.length; position += 1) {
      if (candidate.tokens[position] !== lineTokens[position]) {
        same = false;
        break;
      }
    }
    if (same && (!matched || candidate.tokens.length > matched.tokens.length)) {
      matched = candidate;
    }
  }
  if (!matched) {
    return { line, checked: true, ok: false, matched: null, missing: null };
  }
  if (index.withSubcommands.has(matched.path)) {
    const next = lineTokens[matched.tokens.length];
    if (next !== undefined && /^[a-z][a-z0-9-]*$/.test(next)) {
      const candidate = `${matched.path} ${next}`;
      if (!index.paths.has(candidate)) {
        return { line, checked: true, ok: false, matched: matched.path, missing: candidate };
      }
    }
  }
  return { line, checked: true, ok: true, matched: matched.path, missing: null };
}

/** What a reviewer decided about: every fact of a capability except its id. */
export function capabilityLabel(capability) {
  const names = [capability.name, ...(Array.isArray(capability.aliases) ? capability.aliases : [])];
  return `${capability.interface}: ${names.join(", ")} (${capability.status})`;
}

function isValidReviewed(reviewed) {
  if (!isObject(reviewed)) return false;
  if (!nonEmptyString(reviewed.by)) return false;
  if (typeof reviewed.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(reviewed.date)) {
    return false;
  }
  const date = new Date(`${reviewed.date}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === reviewed.date;
}

function formatPinValue(value) {
  if (value === null || value === undefined || value === "") return "(missing)";
  return String(value);
}

function pinFailure(snapshotValue, siteValue) {
  return `capability snapshot is for ${formatPinValue(snapshotValue)}, but the site says ${formatPinValue(siteValue)}. Compare the release and refresh both files.`;
}

function normalizeFacts(facts) {
  const value = isObject(facts) ? facts : {};
  const launchFacts = isObject(value.launchTruth) ? value.launchTruth.facts : null;
  const capture = isObject(value.invoiceCapture) ? value.invoiceCapture.release : null;
  let actionPins;
  if (Array.isArray(value.actionPins)) actionPins = value.actionPins;
  else if (value.actionPins !== undefined) actionPins = [value.actionPins];
  else if (value.actionCommit !== undefined) actionPins = [value.actionCommit];
  else actionPins = [];
  return {
    engineTag: value.engineTag ?? launchFacts?.release?.tag ?? null,
    mcpPackageVersion:
      value.mcpPackageVersion ?? launchFacts?.mcpPackage?.version ?? null,
    mcpEngineTag: value.mcpEngineTag ?? launchFacts?.mcpPackage?.engineTag ?? null,
    actionPins,
    capturedReleaseTag: value.capturedReleaseTag ?? capture?.tag ?? null,
    engineCommit: value.engineCommit ?? capture?.commit ?? null,
    frontendCommit: value.frontendCommit ?? capture?.frontend ?? null,
  };
}

function splitPage(page) {
  const hashIndex = page.indexOf("#");
  if (hashIndex < 0) return { route: normalizeRoute(page), fragment: null };
  return {
    route: normalizeRoute(page.slice(0, hashIndex)),
    fragment: page.slice(hashIndex + 1),
  };
}

/**
 * Check capability coverage. Returns a sorted array of failure strings.
 * The input objects are only read, never mutated.
 */
export function checkCapabilityCoverage({
  released,
  decisions,
  facts,
  pages,
  productEntries = [],
}) {
  const failures = [];
  const fail = (message) => failures.push(message);
  const site = normalizeFacts(facts);
  const release = isObject(released?.release) ? released.release : {};
  const capabilities = Array.isArray(released?.capabilities) ? released.capabilities : [];
  const decisionList = Array.isArray(decisions?.decisions) ? decisions.decisions : [];

  // Pins.
  failIfPin(release.engineTag, site.engineTag);
  failIfPin(release.mcpPackageVersion, site.mcpPackageVersion);
  failIfPin(release.mcpEngineTag, site.mcpEngineTag);
  failIfPin(decisions?.engineTag, site.engineTag);
  if (site.actionPins.length === 0) {
    fail(pinFailure(release.actionCommit, null));
  } else {
    for (const pin of site.actionPins) failIfPin(release.actionCommit, pin);
  }
  for (const key of ["engineCommit", "frontendCommit", "actionCommit"]) {
    if (!/^[0-9a-f]{40}$/.test(String(release[key] ?? ""))) {
      fail(`capability snapshot: ${key} must be a full commit.`);
    }
  }
  if (site.capturedReleaseTag === release.engineTag) {
    failIfPin(release.engineCommit, site.engineCommit);
    failIfPin(release.frontendCommit, site.frontendCommit);
  } else if (nonEmptyString(site.engineCommit) && release.engineCommit === site.engineCommit) {
    fail(
      `capability snapshot is for ${release.engineTag}, but its engineCommit is the one of ${site.capturedReleaseTag}. Take the commits from the new release.`,
    );
  }

  function failIfPin(snapshotValue, siteValue) {
    if (String(snapshotValue ?? "") !== String(siteValue ?? "")) {
      fail(pinFailure(snapshotValue, siteValue));
    }
  }

  // Capability ids, basic shape, aliases and statuses.
  const capabilityById = new Map();
  const capabilityNames = new Set();
  const capabilityIds = [];
  for (const capability of capabilities) {
    if (!isObject(capability)) {
      fail("released capability must be an object.");
      continue;
    }
    const id = nonEmptyString(capability.id) ? capability.id : "(missing id)";
    capabilityIds.push(id);
    if (!capabilityById.has(id)) capabilityById.set(id, capability);
    for (const key of Object.keys(capability)) {
      if (!CAPABILITY_KEYS.has(key)) fail(`${id}: unexpected key "${key}".`);
    }
    if (!nonEmptyString(capability.name)) fail(`${id}: capability needs a name.`);
    else capabilityNames.add(capability.name.trim().replace(/\s+/g, " "));
    if (!STATUSES.has(capability.status)) fail(`${id}: unknown status "${capability.status}".`);
    if (capability.aliases !== undefined) {
      if (
        !Array.isArray(capability.aliases) ||
        capability.aliases.some((alias) => !nonEmptyString(alias))
      ) {
        fail(`${id}: aliases must be non-empty strings.`);
      }
    }
  }
  checkUniqueSorted(capabilityIds, "released capabilities", fail);
  const aliasCounts = new Map();
  for (const capability of capabilities) {
    if (!isObject(capability) || !Array.isArray(capability.aliases)) continue;
    const id = nonEmptyString(capability.id) ? capability.id : "(missing id)";
    for (const alias of capability.aliases) {
      if (!nonEmptyString(alias)) continue;
      const normalizedAlias = alias.trim().replace(/\s+/g, " ");
      aliasCounts.set(normalizedAlias, (aliasCounts.get(normalizedAlias) ?? 0) + 1);
      if (capabilityNames.has(normalizedAlias)) {
        fail(`${id}: alias "${normalizedAlias}" equals a capability name.`);
      }
    }
  }
  for (const [alias, count] of aliasCounts) {
    if (count > 1) fail(`alias "${alias}" is listed more than once.`);
  }

  // Decision ids, shape and review state.
  const decisionById = new Map();
  const decisionIds = [];
  for (const decision of decisionList) {
    if (!isObject(decision)) {
      fail("coverage decision must be an object.");
      continue;
    }
    const id = nonEmptyString(decision.id) ? decision.id : "(missing id)";
    decisionIds.push(id);
    if (!decisionById.has(id)) decisionById.set(id, decision);
    const kind = decision.decision;
    if (!DECISION_KINDS.has(kind)) {
      fail(`${id}: unknown decision "${kind}".`);
      continue;
    }
    const allowedKeys = new Set([...DECISION_COMMON_KEYS, ...DECISION_EXTRA_KEYS[kind]]);
    for (const key of Object.keys(decision)) {
      if (!allowedKeys.has(key)) fail(`${id}: unexpected key "${key}".`);
    }
    if (!nonEmptyString(decision.owner)) fail(`${id}: decision needs an owner.`);
    if (!isValidReviewed(decision.reviewed)) fail(`${id}: decision is not reviewed.`);
    else if (capabilityById.has(id)) {
      const label = capabilityLabel(capabilityById.get(id));
      if (decision.reviewed.capability !== label) {
        fail(
          `${id}: reviewed as "${decision.reviewed.capability ?? "(missing)"}", but the release has "${label}". Review the decision again.`,
        );
      }
    }

    if (COVERING_DECISIONS.has(kind)) {
      if (!nonEmptyString(decision.shows)) fail(`${id}: ${kind} decision needs shows.`);
      const hasPage = nonEmptyString(decision.page);
      const hasSource = nonEmptyString(decision.source);
      if (kind === "reference") {
        if ((hasPage ? 1 : 0) + (hasSource ? 1 : 0) !== 1) {
          fail(`${id}: ${kind} decision needs exactly one of page or source.`);
        }
      } else {
        if (!hasPage) fail(`${id}: ${kind} decision needs a page.`);
        else if (hasSource) fail(`${id}: ${kind} decision needs exactly one of page or source.`);
      }
    } else if (kind === "deferred") {
      if (!nonEmptyString(decision.reason)) fail(`${id}: deferred decision needs a reason.`);
      if (!nonEmptyString(decision.reconsider)) {
        fail(`${id}: deferred decision needs a reconsider.`);
      }
    } else if (kind === "excluded") {
      if (!nonEmptyString(decision.reason)) fail(`${id}: excluded decision needs a reason.`);
    }
  }
  checkUniqueSorted(decisionIds, "coverage decisions", fail);

  // Every capability has exactly one decision and the reverse.
  for (const id of capabilityById.keys()) {
    if (!decisionById.has(id)) fail(`${id}: released but has no coverage decision.`);
  }
  for (const id of decisionById.keys()) {
    if (!capabilityById.has(id)) fail(`${id}: has a decision but is not in the release.`);
  }

  // Read pages once.
  const pageData = new Map();
  const pageEntries = pages instanceof Map ? [...pages.entries()] : Object.entries(pages ?? {});
  for (const [route, html] of pageEntries) {
    pageData.set(normalizeRoute(route), extractPageSections(html));
  }

  // Page checks, status rules and gated promotion.
  for (const decision of decisionList) {
    if (!isObject(decision) || !DECISION_KINDS.has(decision.decision)) continue;
    const id = nonEmptyString(decision.id) ? decision.id : "(missing id)";
    const kind = decision.decision;
    const capability = capabilityById.get(id);
    const status = capability?.status;

    if (kind === "product" || kind === "guide") {
      if (status === "gated") fail(`${id}: is gated in the release and cannot be promoted.`);
    }
    if (!COVERING_DECISIONS.has(kind) || !nonEmptyString(decision.page)) continue;
    if (capability?.interface === "cli-mode" && nonEmptyString(decision.shows)) {
      const shown = longFlags(decision.shows);
      for (const flag of longFlags(capability.name)) {
        if (!shown.has(flag)) fail(`${id}: shows does not name ${flag}, which the release uses.`);
      }
    }

    const pageKey = decision.page;
    const { route, fragment } = splitPage(pageKey);
    const data = pageData.get(route);
    if (!data) {
      fail(`${id}: ${pageKey} is not a built page.`);
      continue;
    }
    let sectionText = data.mainText;
    let sectionFound = true;
    if (fragment !== null) {
      if (!Object.prototype.hasOwnProperty.call(data.sections, fragment)) {
        fail(`${id}: ${pageKey} has no section "${fragment}".`);
        sectionFound = false;
      } else {
        sectionText = data.sections[fragment];
      }
    }
    if (sectionFound && nonEmptyString(decision.shows)) {
      const shows = collapseText(decision.shows);
      if (!sectionText.includes(shows)) fail(`${id}: "${decision.shows}" is not in ${pageKey}.`);
    }
    if (status === "beta" && !/\bBeta\b/.test(data.mainText)) {
      fail(`${id}: is beta in the release and ${pageKey} does not say Beta.`);
    }
  }

  // A gated command or mode must not be shown as an ordinary command, except on
  // the page that its own decision names; the rules above judge that page. When
  // an available capability has the same command, as the languages of
  // `verify --scope fast` do, the text alone cannot tell and a person must.
  const available = new Set(
    capabilities
      .filter((capability) => isObject(capability) && capability.status !== "gated")
      .map((capability) => commandOf(capability.name)),
  );
  const withheld = capabilities
    .filter((capability) => isObject(capability) && capability.status === "gated")
    .flatMap((capability) => {
      const decision = decisionById.get(capability.id);
      const covered = COVERING_DECISIONS.has(decision?.decision) && nonEmptyString(decision.page);
      return [capability.name, ...(Array.isArray(capability.aliases) ? capability.aliases : [])]
        .map(commandOf)
        .filter((command) => !available.has(command))
        .map((command) => ({
          id: capability.id,
          route: covered ? splitPage(decision.page).route : null,
          path: commandPathFromName(command),
          flags: flagPatterns(command),
        }));
    })
    .filter(({ path }) => path);

  // Claims on the site: code/pre lines that look like ledgerful commands.
  for (const [route, data] of pageData) {
    for (const line of data.codeLines.flatMap(splitStatements)) {
      const resolved = resolveCommand(line, capabilities, release);
      if (resolved.checked && !resolved.ok) {
        fail(`${route}: shows "${resolved.line}", which the release does not have.`);
      }
      for (const { id, route: coveredRoute, path, flags } of withheld) {
        if (route !== coveredRoute && resolved.matched === path && flags.every((flag) => flag.test(line))) {
          fail(`${route}: shows "${resolved.line}", but ${id} is gated in the release.`);
        }
      }
    }
  }

  // MCP tools table in /docs/mcp#available-tools.
  const mcpData = pageData.get("/docs/mcp");
  if (!mcpData) {
    fail("/docs/mcp is not a built page.");
  } else {
    // Only the tool list counts; the section may hold other tables.
    const tables = (mcpData.tablesBySection["available-tools"] ?? []).filter(
      (_, position) => mcpData.tableLabelsBySection["available-tools"][position] === "Ledgerful MCP tools",
    );
    if (tables.length === 0) {
      fail("/docs/mcp: available tools table is missing.");
    } else {
      const tableNames = [];
      for (const table of tables) {
        for (const row of table) {
          if (row.length > 0) tableNames.push(row[0]);
        }
      }
      // A gated tool is not available to everyone, so this table must not list it.
      const releasedTools = new Set(
        capabilities
          .filter(
            (capability) =>
              isObject(capability) && capability.interface === "mcp" && capability.status !== "gated",
          )
          .map((capability) => capability.name),
      );
      for (const name of tableNames) {
        if (!releasedTools.has(name)) {
          fail(`/docs/mcp: available tools table lists "${name}", which is not an available MCP tool of the release.`);
        }
      }
      for (const tool of releasedTools) {
        if (!tableNames.includes(tool)) {
          fail(`/docs/mcp: released MCP tool "${tool}" is missing from the available tools table.`);
        }
      }
    }
  }

  // Product entries must point at product, guide or reference decisions.
  for (const entry of Array.isArray(productEntries) ? productEntries : []) {
    if (!isObject(entry)) continue;
    const entryId = nonEmptyString(entry.id) ? entry.id : "(missing id)";
    const released = new Set();
    for (const capabilityId of Array.isArray(entry.capabilityIds) ? entry.capabilityIds : []) {
      for (const flag of longFlags(capabilityById.get(capabilityId)?.name)) released.add(flag);
    }
    const labels = (entry.links ?? []).map((link) => link.label);
    const words = [entry.task, entry.summary?.text, entry.note?.text, ...(entry.commands ?? []), ...labels];
    for (const flag of longFlags(words.filter(Boolean).join("\n"))) {
      if (!released.has(flag)) {
        fail(`product entry ${entryId}: names ${flag}, which none of its capabilities has.`);
      }
    }
    for (const capabilityId of Array.isArray(entry.capabilityIds) ? entry.capabilityIds : []) {
      const decision = decisionById.get(capabilityId);
      if (!decision || !COVERING_DECISIONS.has(decision.decision)) {
        fail(
          `product entry ${entryId}: ${capabilityId} is not covered by a product, guide or reference decision.`,
        );
      }
      if (capabilityById.get(capabilityId)?.status === "gated") {
        fail(`product entry ${entryId}: ${capabilityId} is gated in the release and cannot be promoted.`);
      }
    }
  }

  return [...new Set(failures)].sort();
}

function checkUniqueSorted(ids, label, fail) {
  const seen = new Set();
  const duplicates = new Set();
  for (const id of ids) {
    if (seen.has(id)) duplicates.add(id);
    else seen.add(id);
  }
  for (const id of duplicates) fail(`${label}: duplicate id ${id}.`);
  for (let index = 1; index < ids.length; index += 1) {
    if (String(ids[index - 1]) > String(ids[index])) {
      fail(`${label}: ids are not sorted.`);
      break;
    }
  }
}
