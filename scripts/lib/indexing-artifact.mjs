// Verify the search-indexing policy of a *frozen* prebuilt Vercel output.
//
// Why this exists: the 2026-12-10 Production attempt shipped an artifact built
// from `target=production` that served `Disallow: /` and
// `noindex, nofollow, nocache`. The pre-existing check derived its expectation
// from the same environment the build used, so an unset `VERCEL_ENV` made it
// assert noindex and pass; it also read `.next/` (the in-place build) rather
// than the tree that gets uploaded. A gate that copies its expectation from the
// thing it is checking cannot catch this class of defect.
//
// This module therefore takes the expectation from the deployment target
// (`expectedIndexingPolicy`) and reads only the frozen artifact:
//   - `functions/robots.txt.prerender-fallback.body` (or `static/robots.txt`);
//   - every prerendered page `*.prerender-fallback.html`;
//   - `functions/sitemap.xml.prerender-fallback.body` (or `static/sitemap.xml`).
// It fails closed: a missing file, an unparsable page, a page with no robots
// metadata, or a sitemap entry without a page is a refusal.
//
// What "allowed" means, for production:
//   - robots.txt allows `/` and does not disallow `/`;
//   - every prerendered page carries an indexable robots meta;
//   - every sitemap URL resolves to a prerendered page, and the sitemap lists
//     exactly the crawlable pages (no omissions, no exclusions);
//   - the deliberate exclusions (`/_not-found`, `/docs/soc2-mapping`) stay
//     noindex whenever they are present.
// For preview the expectation flips: robots disallows `/` and every page is
// noindex.

import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "parse5";
import { expectedIndexingPolicy } from "../../src/lib/indexing-policy.mjs";

// Routes that must never become indexable, whatever the target. Each entry is
// reviewed; this list is not a place to silence an unexpected page.
const ALWAYS_NOINDEX = new Map([
  [
    "/_not-found",
    "Next.js not-found route must stay noindex",
  ],
  [
    "/docs/soc2-mapping",
    "404 by design behind ENABLE_SOC2_MAPPING; the page declares robots index:false",
  ],
]);

// Prerendered documents that are not crawlable pages and carry no robots
// metadata of their own (they are served only for an unhandled error).
const NOT_A_PAGE = new Set(["/_global-error"]);

const SITE_ORIGIN = "https://www.ledgerful.dev";
const PAGE_SUFFIX = ".prerender-fallback.html";

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function readIfPresent(file) {
  try {
    return await readFile(file);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function relativeTo(output, file) {
  return path.relative(output, file).split(path.sep).join("/");
}

async function firstPresent(output, candidates) {
  for (const candidate of candidates) {
    const bytes = await readIfPresent(path.join(output, candidate));
    if (bytes !== null) return { path: candidate, bytes };
  }
  return null;
}

// Route for a prerendered document: `index.prerender-fallback.html` is `/`,
// `docs/cli.prerender-fallback.html` is `/docs/cli`.
function routeFor(relative) {
  const withoutSuffix = relative.slice(0, -PAGE_SUFFIX.length);
  const withoutIndex = withoutSuffix === "index" ? "" : withoutSuffix.replace(/\/index$/, "");
  return `/${withoutIndex}`;
}

async function sourcePattern(full) {
  const config = path.join(
    path.dirname(full),
    `${path.basename(full, PAGE_SUFFIX)}.prerender-config.json`,
  );
  const bytes = await readIfPresent(config);
  if (bytes === null) return null;
  try {
    const parsed = JSON.parse(bytes.toString("utf8"));
    return typeof parsed.sourcePath === "string" ? parsed.sourcePath : null;
  } catch {
    return null;
  }
}

async function collectPages(output) {
  const root = path.join(output, "functions");
  const pages = [];
  const walk = async (directory) => {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (error.code === "ENOENT") return;
      throw error;
    }
    for (const entry of entries) {
      // Skip symlinks outright: the archive is packed with --dereference, so a
      // link here would mean the check and the upload see different bytes.
      if (entry.isSymbolicLink()) continue;
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith(PAGE_SUFFIX)) continue;
      const relative = relativeTo(root, full);
      const pattern = await sourcePattern(full);
      pages.push({
        route: routeFor(relative),
        path: relativeTo(output, full),
        bytes: await readFile(full),
        // A concrete instance of a dynamic route (`/ledger/[txId]`) is
        // crawlable but is not a sitemap entry; the pattern is declared by the
        // build, not guessed from the URL.
        dynamic: typeof pattern === "string" && pattern.includes("["),
      });
    }
  };
  await walk(root);
  pages.sort((left, right) => (left.route < right.route ? -1 : left.route > right.route ? 1 : 0));
  return pages;
}

// Every `<meta name="robots">` value on the page. Next can emit one from the
// page and one from the layout; all of them have to agree with the policy.
function robotsMeta(html) {
  const document = parse(html);
  const values = [];
  const stack = [document];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node?.nodeName === "meta" && Array.isArray(node.attrs)) {
      const name = node.attrs.find((attribute) => attribute.name === "name");
      if (name?.value?.toLowerCase() === "robots") {
        const content = node.attrs.find((attribute) => attribute.name === "content");
        values.push((content?.value ?? "").toLowerCase());
      }
    }
    if (Array.isArray(node?.childNodes)) stack.push(...node.childNodes);
  }
  return values;
}

function isIndexable(value) {
  return /\bindex\b/.test(value) && !/\bnoindex\b/.test(value);
}

