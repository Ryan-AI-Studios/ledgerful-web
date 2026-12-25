import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "parse5";

const serverAppDir = ".next/server/app";

const KNOWN_SCHEMA_TYPES = new Set([
  "Organization",
  "SoftwareApplication",
  "WebSite",
  "WebPage",
  "Product",
  "FAQPage",
  "BreadcrumbList",
]);

const REQUIRED_FIELDS = {
  Organization: ["name", "url"],
  SoftwareApplication: ["name", "applicationCategory"],
  BreadcrumbList: ["itemListElement"],
};

const errors = [];
const filesChecked = [];

async function collectHtmlFiles(dir) {
  const entries = [];
  try {
    const items = await readdir(dir, { withFileTypes: true });
    for (const item of items) {
      const fullPath = join(dir, item.name);
      if (item.isDirectory()) {
        entries.push(...(await collectHtmlFiles(fullPath)));
      } else if (item.isFile() && item.name.endsWith(".html")) {
        entries.push(fullPath);
      }
    }
  } catch (err) {
    errors.push(`Cannot read ${dir}: ${err.message}`);
  }
  return entries;
}

function validateBlock(block, sourceFile, index) {
  const prefix = `${sourceFile} block #${index + 1}`;
  let parsed;
  try {
    parsed = JSON.parse(block);
  } catch (err) {
    errors.push(`${prefix}: invalid JSON — ${err.message}`);
    return;
  }

  if (parsed["@context"] !== "https://schema.org") {
    errors.push(
      `${prefix}: @context must be "https://schema.org", got ${JSON.stringify(parsed["@context"])}`,
    );
  }

  const type = parsed["@type"];
  if (typeof type !== "string" || !KNOWN_SCHEMA_TYPES.has(type)) {
    errors.push(
      `${prefix}: @type must be a known schema type, got ${JSON.stringify(type)}`,
    );
    return;
  }

  const required = REQUIRED_FIELDS[type];
  if (required) {
    for (const field of required) {
      if (!(field in parsed)) {
        errors.push(`${prefix}: required field "${field}" missing for @type "${type}"`);
      }
    }
  }

  // Regression guard for the 0026 fix: schema.org has no "DeveloperTool"
  // value — the correct enum member is "DeveloperApplication". Catch a
  // future re-introduction of the non-standard value.
  if (type === "SoftwareApplication" && parsed.applicationCategory === "DeveloperTool") {
    errors.push(
      `${prefix}: applicationCategory must never be "DeveloperTool" (non-standard) — use "DeveloperApplication"`,
    );
  }
}

// Content-drift check (0026 DoD-2/DoD-3): each HTML file's og:url meta tag
// must point at the same path as that file's own canonical link. This is
// the exact regression class the 0026 track fixed (every route's og:url
// silently defaulted to the homepage instead of its own URL) — catch it if
// it ever comes back.
// Attribute-order-independent: finds the whole tag by one attribute, then
// pulls a different attribute out of that tag string. A regex anchored to
// a fixed attribute order (e.g. `rel="..." href="..."`) would silently stop
// matching if Next or its HTML serializer ever reorders attributes.
function extractTagAttr(html, tagRegex, attrName) {
  const tagMatch = html.match(tagRegex);
  if (!tagMatch) return null;
  const attrMatch = tagMatch[0].match(new RegExp(`${attrName}="([^"]+)"`, "i"));
  return attrMatch ? attrMatch[1] : null;
}

function pathOf(url) {
  if (!url) return null;
  try {
    return new URL(url).pathname.replace(/\/$/, "") || "/";
  } catch {
    return null;
  }
}

function validateOgUrlDrift(content, sourceFile) {
  const canonicalHref = extractTagAttr(
    content,
    /<link\s+[^>]*rel="canonical"[^>]*>/i,
    "href",
  );
  const ogUrlContent = extractTagAttr(
    content,
    /<meta\s+[^>]*property="og:url"[^>]*>/i,
    "content",
  );

  if (!ogUrlContent) return; // No og:url on this page — nothing to drift-check.
  if (!canonicalHref) {
    errors.push(
      `${sourceFile}: has og:url ("${ogUrlContent}") but no canonical <link> to compare against`,
    );
    return;
  }

  const canonicalPath = pathOf(canonicalHref);
  const ogUrlPath = pathOf(ogUrlContent);

  if (canonicalPath === null || ogUrlPath === null) {
    errors.push(
      `${sourceFile}: could not parse canonical ("${canonicalHref}") or og:url ("${ogUrlContent}") as a URL`,
    );
    return;
  }

  if (canonicalPath !== ogUrlPath) {
    errors.push(
      `${sourceFile}: og:url path "${ogUrlPath}" does not match canonical path "${canonicalPath}"`,
    );
  }
}

function collectNodes(node, predicate, found = []) {
  if (node.tagName && predicate(node)) found.push(node);
  for (const child of node.childNodes ?? []) collectNodes(child, predicate, found);
  return found;
}

