/**
 * Detect stale/unpinned Cargo source-install guidance in rendered HTML.
 *
 * Pure and dependency-free so it can be exercised by `node --test` without
 * node_modules; check-docs-truth.mjs calls it after a production build.
 */

export const PINNED_SOURCE_INSTALL =
  "cargo +VERSION install --git https://github.com/Ryan-AI-Studios/Ledgerful --bin ledgerful --locked";

export const TOOLCHAIN_INSTALL = "rustup toolchain install VERSION";

const hiddenTags = new Set(["script", "style", "noscript", "template"]);
const voidTags = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
  "meta", "param", "source", "track", "wbr",
]);
const boundaryTags = new Set([
  "address", "article", "aside", "blockquote", "br", "button", "caption",
  "code", "dd", "div", "dl", "dt", "figcaption", "figure", "footer", "form",
  "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "li", "main", "nav",
  "ol", "p", "pre", "section", "table", "tbody", "td", "tfoot", "th", "thead",
  "tr", "ul",
]);
const commandAttributes = new Set(["title", "aria-label", "value", "placeholder", "alt"]);
const rawTextTags = new Set(["script", "style", "noscript", "template"]);

const namedEntities = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

function decodeEntities(value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (match, body) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X"
        ? Number.parseInt(body.slice(2), 16)
        : Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : match;
    }
    const named = namedEntities[body.toLowerCase()];
    return named ?? match;
  });
}

function parseHtml(html) {
  const root = { tagName: null, attrs: [], childNodes: [] };
  const stack = [root];
  let index = 0;

  const appendText = (parent, raw) => {
    if (!raw) return;
    parent.childNodes.push({ nodeName: "#text", value: decodeEntities(raw) });
  };

  while (index < html.length) {
    if (html.startsWith("<!--", index)) {
      const end = html.indexOf("-->", index + 4);
      index = end === -1 ? html.length : end + 3;
      continue;
    }
    if (html.startsWith("<![CDATA[", index)) {
      const end = html.indexOf("]]>", index + 9);
      index = end === -1 ? html.length : end + 3;
      continue;
    }
    if (html[index] !== "<") {
      const next = html.indexOf("<", index);
      const end = next === -1 ? html.length : next;
      appendText(stack[stack.length - 1], html.slice(index, end));
      index = end;
      continue;
    }
    if (html[index + 1] === "!" || html[index + 1] === "?") {
      const end = html.indexOf(">", index + 2);
      index = end === -1 ? html.length : end + 1;
      continue;
    }
    if (html[index + 1] === "/") {
      const end = html.indexOf(">", index + 2);
      const name = html.slice(index + 2, end === -1 ? html.length : end).trim().toLowerCase();
      if (end === -1) break;
      index = end + 1;
      for (let depth = stack.length - 1; depth >= 1; depth -= 1) {
        if (stack[depth].tagName === name) {
          stack.length = depth;
          break;
        }
      }
      continue;
    }

    const nameMatch = /^<([A-Za-z][^\s/>]*)/.exec(html.slice(index));
    if (!nameMatch) {
      appendText(stack[stack.length - 1], "<");
      index += 1;
      continue;
    }
    const tagName = nameMatch[1].toLowerCase();
    let cursor = index + nameMatch[0].length;
    const attrs = [];
    let selfClosing = false;

    while (cursor < html.length) {
      while (/\s/.test(html[cursor] ?? "")) cursor += 1;
      if (html[cursor] === ">") {
        cursor += 1;
        break;
      }
      if (html[cursor] === "/" && html[cursor + 1] === ">") {
        selfClosing = true;
        cursor += 2;
        break;
      }
      if (html[cursor] === "/") {
        cursor += 1;
        continue;
      }
      const attrStart = cursor;
      while (cursor < html.length && !/[\s=/>]/.test(html[cursor])) cursor += 1;
      const name = html.slice(attrStart, cursor).toLowerCase();
      while (/\s/.test(html[cursor] ?? "")) cursor += 1;
      let value = "";
      if (html[cursor] === "=") {
        cursor += 1;
        while (/\s/.test(html[cursor] ?? "")) cursor += 1;
        const quote = html[cursor];
        if (quote === '"' || quote === "'") {
          const end = html.indexOf(quote, cursor + 1);
          if (end === -1) {
            value = html.slice(cursor + 1);
            cursor = html.length;
          } else {
            value = html.slice(cursor + 1, end);
            cursor = end + 1;
          }
        } else {
          const valueStart = cursor;
          while (cursor < html.length && !/[\s>]/.test(html[cursor])) cursor += 1;
          value = html.slice(valueStart, cursor);
        }
      }
      if (name) attrs.push({ name, value: decodeEntities(value) });
    }

    const node = { tagName, attrs, childNodes: [] };
    if (!hiddenTags.has(tagName)) {
      stack[stack.length - 1].childNodes.push(node);
    }

    index = cursor;
    if (rawTextTags.has(tagName) && !selfClosing) {
      const closePattern = new RegExp(`</${tagName}\\s*>`, "i");
      const rest = html.slice(index);
      const close = closePattern.exec(rest);
      if (close) {
        // Raw text is intentionally ignored; keep scanning after the close tag.
        index += close.index + close[0].length;
      } else {
        index = html.length;
      }
    } else if (!selfClosing && !voidTags.has(tagName)) {
      stack.push(node);
    }
  }

  return root;
}

