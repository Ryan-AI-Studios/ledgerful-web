/**
 * check-engineering-state.mjs — public engineering routes exist exactly when
 * publishedEngineeringArticles has approved articles.
 *
 * With no approved article: no /engineering route in the built manifest, no
 * link to it in built HTML, no sitemap entry and no file for it in public/.
 * With one or more: the index, every article, the feed and the sitemap must
 * exist and agree with the list, and no page may link to an unlisted article.
 * In both states the synthetic test sentinel must be absent from every built
 * file. The validation functions take data so tests need no build output.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parse } from "parse5";
import ts from "typescript";
import { TEST_SENTINEL } from "../tests/fixtures/engineering/test-articles.mjs";

const require = createRequire(import.meta.url);
const PRODUCTION_SITE_URL = "https://www.ledgerful.dev";
const DEFAULT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

export function normalizeManifestPath(key) {
  let route = key.startsWith("/") ? key : `/${key}`;
  if (route.endsWith("/page")) {
    route = route.slice(0, -"/page".length) || "/";
  } else if (route.endsWith("/route")) {
    route = route.slice(0, -"/route".length) || "/";
  }
  return route || "/";
}

function toMap(value) {
  if (value instanceof Map) return value;
  if (value && typeof value === "object") return new Map(Object.entries(value));
  return new Map();
}

function escapeHtmlText(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

function decodeXmlText(value) {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function isEngineeringPath(pathname) {
  const clean = pathname.split(/[?#]/)[0];
  return clean === "/engineering" || clean.startsWith("/engineering/");
}

function siteHost(url) {
  return url.host.replace(/^www\./, "");
}

/**
 * The path a link opens on this site, or null when it leaves the site or is
 * not a web address. Relative links resolve against the page they are on.
 */