const attr = (node, name) => node.attrs?.find((entry) => entry.name === name)?.value;
const text = (node) =>
  node.nodeName === "#text" ? node.value : (node.childNodes ?? []).map(text).join("");

/** An absolute http(s) address without query, fragment or trailing slash. */
function pageAddress(url, base) {
  if (typeof url !== "string" || url.trim() === "") return null;
  try {
    const parsed = new URL(url, base);
    if (!/^https?:$/.test(parsed.protocol) || parsed.search || parsed.hash) return null;
    return parsed.origin + (parsed.pathname.replace(/\/$/, "") || "/");
  } catch {
    return null;
  }
}

/**
 * The visible breadcrumb trail and the BreadcrumbList data must say the same
 * thing: same names, same order, same full addresses, and the page itself
 * last. A guide under /docs/ needs both. `isGuide` says so for a page whose
 * canonical link is missing. Returns a list of problems for one document.
 */
export function breadcrumbErrors(html, { isGuide = false } = {}) {
  const document = parse(html);
  const canonical = collectNodes(
    document,
    (node) =>
      node.tagName === "link" && (attr(node, "rel") ?? "").toLowerCase().split(/\s+/).includes("canonical"),
  )[0];
  const self = canonical ? pageAddress(attr(canonical, "href")) : null;
  const navs = collectNodes(
    document,
    (node) => node.tagName === "nav" && attr(node, "aria-label") === "Breadcrumb",
  );
  const lists = [];
  for (const script of collectNodes(
    document,
    (node) => node.tagName === "script" && attr(node, "type") === "application/ld+json",
  )) {
    try {
      const data = JSON.parse(text(script));
      if (data?.["@type"] === "BreadcrumbList") lists.push(data);
    } catch {
      // validateBlock reports invalid JSON.
    }
  }

  const needed = isGuide || (self !== null && new URL(self).pathname.startsWith("/docs/"));
  if (!needed && navs.length === 0 && lists.length === 0) return [];
  if (navs.length !== 1 || lists.length !== 1) {
    return [
      `expected one visible breadcrumb trail and one BreadcrumbList, found ${navs.length} and ${lists.length}`,
    ];
  }
  if (self === null) return ["a page with breadcrumbs needs a full canonical address"];

  const entries = lists[0].itemListElement;
  if (!Array.isArray(entries)) return ["BreadcrumbList itemListElement must be a list"];
  const crumbs = collectNodes(navs[0], (node) => node.tagName === "li");
  const visible = crumbs.map((item, index) => {
    const link = collectNodes(item, (node) => node.tagName === "a")[0];
    const isLast = index === crumbs.length - 1;
    return {
      name: text(item).trim(),
      address: link ? pageAddress(attr(link, "href"), self) : isLast ? self : null,
    };
  });
  const listed = entries.map((entry) => ({
    name: entry?.name,
    address: pageAddress(entry?.item),
  }));
  const problems = [];
  if (visible.length < 2) problems.push("a breadcrumb trail needs at least two entries");
  if ([...visible, ...listed].some((crumb) => !crumb.name || crumb.address === null)) {
    problems.push("every breadcrumb needs a name and a full address without query or fragment");
  }
  if (JSON.stringify(visible) !== JSON.stringify(listed)) {
    problems.push(
      `BreadcrumbList ${JSON.stringify(listed)} does not match the visible trail ${JSON.stringify(visible)}`,
    );
  }
  if (visible.length > 0 && visible.at(-1).address !== self) {
    problems.push("the last breadcrumb must be the page itself");
  }
  if (entries.some((entry) => entry?.["@type"] !== "ListItem")) {
    problems.push("every BreadcrumbList entry must be a ListItem");
  }
  if (entries.some((entry, index) => entry?.position !== index + 1)) {
    problems.push("BreadcrumbList positions must count up from 1");
  }
  return problems;
}

/**
 * A built page under docs/ that is not the "not found" page of a switched-off
 * route. Next marks that page on <html>; its text is in the script data of
 * every page, so the text says nothing.
 */
export function isBuiltGuide(file, html) {
  return /(^|\/)docs\/[^/]+\.html$/.test(file.replaceAll("\\", "/")) && !/<html[^>]*\sid="__next_error__"/.test(html);
}

async function main() {
  const htmlFiles = await collectHtmlFiles(serverAppDir);
  for (const file of htmlFiles) {
    const content = await readFile(file, "utf8");
    filesChecked.push(file);
    const matches = content.matchAll(/<script\s+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi);
    let count = 0;
    for (const match of matches) {
      validateBlock(match[1].trim(), file, count);
      count++;
    }
    validateOgUrlDrift(content, file);
    const isGuide = isBuiltGuide(file, content);
    for (const problem of breadcrumbErrors(content, { isGuide })) errors.push(`${file}: ${problem}`);
  }

  console.log(`Checked JSON-LD in ${filesChecked.length} HTML file(s).`);

  if (errors.length > 0) {
    console.error("JSON-LD validation failed:");
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log("All JSON-LD blocks passed validation.");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
