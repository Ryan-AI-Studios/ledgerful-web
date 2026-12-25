/**
 * check-page-metadata.mjs
 *
 * Reads built HTML under .next/server/app the same way check-jsonld.mjs does,
 * then checks every route in indexableRoutes for:
 *   - exactly one nonempty <title>
 *   - exactly one nonempty meta description
 *   - exactly one canonical link to the page's own path on siteUrl
 *   - no title or description shared with another indexable page
 *   - titles that read "<topic> | Ledgerful" (the home page leads with
 *     "Ledgerful:") and fit TITLE_LIMIT, and descriptions that fit
 *     DESCRIPTION_LIMIT
 *
 * The validation logic is exported and takes a map of route to HTML so tests
 * need no build output. Run with `npm run check:page-metadata` after a build.
 */
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "parse5";
import ts from "typescript";

export const DEFAULT_SITE_URL = "https://www.ledgerful.dev";

export const TITLE_LIMIT = 60;
export const DESCRIPTION_LIMIT = 160;
const TITLE_SUFFIX = " | Ledgerful";
const HOME_TITLE_PREFIX = "Ledgerful: ";

const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";

export function normalizeMetadataText(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function getAttribute(node, name) {
  return node.attrs?.find((attribute) => attribute.name === name)?.value;
}

function textContent(node) {
  if (!node) return "";
  if (node.nodeName === "#text") return node.value ?? "";
  return (node.childNodes ?? []).map(textContent).join("");
}

function walkElements(node, callback) {
  if (!node || typeof node !== "object") return;
  if (node.tagName) callback(node);
  for (const child of node.childNodes ?? []) {
    walkElements(child, callback);
  }
}

function isInHead(node) {
  for (let parent = node.parentNode; parent; parent = parent.parentNode) {
    if (parent.tagName === "head") return true;
  }
  return false;
}

/**
 * Parse one HTML document into normalized title, description, and canonical
 * values. Entity references are decoded by the HTML parser, then whitespace is
 * collapsed and trimmed.
 */
export function extractPageMetadata(html) {
  const document = parse(html ?? "");
  const titles = [];
  const descriptions = [];
  const canonicals = [];
  const outsideHead = [];

  walkElements(document, (node) => {
    if ((node.namespaceURI ?? HTML_NAMESPACE) !== HTML_NAMESPACE) return;

    if (node.tagName === "title") {
      titles.push(normalizeMetadataText(textContent(node)));
      if (!isInHead(node)) outsideHead.push("title");
      return;
    }

    if (
      node.tagName === "meta" &&
      normalizeMetadataText(getAttribute(node, "name")).toLowerCase() ===
        "description"
    ) {
      descriptions.push(
        normalizeMetadataText(getAttribute(node, "content")),
      );
      if (!isInHead(node)) outsideHead.push("description");
      return;
    }

    if (node.tagName === "link") {
      const relTokens = normalizeMetadataText(getAttribute(node, "rel"))
        .toLowerCase()
        .split(" ")
        .filter(Boolean);
      if (relTokens.includes("canonical")) {
        canonicals.push((getAttribute(node, "href") ?? "").trim());
        if (!isInHead(node)) outsideHead.push("canonical link");
      }
    }
  });

  return { titles, descriptions, canonicals, outsideHead };
}

function formatRouteList(routes) {
  if (routes.length === 1) return routes[0];
  if (routes.length === 2) return `${routes[0]} and ${routes[1]}`;
  return `${routes.slice(0, -1).join(", ")}, and ${routes[routes.length - 1]}`;
}

function entriesFrom(routeValues) {
  if (routeValues instanceof Map) return [...routeValues.entries()];
  if (Array.isArray(routeValues)) return routeValues;
  return Object.entries(routeValues ?? {});
}

/**
 * Report pages that share the same normalized value for one metadata field.
 * routeValues may be a Map, an array of [route, value] pairs, or a plain
 * object keyed by route.
 */
export function findDuplicateFieldErrors(routeValues, field) {
  const groups = new Map();
  for (const [route, rawValue] of entriesFrom(routeValues)) {
    const value = normalizeMetadataText(rawValue);
    if (!value) continue;
    if (!groups.has(value)) groups.set(value, []);
    groups.get(value).push(route);
  }

  const errors = [];
  for (const [value, routes] of groups) {
    if (routes.length > 1) {
      errors.push(
        `duplicate ${field} on ${formatRouteList(routes)}: ${JSON.stringify(value)}`,
      );
    }
  }
  return errors;
}

function expectedCanonicalUrl(siteUrl, route) {
  const base = siteUrl.replace(/\/+$/, "");
  return route === "/" ? `${base}/` : `${base}${route}`;
}

function canonicalMatchesSiteRoute(href, siteUrl, route) {
  let actual;
  let site;
  try {
    actual = new URL(href);
    site = new URL(siteUrl);
  } catch {
    return false;
  }
  if (actual.origin !== site.origin) return false;
  if (actual.search !== "" || actual.hash !== "") return false;
  return actual.pathname === route;
}

function toPageMap(pages) {
  if (pages instanceof Map) return pages;
  return new Map(Object.entries(pages ?? {}));
}

/**
 * Validate a map of route to built HTML.
 *
 * Returns an array of error strings. An empty array means every route passed.
 * Options:
 *   - routes: routes to require (defaults to the keys of the map)
 *   - siteUrl: expected canonical origin (defaults to DEFAULT_SITE_URL)
 */
export function validatePageMetadata(
  pages,
  { routes = [...toPageMap(pages).keys()], siteUrl = DEFAULT_SITE_URL } = {},
) {
  const pageMap = toPageMap(pages);
  const errors = [];
  const titleEntries = [];
  const descriptionEntries = [];

  for (const route of routes) {
    if (!pageMap.has(route)) {
      errors.push(`missing page ${route}: no HTML found in build output`);
      continue;
    }

    const metadata = extractPageMetadata(pageMap.get(route));
    for (const tag of metadata.outsideHead) {
      errors.push(`${route}: ${tag} is outside the page head`);
    }

    if (metadata.titles.length === 0) {
      errors.push(`${route}: title is missing`);
    } else if (metadata.titles.length > 1) {
      errors.push(
        `${route}: expected one title, found ${metadata.titles.length}`,
      );
    } else if (metadata.titles[0] === "") {
      errors.push(`${route}: title is empty`);
    } else {
      const title = metadata.titles[0];
      titleEntries.push([route, title]);
      if (route === "/") {
        if (!title.startsWith(HOME_TITLE_PREFIX)) {
          errors.push(`${route}: title must start with ${JSON.stringify(HOME_TITLE_PREFIX)}`);
        }
      } else if (!title.endsWith(TITLE_SUFFIX) || title.indexOf(TITLE_SUFFIX) !== title.length - TITLE_SUFFIX.length) {
        errors.push(`${route}: title must end with ${JSON.stringify(TITLE_SUFFIX)}, once`);
      }
      if (title.length > TITLE_LIMIT) {
        errors.push(`${route}: title is ${title.length} characters, limit ${TITLE_LIMIT}`);
      }
    }

    if (metadata.descriptions.length === 0) {
      errors.push(`${route}: description is missing`);
    } else if (metadata.descriptions.length > 1) {
      errors.push(
        `${route}: expected one description, found ${metadata.descriptions.length}`,
      );
    } else if (metadata.descriptions[0] === "") {
      errors.push(`${route}: description is empty`);
    } else {
      const description = metadata.descriptions[0];
      descriptionEntries.push([route, description]);
      if (description.length > DESCRIPTION_LIMIT) {
        errors.push(`${route}: description is ${description.length} characters, limit ${DESCRIPTION_LIMIT}`);
      }
    }

    if (metadata.canonicals.length === 0) {
      errors.push(`${route}: canonical link is missing`);
    } else if (metadata.canonicals.length > 1) {
      errors.push(
        `${route}: expected one canonical link, found ${metadata.canonicals.length}`,
      );
    } else if (metadata.canonicals[0] === "") {
      errors.push(`${route}: canonical link has no href`);
    } else if (
      !canonicalMatchesSiteRoute(metadata.canonicals[0], siteUrl, route)
    ) {
      errors.push(
        `${route}: canonical link points to ${JSON.stringify(metadata.canonicals[0])}, expected ${JSON.stringify(expectedCanonicalUrl(siteUrl, route))}`,
      );
    }
  }

  errors.push(...findDuplicateFieldErrors(titleEntries, "title"));
  errors.push(...findDuplicateFieldErrors(descriptionEntries, "description"));

  return errors;
}

async function loadTsModule(root, relativePath) {
  const sourcePath = path.join(root, relativePath);
  const source = await readFile(sourcePath, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(compiled.outputText).toString("base64")}`
  );
}

function parseStringLiteral(source, propertyName) {
  const match = source.match(
    new RegExp(String.raw`^\s*${propertyName}:\s*"((?:[^"\\]|\\.)*)"\s*,?\s*$`, "m"),
  );
  if (!match) return null;
  return JSON.parse(`"${match[1]}"`);
}