export function sitePathname(href, { route = "/", siteUrl = PRODUCTION_SITE_URL } = {}) {
  let url;
  try {
    url = new URL(String(href).trim(), new URL(route, siteUrl));
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const ownHosts = [siteUrl, PRODUCTION_SITE_URL].map((site) => siteHost(new URL(site)));
  return ownHosts.includes(siteHost(url)) ? url.pathname : null;
}

function withoutTrailingSlash(pathname) {
  return pathname.replace(/(.)\/$/, "$1");
}

export function extractHrefs(html) {
  const hrefs = [];
  const pending = [parse(String(html ?? ""))];
  while (pending.length > 0) {
    const node = pending.pop();
    for (const attribute of node.attrs ?? []) {
      if (attribute.name === "href") hrefs.push(attribute.value);
    }
    pending.push(...[...(node.childNodes ?? [])].reverse());
    if (node.content) pending.push(node.content);
  }
  return hrefs;
}

export function findEngineeringLinks(html, options) {
  return extractHrefs(html).filter((href) => {
    const pathname = sitePathname(href, options);
    return pathname !== null && isEngineeringPath(pathname);
  });
}

export function engineeringSitemapPaths(xml, siteUrl = PRODUCTION_SITE_URL) {
  const found = [];
  const pattern = /<loc>\s*([\s\S]*?)\s*<\/loc>/gi;
  let match;
  const text = String(xml ?? "").replace(/<!--[\s\S]*?-->/g, "");
  while ((match = pattern.exec(text)) !== null) {
    const loc = decodeXmlText(match[1].trim());
    const pathname = sitePathname(loc, { siteUrl });
    if (pathname !== null && isEngineeringPath(pathname)) found.push({ loc, pathname });
  }
  return found;
}

/** Files under public/ that the site would serve at an engineering address. */
function publicEngineeringFiles(builtFiles) {
  return [...toMap(builtFiles).keys()].filter((name) =>
    /^public\/engineering(?:[./]|$)/i.test(name),
  );
}

/** HTML files under public/, keyed by the address the site serves them at. */
function publicHtmlPages(builtFiles) {
  return [...toMap(builtFiles)]
    .filter(([name]) => /^public\/.+\.html?$/i.test(name))
    .map(([name, html]) => [name.slice("public".length), html]);
}

export function checkEngineeringState({
  articles = [],
  manifestPaths = [],
  pages = new Map(),
  sitemapXml = null,
  feedXml = null,
  expectedFeedXml = null,
  sentinel = TEST_SENTINEL,
  builtFiles,
  siteUrl = PRODUCTION_SITE_URL,
} = {}) {
  const errors = [];
  const approved = Array.isArray(articles) ? articles : [];
  const manifest = new Set(manifestPaths);
  const pageMap = toMap(pages);
  const linkPages = [...pageMap, ...publicHtmlPages(builtFiles)];
  const approvedSlugs = approved.map((article) => article.slug);

  if (typeof sitemapXml !== "string") {
    errors.push("built sitemap is missing");
  }
  const sitemap = typeof sitemapXml === "string" ? sitemapXml : "";
  const sitemapEngineering = engineeringSitemapPaths(sitemap, siteUrl);

  if (approved.length === 0) {
    for (const route of manifest) {
      if (isEngineeringPath(route)) {
        errors.push(
          `manifest contains ${route} with no approved engineering article`,
        );
      }
    }
    for (const route of pageMap.keys()) {
      if (isEngineeringPath(route)) {
        errors.push(
          `built HTML contains ${route} with no approved engineering article`,
        );
      }
    }
    for (const [route, html] of linkPages) {
      for (const href of findEngineeringLinks(html, { route, siteUrl })) {
        errors.push(
          `built HTML ${route} links to ${href} with no approved engineering article`,
        );
      }
    }
    for (const { loc } of sitemapEngineering) {
      errors.push(
        `sitemap includes ${loc} with no approved engineering article`,
      );
    }
    if (typeof feedXml === "string" && feedXml.length > 0) {
      errors.push(
        "built engineering feed exists with no approved engineering article",
      );
    }
    for (const name of publicEngineeringFiles(builtFiles)) {
      errors.push(`${name} is served with no approved engineering article`);
    }
  } else {
    for (const required of ["/engineering", "/engineering/feed.xml"]) {
      if (!manifest.has(required)) {
        errors.push(`manifest is missing ${required}`);
      }
    }
    const hasDynamicArticleRoute = manifest.has("/engineering/[slug]");
    for (const slug of approvedSlugs) {
      const route = `/engineering/${slug}`;
      if (!manifest.has(route) && !hasDynamicArticleRoute) {
        errors.push(`manifest is missing ${route}`);
      }
    }
    const allowedManifestRoutes = new Set([
      "/engineering",
      "/engineering/feed.xml",
      "/engineering/[slug]",
      ...approvedSlugs.map((slug) => `/engineering/${slug}`),
    ]);
    for (const route of manifest) {
      if (isEngineeringPath(route) && !allowedManifestRoutes.has(route)) {
        errors.push(`manifest contains unexpected engineering route ${route}`);
      }
    }

    if (!pageMap.has("/engineering")) {
      errors.push("built HTML is missing /engineering");
    }
    const expectedPages = new Set([
      "/engineering",
      ...approvedSlugs.map((slug) => `/engineering/${slug}`),
    ]);
    for (const route of pageMap.keys()) {
      if (isEngineeringPath(route) && !expectedPages.has(route)) {
        errors.push(`built HTML contains unexpected engineering route ${route}`);
      }
    }
    for (const article of approved) {
      const route = `/engineering/${article.slug}`;
      if (!pageMap.has(route)) {
        errors.push(`built HTML is missing ${route}`);
        continue;
      }
      const html = String(pageMap.get(route));
      const title = typeof article.title === "string" ? article.title : "";
      if (
        title &&
        !html.includes(title) &&
        !html.includes(escapeHtmlText(title))
      ) {
        errors.push(
          `built HTML for ${route} does not contain the title of ${article.slug}`,
        );
      }
    }

    const linkable = new Set([...expectedPages, "/engineering/feed.xml"]);
    for (const [route, html] of linkPages) {
      for (const href of findEngineeringLinks(html, { route, siteUrl })) {
        const pathname = sitePathname(href, { route, siteUrl });
        if (!linkable.has(withoutTrailingSlash(pathname))) {
          errors.push(`built HTML ${route} links to unlisted ${href}`);
        }
      }
    }
    const articleImages = new Set(
      approved.flatMap((article) =>
        (article.body ?? [])
          .filter((block) => block.type === "figure")
          .map((block) => `public${block.src}`),
      ),
    );
    for (const name of publicEngineeringFiles(builtFiles)) {
      if (!articleImages.has(name)) {
        errors.push(`${name} is served but no approved article shows it`);
      }
    }

    const indexHtml = pageMap.get("/engineering");
    if (typeof indexHtml === "string") {
      const linked = new Set(
        findEngineeringLinks(indexHtml, { route: "/engineering", siteUrl }).map((href) =>
          withoutTrailingSlash(sitePathname(href, { route: "/engineering", siteUrl })),
        ),
      );
      for (const slug of approvedSlugs) {
        if (!linked.has(`/engineering/${slug}`)) {
          errors.push(
            `index page /engineering does not link to /engineering/${slug}`,
          );
        }
      }
    }

    if (typeof feedXml !== "string" || feedXml.length === 0) {
      errors.push("built engineering feed /engineering/feed.xml is missing");
    } else if (typeof expectedFeedXml === "string") {
      if (
        feedXml.replace(/\r\n/g, "\n") !==
        expectedFeedXml.replace(/\r\n/g, "\n")
      ) {
        errors.push(
          "built engineering feed does not match publishedEngineeringArticles output",
        );
      }
    } else {
      for (const slug of approvedSlugs) {
        if (!feedXml.includes(`/engineering/${slug}`)) {
          errors.push(`built engineering feed is missing /engineering/${slug}`);
        }
      }
    }

    if (typeof sitemapXml === "string") {
      const actualSitemapPaths = new Set(
        sitemapEngineering.map(({ pathname }) => pathname),
      );
      const expectedSitemapPaths = new Set([
        "/engineering",
        ...approvedSlugs.map((slug) => `/engineering/${slug}`),
      ]);
      for (const pathname of expectedSitemapPaths) {
        if (!actualSitemapPaths.has(pathname)) {
          errors.push(`sitemap is missing ${pathname}`);
        }
      }
      for (const pathname of actualSitemapPaths) {
        if (!expectedSitemapPaths.has(pathname)) {
          errors.push(`sitemap includes unexpected engineering URL ${pathname}`);
        }
      }
    }
  }

  const files = new Map();
  if (builtFiles !== undefined) {
    for (const [name, content] of toMap(builtFiles)) files.set(name, content);
  } else {
    for (const [route, html] of pageMap) files.set(route, html);
    if (typeof sitemapXml === "string") files.set("sitemap.xml", sitemapXml);
    if (typeof feedXml === "string") files.set("engineering/feed.xml", feedXml);
  }
  if (typeof sentinel === "string" && sentinel.length > 0) {
    for (const [name, content] of files) {
      if (typeof content === "string" && content.includes(sentinel)) {
        errors.push(`built file ${name} contains the engineering test sentinel`);
      }
    }
  }

  return errors;
}

function resolveTsPath(basePath) {
  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    path.join(basePath, "index.ts"),
    path.join(basePath, "index.tsx"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export function loadTsModule(root, relativePath) {
  const cache = new Map();
  function load(filePath) {
    const resolved = resolveTsPath(filePath);
    if (!resolved) throw new Error(`Cannot resolve TypeScript module: ${filePath}`);
    if (cache.has(resolved)) return cache.get(resolved).exports;
    const source = readFileSync(resolved, "utf8");
    const compiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText;
    const mod = { exports: {} };
    cache.set(resolved, mod);
    const localRequire = (specifier) => {
      if (specifier.startsWith(".")) {
        return load(path.resolve(path.dirname(resolved), specifier));
      }
      if (specifier.startsWith("@/")) {
        return load(path.join(root, "src", specifier.slice(2)));
      }
      return require(specifier);
    };
    new Function("require", "module", "exports", compiled)(
      localRequire,
      mod,
      mod.exports,
    );
    return mod.exports;
  }
  return load(path.join(root, relativePath));
}

export function hasBuildOutput(root = DEFAULT_ROOT) {
  return (
    existsSync(path.join(root, ".next", "server", "app-paths-manifest.json")) &&
    existsSync(path.join(root, ".next", "server", "app"))
  );
}

export function checkBuildOutput(root = DEFAULT_ROOT) {
  if (!hasBuildOutput(root)) {
    return [
      "check-engineering-state: missing .next build output — run `npm run build` first",
    ];
  }
  return [];
}

async function walkFiles(directory, predicate, skipDirectory = () => false) {
  const results = [];
  if (!existsSync(directory)) return results;
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!skipDirectory(full)) {
        results.push(...(await walkFiles(full, predicate, skipDirectory)));
      }
    } else if (entry.isFile() && predicate(entry.name, full)) {
      results.push(full);
    }
  }
  return results;
}

