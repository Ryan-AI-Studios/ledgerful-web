/**
 * check-sitemap.mjs — route-registry completeness + sitemap hygiene (0097).
 *
 * Oracle: post-build `.next/server/app-paths-manifest.json` (pages + API/handlers).
 * Fail closed if the manifest is missing — never fall back to a page.tsx glob.
 * Requires `npm run build` first (CI already orders build → check:truth).
 */
import { existsSync, readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "./check-engineering-state.mjs";
import { compareSitemapRoutes } from "./lib/internal-links.mjs";

const DEFAULT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

/**
 * Normalize app-paths-manifest keys to URL paths.
 * "/page" → "/"
 * "/docs/security/page" → "/docs/security"
 * "/api/waitlist/route" → "/api/waitlist"
 * "/ledger/[txId]/page" → "/ledger/[txId]"
 * "/changelog/feed.xml/route" → "/changelog/feed.xml"
 */
export function normalizeManifestPath(key) {
  let p = key.startsWith("/") ? key : `/${key}`;
  if (p.endsWith("/page")) {
    p = p.slice(0, -"/page".length) || "/";
  } else if (p.endsWith("/route")) {
    p = p.slice(0, -"/route".length) || "/";
  }
  if (p === "") p = "/";
  return p;
}

export function validateManifestCoverage({
  manifestKeys,
  indexableRoutes,
  excludedRoutes,
}) {
  const errors = [];
  const indexable = new Set(indexableRoutes);
  const excluded = new Set(
    excludedRoutes.map((entry) => (typeof entry === "string" ? entry : entry.route)),
  );
  const covered = new Set([...indexable, ...excluded]);
  const manifestRoutes = new Set();
  for (const key of manifestKeys) {
    const route = normalizeManifestPath(key);
    manifestRoutes.add(route);
    if (!covered.has(route)) {
      errors.push(
        `Routes present in app-paths-manifest but in neither indexableRoutes nor excludedRoutes: ${route} (manifest key: ${key})`,
      );
    }
  }
  for (const route of indexable) {
    if (excluded.has(route)) {
      errors.push(`Route ${route} is simultaneously indexable and excluded.`);
    }
  }
  for (const route of covered) {
    if (!manifestRoutes.has(route)) {
      errors.push(`Registered route is missing from app-paths-manifest: ${route}`);
    }
  }
  return errors;
}

export function validateSitemapXml({
  sitemapXml,
  siteUrl,
  indexableRoutes,
  excludedRoutes,
}) {
  const errors = [];
  if (sitemapXml.includes("#")) errors.push("sitemap must not contain fragment URLs");
  if (sitemapXml.includes("/docs/soc2-mapping")) {
    errors.push("sitemap must not include /docs/soc2-mapping (404 by design)");
  }
  if (/<lastmod[\s>]/i.test(sitemapXml)) {
    errors.push(
      "sitemap must not include <lastmod> (intentionally omitted — wrong dates are worse than none)",
    );
  }
  errors.push(
    ...compareSitemapRoutes({
      xml: sitemapXml,
      siteUrl,
      baseUrl: siteUrl,
      indexableRoutes,
      excludedRoutes,
    }),
  );
  return [...new Set(errors)];
}

async function findSitemapXml(root) {
  const candidates = [
    path.join(root, ".next", "server", "app", "sitemap.xml.body"),
    path.join(root, ".next", "server", "app", "sitemap.xml"),
    path.join(root, ".next", "static", "sitemap.xml"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  const appDir = path.join(root, ".next", "server", "app");
  if (!existsSync(appDir)) return null;
  const stack = [appDir];
  while (stack.length) {
    const dir = stack.pop();
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.name.startsWith("sitemap.xml")) return full;
    }
  }
  return null;
}

export async function checkSitemap(root = DEFAULT_ROOT) {
  const manifestPath = path.join(root, ".next", "server", "app-paths-manifest.json");
  if (!existsSync(manifestPath)) {
    return {
      manifestCount: 0,
      indexableCount: 0,
      errors: ["check-sitemap: missing .next/server/app-paths-manifest.json — run `npm run build` first"],
    };
  }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const { indexableRoutes, excludedRoutes } = loadTsModule(root, "src/lib/content/routes.ts");
  const { engineeringArticles, publishedEngineeringArticles } = loadTsModule(
    root,
    "src/lib/content/engineering.ts",
  );
  const published = publishedEngineeringArticles(engineeringArticles);
  const conditionalIndexable =
    published.length === 0
      ? []
      : ["/engineering", ...published.map((article) => `/engineering/${article.slug}`)];
  const expectedIndexable = [...indexableRoutes, ...conditionalIndexable];
  const expectedExcluded = excludedRoutes.map((entry) => entry.route);
  if (published.length > 0) {
    for (const route of ["/engineering/[slug]", "/engineering/feed.xml"]) {
      if (!expectedExcluded.includes(route)) expectedExcluded.push(route);
    }
  }

  const manifestRoutes = new Set(Object.keys(manifest).map(normalizeManifestPath));
  const dynamicEngineering = published.length > 0 && manifestRoutes.has("/engineering/[slug]");
  const manifestIndexable = dynamicEngineering
    ? expectedIndexable.filter(
        (route) => !published.some((article) => route === `/engineering/${article.slug}`),
      )
    : expectedIndexable;
  const errors = validateManifestCoverage({
    manifestKeys: Object.keys(manifest),
    indexableRoutes: manifestIndexable,
    excludedRoutes: expectedExcluded,
  });

  const sitemapFile = await findSitemapXml(root);
  if (!sitemapFile) {
    errors.push("Built sitemap.xml not found under .next — run `npm run build` first");
    return { manifestCount: Object.keys(manifest).length, indexableCount: expectedIndexable.length, errors };
  }
  const sitemapXml = await readFile(sitemapFile, "utf8");
  const { siteUrl } = loadTsModule(root, "src/lib/content/navigation.ts");
  errors.push(
    ...validateSitemapXml({
      sitemapXml,
      siteUrl,
      indexableRoutes: expectedIndexable,
      excludedRoutes: expectedExcluded,
    }),
  );
  return {
    manifestCount: Object.keys(manifest).length,
    indexableCount: expectedIndexable.length,
    errors,
  };
}

async function main() {
  const result = await checkSitemap();
  if (result.errors.length > 0) {
    console.error("check-sitemap: failed");
    for (const error of result.errors) console.error(`  - ${error}`);
    process.exit(1);
  }
  console.log(
    `check-sitemap: all assertions passed ✓ (${result.manifestCount} manifest paths, ${result.indexableCount} indexable)`,
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await main();
}