function parseConstStringLiteral(source, variableName) {
  const match = source.match(
    new RegExp(
      String.raw`^\s*const\s+${variableName}\s*=\s*"((?:[^"\\]|\\.)*)"\s*;?\s*$`,
      "m",
    ),
  );
  if (!match) return null;
  return JSON.parse(`"${match[1]}"`);
}

function extractDescriptionFromSource(source, pageDescriptions) {
  const metadataStart = source.indexOf("export const metadata");
  if (metadataStart === -1) return null;
  const braceStart = source.indexOf("{", metadataStart);
  const braceEnd = source.indexOf("\n};", braceStart);
  const block = source.slice(
    braceStart,
    braceEnd === -1 ? source.length : braceEnd + 3,
  );

  const reference = block.match(
    /^\s*description:\s*pageDescriptions\.([A-Za-z0-9_]+)\s*,?\s*$/m,
  );
  if (reference) return pageDescriptions[reference[1]] ?? null;

  const literal = parseStringLiteral(block, "description");
  if (literal !== null) return literal;

  if (/^\s*description(?:\s*:\s*description)?\s*,?\s*$/m.test(block)) {
    return parseConstStringLiteral(source, "description");
  }

  return null;
}

/**
 * Read the effective metadata description for every indexable route from the
 * repository source (no build output needed). Used by the policy test that
 * guards the ledger and security description pairs.
 */