function routeFromHtmlFile(serverAppDir, filePath) {
  const relative = path
    .relative(serverAppDir, filePath)
    .split(path.sep)
    .join("/");
  let route = relative.replace(/\.html$/, "");
  if (route === "index") return "/";
  if (route.endsWith("/index")) route = route.slice(0, -"/index".length);
  return `/${route}`;
}

async function collectBuiltPages(serverAppDir) {
  const pages = new Map();
  if (!existsSync(serverAppDir)) return pages;
  const files = await walkFiles(serverAppDir, (name) => name.endsWith(".html"));
  for (const file of files) {
    pages.set(routeFromHtmlFile(serverAppDir, file), await readFile(file, "utf8"));
  }
  return pages;
}

/** The built sitemap, or null when no candidate is a file that holds sitemap XML. */
export async function findSitemapXml(root) {
  const appDir = path.join(root, ".next", "server", "app");
  const names = ["sitemap.xml.body", "sitemap.xml"];
  const candidates = [
    ...names.map((name) => path.join(appDir, name)),
    path.join(root, ".next", "static", "sitemap.xml"),
    ...(await walkFiles(appDir, (name) => names.includes(name))),
  ];
  for (const candidate of candidates) {
    if (!statSync(candidate, { throwIfNoEntry: false })?.isFile()) continue;
    const xml = await readFile(candidate, "utf8");
    if (/<(?:urlset|sitemapindex)[\s>]/.test(xml)) return xml;
  }
  return null;
}