function isFollowable(value) {
  return /\bfollow\b/.test(value) && !/\bnofollow\b/.test(value);
}

function sitemapRoutes(body) {
  const routes = [];
  for (const match of body.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
    const url = match[1];
    if (!url.startsWith(`${SITE_ORIGIN}/`) && url !== SITE_ORIGIN) {
      return { error: `sitemap entry ${JSON.stringify(url)} is not under ${SITE_ORIGIN}` };
    }
    const route = url.slice(SITE_ORIGIN.length) || "/";
    if (!route.startsWith("/")) {
      return { error: `sitemap entry ${JSON.stringify(url)} has no usable path` };
    }
    routes.push(route);
  }
  return { routes };
}

/**
 * Verify one frozen output tree against the target's indexing intent.
 *
 * @param {{output: string, target: string}} options
 * @returns {Promise<{ok: boolean, failures: string[], evidence: object}>}
 */
export async function verifyIndexingArtifact({ output, target }) {
  const expected = expectedIndexingPolicy(target);
  const failures = [];

  const robots = await firstPresent(output, [
    "functions/robots.txt.prerender-fallback.body",
    "static/robots.txt",
  ]);
  if (!robots) {
    failures.push("no robots.txt in the frozen artifact (looked for functions/robots.txt.prerender-fallback.body and static/robots.txt)");
  }

  const sitemap = await firstPresent(output, [
    "functions/sitemap.xml.prerender-fallback.body",
    "static/sitemap.xml",
  ]);

  const pages = await collectPages(output);
  if (pages.length === 0) {
    failures.push("the frozen artifact contains no prerendered pages");
  }

  const pageRoutes = new Set(pages.map((page) => page.route));

  // 1. robots.txt must state the target's policy and nothing contradictory.
  if (robots) {
    const body = robots.bytes.toString("utf8");
    const allowsRoot = /^Allow:\s*\/\s*$/m.test(body);
    const disallowsRoot = /^Disallow:\s*\/\s*$/m.test(body);
    if (expected.allowed) {
      if (!allowsRoot) failures.push(`robots.txt does not allow "/" for ${target}`);
      if (disallowsRoot) failures.push(`robots.txt disallows "/" for ${target}`);
    } else {
      if (!disallowsRoot) failures.push(`robots.txt does not disallow "/" for ${target}`);
      if (allowsRoot) failures.push(`robots.txt allows "/" for ${target}`);
    }
  }

  // 2. Every prerendered page must agree with the policy.
  for (const page of pages) {
    if (NOT_A_PAGE.has(page.route)) continue;
    const values = robotsMeta(page.bytes.toString("utf8"));
    const mustBeNoindex = ALWAYS_NOINDEX.has(page.route) || !expected.allowed;
    if (values.length === 0) {
      failures.push(`${page.path} (${page.route}) has no robots metadata`);
      continue;
    }
    if (mustBeNoindex) {
      if (values.some((value) => isIndexable(value))) {
        failures.push(`${page.route} must stay noindex but declares ${JSON.stringify(values.join(" / "))}`);
      }
      continue;
    }
    if (values.some((value) => !isIndexable(value) || !isFollowable(value))) {
      failures.push(`${page.route} is not indexable: ${JSON.stringify(values.join(" / "))}`);
    }
  }

  // 3. A Production sitemap must advertise exactly the crawlable pages. It is
  //    the discovery surface: an omitted page is invisible and an
  //    excluded/noindex page advertises something that contradicts robots.
  let sitemapCount = 0;
  if (expected.allowed) {
    if (!sitemap) {
      failures.push("no sitemap.xml in the frozen Production artifact");
    } else {
      const parsed = sitemapRoutes(sitemap.bytes.toString("utf8"));
      if (parsed.error) {
        failures.push(parsed.error);
      } else {
        sitemapCount = parsed.routes.length;
        if (sitemapCount === 0) failures.push("sitemap.xml lists no routes");
        const seen = new Set();
        for (const route of parsed.routes) {
          if (seen.has(route)) {
            failures.push(`sitemap.xml lists ${route} more than once`);
            continue;
          }
          seen.add(route);
          if (!pageRoutes.has(route)) {
            failures.push(`sitemap.xml advertises ${route}, which has no prerendered page`);
            continue;
          }
          if (ALWAYS_NOINDEX.has(route)) {
            failures.push(`sitemap.xml advertises ${route}, which must stay noindex`);
          }
        }
        const crawlable = pages
          .filter((page) => !page.dynamic && !NOT_A_PAGE.has(page.route) && !ALWAYS_NOINDEX.has(page.route))
          .map((page) => page.route);
        for (const route of crawlable) {
          if (!seen.has(route)) failures.push(`${route} is prerendered and indexable but missing from sitemap.xml`);
        }
      }
    }
  }

  const pageDigest = sha256(
    pages.map((page) => `${page.route}\t${sha256(page.bytes)}`).join("\n"),
  );

  return {
    ok: failures.length === 0,
    failures,
    evidence: {
      target,
      expected: { allowed: expected.allowed, reason: expected.reason },
      artifact: {
        robots: robots ? { path: robots.path, sha256: sha256(robots.bytes) } : null,
        sitemap: sitemap ? { path: sitemap.path, sha256: sha256(sitemap.bytes), routes: sitemapCount } : null,
        pages: { count: pages.length, sha256: pageDigest },
      },
    },
  };
}