export async function readSourcePageDescriptions(root = process.cwd()) {
  const { indexableRoutes } = await loadTsModule(
    root,
    "src/lib/content/routes.ts",
  );
  const { pageDescriptions } = await loadTsModule(
    root,
    "src/lib/content/navigation.ts",
  );
  const descriptions = new Map();

  for (const route of indexableRoutes) {
    const pagePath =
      route === "/" ? "src/app/page.tsx" : `src/app${route}/page.tsx`;
    const source = await readFile(path.join(root, pagePath), "utf8");
    const description = extractDescriptionFromSource(
      source,
      pageDescriptions,
    );
    if (!description) {
      throw new Error(`Could not read metadata description from ${pagePath}`);
    }
    descriptions.set(route, description);
  }

  return descriptions;
}

export async function validateSourcePageDescriptions(root = process.cwd()) {
  const descriptions = await readSourcePageDescriptions(root);
  return findDuplicateFieldErrors(descriptions, "description");
}

async function collectHtmlFiles(directory) {
  const files = [];
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectHtmlFiles(fullPath)));
    } else if (entry.isFile() && entry.name.endsWith(".html")) {
      files.push(fullPath);
    }
  }
  return files;
}

/**
 * Check the built pages under <root>/.next/server/app. Returns the problems
 * found and the number of routes checked.
 */
export async function checkBuiltPageMetadata(
  root,
  { indexableRoutes, siteUrl },
) {
  if (!Array.isArray(indexableRoutes) || indexableRoutes.length === 0) {
    return { checked: 0, errors: ["the list of indexable routes is empty"] };
  }

  const serverAppDir = path.join(root, ".next", "server", "app");
  const htmlFiles = existsSync(serverAppDir)
    ? await collectHtmlFiles(serverAppDir)
    : [];
  if (htmlFiles.length === 0) {
    return {
      checked: 0,
      errors: [
        "no built pages found under .next/server/app. Run `npm run build` first.",
      ],
    };
  }

  const filesByRelativePath = new Map();
  for (const file of htmlFiles) {
    const relativePath = path
      .relative(serverAppDir, file)
      .split(path.sep)
      .join("/");
    filesByRelativePath.set(relativePath, await readFile(file, "utf8"));
  }

  const pages = new Map();
  for (const route of indexableRoutes) {
    const candidates =
      route === "/"
        ? ["index.html"]
        : [`${route.slice(1)}.html`, `${route.slice(1)}/index.html`];
    const match = candidates.find((candidate) =>
      filesByRelativePath.has(candidate),
    );
    if (match) pages.set(route, filesByRelativePath.get(match));
  }

  const errors = validatePageMetadata(pages, {
    routes: indexableRoutes,
    siteUrl,
  });

  // One wrong site address makes every page fail. Name the likely cause first.
  const builtOrigins = builtCanonicalOrigins(pages);
  const expectedOrigin = new URL(siteUrl).origin;
  if (builtOrigins.length === 1 && builtOrigins[0] !== expectedOrigin) {
    errors.unshift(
      `the pages were built for ${builtOrigins[0]}, but this check expects ${expectedOrigin}. Use the same NEXT_PUBLIC_SITE_URL for the build and the check.`,
    );
  }

  return { checked: indexableRoutes.length, errors };
}

function builtCanonicalOrigins(pages) {
  const origins = new Set();
  for (const html of pages.values()) {
    for (const href of extractPageMetadata(html).canonicals) {
      try {
        origins.add(new URL(href).origin);
      } catch {
        // validatePageMetadata reports an address that cannot be read.
      }
    }
  }
  return [...origins];
}

async function main() {
  const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
  );
  const { indexableRoutes } = await loadTsModule(
    root,
    "src/lib/content/routes.ts",
  );
  const { siteUrl } = await loadTsModule(
    root,
    "src/lib/content/navigation.ts",
  );

  const { checked, errors } = await checkBuiltPageMetadata(root, {
    indexableRoutes,
    siteUrl,
  });

  if (errors.length > 0) {
    console.error("Page metadata validation failed:");
    for (const error of errors) {
      console.error(`  - ${error}`);
    }
    process.exit(1);
  }

  console.log(`Checked metadata for ${checked} indexable page(s).`);
  console.log(
    "All page titles, descriptions, and canonical links passed validation.",
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await main();
}