async function readBuiltEngineeringFeed(root) {
  const bodyPath = path.join(
    root,
    ".next",
    "server",
    "app",
    "engineering",
    "feed.xml.body",
  );
  if (existsSync(bodyPath)) return readFile(bodyPath, "utf8");
  const routeJs = path.join(
    root,
    ".next",
    "server",
    "app",
    "engineering",
    "feed.xml",
    "route.js",
  );
  if (existsSync(routeJs)) {
    const mod = await import(pathToFileURL(routeJs).href);
    if (typeof mod.GET === "function") {
      const response = await mod.GET();
      return await response.text();
    }
  }
  return null;
}

async function collectBuiltFiles(root) {
  const builtFiles = new Map();
  const nextDir = path.join(root, ".next");
  const cacheDir = path.join(nextDir, "cache");
  const files = await walkFiles(nextDir, () => true, (dir) => dir === cacheDir);
  for (const file of files) {
    builtFiles.set(
      path.relative(nextDir, file).split(path.sep).join("/"),
      await readFile(file, "utf8"),
    );
  }
  const publicDir = path.join(root, "public");
  for (const file of await walkFiles(publicDir, () => true)) {
    builtFiles.set(
      `public/${path.relative(publicDir, file).split(path.sep).join("/")}`,
      await readFile(file, "utf8"),
    );
  }
  return builtFiles;
}

export async function runEngineeringStateCheck(root = DEFAULT_ROOT) {
  const buildErrors = checkBuildOutput(root);
  if (buildErrors.length > 0) return buildErrors;

  const { engineeringArticles, publishedEngineeringArticles } = loadTsModule(
    root,
    "src/lib/content/engineering.ts",
  );
  const { renderEngineeringFeed } = loadTsModule(
    root,
    "src/lib/content/engineering-feed.ts",
  );
  const { siteUrl } = loadTsModule(root, "src/lib/content/navigation.ts");

  const articles = publishedEngineeringArticles(engineeringArticles);
  const expectedFeedXml =
    articles.length > 0 ? renderEngineeringFeed(articles, { siteUrl }) : null;

  const manifestPath = path.join(
    root,
    ".next",
    "server",
    "app-paths-manifest.json",
  );
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const manifestPaths = Object.keys(manifest).map(normalizeManifestPath);
  const serverAppDir = path.join(root, ".next", "server", "app");
  const pages = await collectBuiltPages(serverAppDir);
  const sitemapXml = await findSitemapXml(root);
  const feedXml = await readBuiltEngineeringFeed(root);
  const builtFiles = await collectBuiltFiles(root);

  return checkEngineeringState({
    articles,
    manifestPaths,
    pages,
    sitemapXml,
    feedXml,
    expectedFeedXml,
    sentinel: TEST_SENTINEL,
    builtFiles,
    siteUrl,
  });
}

async function main() {
  const errors = await runEngineeringStateCheck(DEFAULT_ROOT);
  if (errors.length > 0) {
    console.error("check-engineering-state: failed");
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
  }
  console.log(
    "check-engineering-state: passed (engineering routes, sitemap, feed, and sentinel state match) ✓",
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await main();
}
