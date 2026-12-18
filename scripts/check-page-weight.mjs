/**
 * check-page-weight.mjs
 *
 * Reads the built HTML under .next/server/app for each page listed in
 * scripts/data/page-weight.json, finds the scripts that page loads first,
 * compresses each distinct script file with gzip level 9 and prints the total
 * for the page. Shared files on a page are counted once.
 *
 * When a page limit is null the check prints the measured size and says
 * "no limit recorded yet". A missing listed page, a missing script file or a
 * measured size above a recorded limit makes the check exit nonzero.
 *
 * The validation functions live in scripts/lib/page-weight.mjs and take data
 * directly so tests need no build output.
 */
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_COMPRESSION,
  evaluatePageWeights,
  extractInitialScriptUrls,
  scriptPathBelowStatic,
} from "./lib/page-weight.mjs";

const DEFAULT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

function routeFromHtmlRelativePath(relativePath) {
  let route = relativePath.replaceAll("\\", "/").replace(/\.html$/, "");
  if (route === "index") return "/";
  if (route.endsWith("/index")) route = route.slice(0, -"/index".length);
  return `/${route}`;
}

async function collectBuiltPages(serverAppDir) {
  const pages = new Map();
  if (!existsSync(serverAppDir)) return pages;
  async function walk(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile() && entry.name.endsWith(".html")) {
        const relative = path.relative(serverAppDir, full);
        pages.set(routeFromHtmlRelativePath(relative), await readFile(full, "utf8"));
      }
    }
  }
  await walk(serverAppDir);
  return pages;
}

export async function runPageWeightCheck(root = DEFAULT_ROOT) {
  const dataPath = path.join(root, "scripts", "data", "page-weight.json");
  const data = JSON.parse(await readFile(dataPath, "utf8"));
  const compression = data.compression ?? DEFAULT_COMPRESSION;
  const limits = Array.isArray(data.pages)
    ? data.pages.map((entry) => ({
        route: entry.route,
        limitBytes: entry.limitBytes ?? null,
      }))
    : Object.entries(data.pages ?? {}).map(([route, value]) => ({
        route,
        limitBytes:
          value && typeof value === "object" ? value.limitBytes ?? value.limit ?? null : value ?? null,
      }));

  const serverAppDir = path.join(root, ".next", "server", "app");
  const staticDir = path.join(root, ".next", "static");
  const pages = await collectBuiltPages(serverAppDir);
  if (pages.size === 0) {
    return {
      results: [],
      errors: [
        "No built pages found under .next/server/app. Run `npm run build` first.",
      ],
      ok: false,
      compression,
    };
  }

  const scriptFiles = new Map();
  const wantedUrls = new Set();
  for (const html of pages.values()) {
    for (const url of extractInitialScriptUrls(html)) wantedUrls.add(url);
  }
  for (const url of wantedUrls) {
    const relative = scriptPathBelowStatic(url);
    if (!relative) continue;
    const file = path.join(staticDir, relative);
    if (!existsSync(file)) continue;
    scriptFiles.set(url, await readFile(file));
  }

  const result = evaluatePageWeights({ pages, limits, scriptFiles, compression });
  return { ...result, compression };
}

async function main() {
  let outcome;
  try {
    outcome = await runPageWeightCheck(DEFAULT_ROOT);
  } catch (error) {
    console.error(
      `check-page-weight: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }

  for (const result of outcome.results) {
    console.log(result.message);
  }
  if (!outcome.ok) {
    console.error("\ncheck-page-weight: failed");
    const seen = new Set();
    for (const error of outcome.errors) {
      if (seen.has(error)) continue;
      seen.add(error);
      console.error(`  - ${error}`);
    }
    process.exit(1);
  }
  console.log(
    `check-page-weight: passed (${outcome.results.length} pages, ${outcome.compression}) ✓`,
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await main();
}