function readVisibleText(node, preformatted = false) {
  if (node.nodeName === "#text") {
    return preformatted ? node.value : node.value.replace(/\r?\n/g, " ");
  }
  if (node.tagName && (hiddenTags.has(node.tagName) || node.tagName === "head")) return "";
  const nextPreformatted = preformatted || node.tagName === "pre" || node.tagName === "code";
  const inner = node.childNodes.map((child) => readVisibleText(child, nextPreformatted)).join("");
  if (node.tagName && boundaryTags.has(node.tagName)) return `\n${inner}\n`;
  return inner;
}

function collectCommandAttributes(node, values = []) {
  if (node.tagName && hiddenTags.has(node.tagName)) return values;
  for (const { name, value } of node.attrs ?? []) {
    if (commandAttributes.has(name) || name.startsWith("data-")) values.push(value);
  }
  for (const child of node.childNodes ?? []) collectCommandAttributes(child, values);
  return values;
}

function collectElements(node, predicate, results = []) {
  if (node.tagName && predicate(node)) results.push(node);
  for (const child of node.childNodes ?? []) collectElements(child, predicate, results);
  return results;
}

function readElementText(node) {
  if (node.nodeName === "#text") return node.value;
  if (node.tagName && hiddenTags.has(node.tagName)) return "";
  return (node.childNodes ?? []).map(readElementText).join("");
}

function normalizeLines(text) {
  return text
    .replace(/\\[ \t]*\r?\n[ \t]*/g, " ")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function normalizeAttributeValue(value) {
  return value
    .replace(/\\[ \t]*\r?\n[ \t]*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const cargoInstallPattern = /\bcargo(?:\s+\+[^\s]+)?\s+install\b/gi;
const gitFlagPattern = /(?:^|\s)--git(?:=|\s|$)/;

function unpinnedInvocations(line) {
  const failures = [];
  // Shell separators split independent invocations; spaces may also separate
  // two commands on the same line, handled by slicing to the next match.
  for (const segment of line.split(/\s*(?:&&|\|\||;|\|)\s*/)) {
    const matches = [...segment.matchAll(cargoInstallPattern)];
    for (let index = 0; index < matches.length; index += 1) {
      const start = matches[index].index;
      const end = index + 1 < matches.length ? matches[index + 1].index : segment.length;
      const invocation = segment
        .slice(start, end)
        .trim()
        .replace(/[\s.,;:)\]}]+$/, "");
      if (gitFlagPattern.test(invocation) && invocation !== PINNED_SOURCE_INSTALL) {
        failures.push(invocation);
      }
    }
  }
  return failures;
}

/**
 * @param {string} route Route label used in failure messages, e.g. "docs/cli".
 * @param {string} html Rendered HTML for the route.
 * @param {{ requireCommands?: boolean, requiredLink?: string | null } | string} [requirements]
 * @returns {string[]} Failure strings prefixed with `Assert 23 FAIL [route]:`.
 */
export function sourceInstallCopyFailures(route, html, requirements = {}) {
  const req = typeof requirements === "string"
    ? { requireCommands: true, requiredLink: requirements }
    : requirements ?? {};
  const requireCommands = Boolean(req.requireCommands);
  const requiredLink = req.requiredLink ?? null;

  const root = parseHtml(html);
  const attributeValues = collectCommandAttributes(root)
    .map(normalizeAttributeValue)
    .filter(Boolean);
  const visibleLines = normalizeLines(readVisibleText(root));
  const copyLines = [...visibleLines, ...attributeValues];

  const failures = [];
  const unpinned = copyLines.flatMap(unpinnedInvocations);
  const forbiddenWording = /Rust\s+1\.85\+|stable toolchain is sufficient/i;
  // The wording check stays on the whole document, as before, so serialized
  // payloads are covered too.
  if (unpinned.length > 0 || forbiddenWording.test(html)) {
    failures.push(
      `Assert 23 FAIL [${route}]: found source install guidance without the pinned Rust toolchain`,
    );
  }

  const codeElements = collectElements(root, (node) => node.tagName === "code");
  const renderedCommands = codeElements
    .flatMap((node) => readElementText(node).split(/\r?\n/).map((line) => line.trim()));
  const hasRequiredCommands =
    renderedCommands.includes(PINNED_SOURCE_INSTALL) &&
    renderedCommands.includes(TOOLCHAIN_INSTALL);
  const hasRequiredLink = !requiredLink || collectElements(
    root,
    (node) => node.tagName === "a" && (node.attrs ?? []).some(
      (attr) => attr.name === "href" && attr.value === requiredLink,
    ),
  ).length > 0;

  if ((requireCommands && !hasRequiredCommands) || !hasRequiredLink) {
    failures.push(
      `Assert 23 FAIL [${route}]: expected the rendered Cargo source steps and toolchain link`,
    );
  }

  return failures;
}
