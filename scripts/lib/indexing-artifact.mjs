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
// This module takes the expectation from the deployment target
// (`expectedIndexingPolicy`) and reads only the frozen artifact:
//   - `functions/robots.txt.prerender-fallback.body` (or `static/robots.txt`);
//   - every `functions/**/*.prerender-fallback.html` and the `static/*.html`
//     documents Next writes for 404/500;
//   - `functions/sitemap.xml.prerender-fallback.body` (or `static/sitemap.xml`);
//   - each page's `prerender-config.json` (`initialStatus`, `initialHeaders`,
//     `sourcePath`/`isDynamicRoute`) and `config.json` route headers.
//
// Dependency-free by design: the deploy job runs this too and installs no
// `node_modules`, so an HTML parser or YAML library would fail closed with
// `ERR_MODULE_NOT_FOUND` instead of judging the artifact.
//
// Fail-closed rules: a missing or duplicated robots/sitemap candidate, an
// unreadable page config, a page with no robots metadata, a sitemap entry
// without a page, or a `X-Robots-Tag` that blocks indexing in a Production
// artifact is a refusal.
//
// Documents served with status 404 (Next injects a bare `<meta name="robots"
// content="noindex">` and the root layout contributes its own meta) are judged
// by that injected noindex: a 404 is not indexable regardless of the layout.

import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { expectedIndexingPolicy } from "../../src/lib/indexing-policy.mjs";
import { headerBlocksIndexing, robotsPolicy } from "./robots-txt.mjs";

// Routes that must never become indexable, whatever the target. Each entry is
// reviewed; this list is not a place to silence an unexpected page.
const ALWAYS_NOINDEX = new Map([
  ["/_not-found", "Next.js not-found route must stay noindex"],
  [
    "/docs/soc2-mapping",
    "404 by design behind ENABLE_SOC2_MAPPING; the page declares robots index:false",
  ],
]);

// Prerendered documents that are not crawlable pages and carry no robots
// metadata of their own (they are served only for an unhandled error).
const NOT_A_PAGE = new Set(["/_global-error"]);

// Metadata names that change indexing, not just the generic one.
const ROBOTS_METAS = new Set([
  "robots",
  "googlebot",
  "googlebot-news",
  "googlebot-image",
  "bingbot",
  "yandex",
  "slurp",
  "duckduckbot",
  "baiduspider",
  "msnbot",
]);

const SITE_ORIGIN = "https://www.ledgerful.dev";
const PAGE_SUFFIX = ".prerender-fallback.html";
const STATIC_ROUTES = new Map([
  ["404.html", { route: "/_not-found", status: 404 }],
  ["500.html", { route: "/_global-error", status: 500 }],
]);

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

// Every candidate that exists, so a duplicate can be refused instead of one of
// them being picked silently. Two files are a real risk: a hand-added
// `public/robots.txt` would be served by one route and inspected by the other.
async function candidates(output, paths) {
  const found = [];
  for (const candidate of paths) {
    const bytes = await readIfPresent(path.join(output, candidate));
    if (bytes !== null) found.push({ path: candidate, bytes });
  }
  return found;
}

// Tolerant `<meta ...>` scanner. The input is Next's own output, so a full HTML
// parser buys nothing a small attribute reader does not, and it keeps the
// deploy path dependency-free.
const META_TAG = /<meta\b([^>]*)>/gi;
const ATTRIBUTE = /([^\s"'<>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;

function metaTags(html) {
  const tags = [];
  for (const match of html.matchAll(META_TAG)) {
    const attributes = {};
    for (const attribute of match[1].matchAll(ATTRIBUTE)) {
      attributes[attribute[1].toLowerCase()] = attribute[2] ?? attribute[3] ?? attribute[4] ?? "";
    }
    tags.push(attributes);
  }
  return tags;
}

function robotsMetas(html) {
  return metaTags(html)
    .filter((tag) => ROBOTS_METAS.has(String(tag.name ?? "").toLowerCase()))
    .map((tag) => ({
      name: String(tag.name).toLowerCase(),
      directives: String(tag.content ?? "")
        .split(",")
        .map((token) => token.trim().toLowerCase())
        .filter(Boolean),
    }));
}

function isIndexable(directives) {
  return directives.includes("index") && !directives.includes("noindex");
}

function isFollowable(directives) {
  return directives.includes("follow") && !directives.includes("nofollow");
}

function routeFor(relative) {
  const withoutSuffix = relative.slice(0, -PAGE_SUFFIX.length);
  const withoutIndex = withoutSuffix === "index" ? "" : withoutSuffix.replace(/\/index$/, "");
  return `/${withoutIndex}`;
}

async function readConfig(file, failures) {
  const bytes = await readIfPresent(file);
  if (bytes === null) {
    failures.push(`${file.split(path.sep).slice(-2).join("/")} has no prerender config`);
    return null;
  }
  try {
    const parsed = JSON.parse(bytes.toString("utf8"));
    if (!parsed || typeof parsed !== "object") throw new Error("not a JSON object");
    return parsed;
  } catch (error) {
    failures.push(`${path.basename(file)} cannot be parsed: ${error.message}`);
    return null;
  }
}

async function collectPages(output, failures) {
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
      const route = routeFor(relative);
      const config = await readConfig(
        path.join(path.dirname(full), `${path.basename(full, PAGE_SUFFIX)}.prerender-config.json`),
        failures,
      );
      pages.push({
        route,
        path: relativeTo(output, full),
        bytes: await readFile(full),
        // A concrete instance of a dynamic route (`/ledger/[txId]`) is
        // crawlable but is not a sitemap entry; both signals are read from the
        // build rather than guessed from the URL.
        dynamic: Boolean(config?.isDynamicRoute) || String(config?.sourcePath ?? "").includes("["),
        status: config?.initialStatus === 404 ? 404 : config?.initialStatus === 500 ? 500 : 200,
        headers: config?.initialHeaders && typeof config.initialHeaders === "object" ? config.initialHeaders : {},
      });
    }
  };
  await walk(root);
  return pages;
}

async function collectStatic(output) {
  const root = path.join(output, "static");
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
      if (entry.isSymbolicLink()) continue;
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
        continue;
      }
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".html")) continue;
      const relative = relativeTo(path.join(output, "static"), full);
      const known = STATIC_ROUTES.get(relative);
      pages.push({
        route: known ? known.route : `/${relative.replace(/\.html$/i, "")}`,
        path: relativeTo(output, full),
        bytes: await readFile(full),
        status: known ? known.status : null,
        // Static documents other than 404/500 are copied from `public/` and
        // carry no layout metadata; they are recorded but not judged, so a
        // utility page cannot fail the gate for lacking robots metadata.
        other: !known,
        headers: {},
      });
    }
  };
  await walk(root);
  return pages;
}

function sitemapRoutes(body, origin) {
  if (/<sitemapindex\b/i.test(body)) {
    return { error: "sitemap.xml is a sitemap index, not a urlset" };
  }
  const routes = [];
  for (const match of body.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
    const url = match[1];
    if (url !== origin && !url.startsWith(`${origin}/`)) {
      return { error: `sitemap entry ${JSON.stringify(url)} is not under ${origin}` };
    }
    const withoutSlash = url.slice(origin.length).replace(/\/+$/, "");
    routes.push(withoutSlash === "" ? "/" : withoutSlash);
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

  const robotsCandidates = await candidates(output, [
    "functions/robots.txt.prerender-fallback.body",
    "static/robots.txt",
  ]);
  if (robotsCandidates.length === 0) {
    failures.push("no robots.txt in the frozen artifact (looked for functions/robots.txt.prerender-fallback.body and static/robots.txt)");
  } else if (robotsCandidates.length > 1) {
    failures.push(`robots.txt exists at more than one path (${robotsCandidates.map((candidate) => candidate.path).join(", ")}); the served file is ambiguous`);
  }
  const robots = robotsCandidates[0] ?? null;

  const sitemapCandidates = await candidates(output, [
    "functions/sitemap.xml.prerender-fallback.body",
    "static/sitemap.xml",
  ]);
  if (sitemapCandidates.length > 1) {
    failures.push(`sitemap.xml exists at more than one path (${sitemapCandidates.map((candidate) => candidate.path).join(", ")}); the served file is ambiguous`);
  }
  const sitemap = sitemapCandidates[0] ?? null;

  const pages = [...(await collectPages(output, failures)), ...(await collectStatic(output))];
  if (!pages.some((page) => !page.other)) {
    failures.push("the frozen artifact contains no prerendered pages");
  }

  // 1. robots.txt must state the target's policy and nothing contradictory.
  let policy = null;
  if (robots) {
    policy = robotsPolicy(robots.bytes.toString("utf8"));
    if (expected.allowed) {
      if (!policy.allowsRoot) failures.push(`robots.txt does not allow "/" for ${target}`);
      if (policy.blocksRoot) failures.push(`robots.txt blocks "/" for ${target}`);
    } else {
      if (!policy.blocksRoot) failures.push(`robots.txt does not disallow "/" for ${target}`);
      if (policy.allowsRoot) failures.push(`robots.txt allows "/" for ${target}`);
    }
  }

  // 2. Every page must agree with the policy.
  const pageRoutes = new Set(pages.filter((page) => !page.other).map((page) => page.route));
  const blockedHeaders = [];
  for (const page of pages) {
    if (page.other) continue;
    const metas = robotsMetas(page.bytes.toString("utf8"));

    for (const [key, value] of Object.entries(page.headers)) {
      if (key.toLowerCase() === "x-robots-tag" && headerBlocksIndexing(String(value))) {
        blockedHeaders.push(`${page.path}: ${key}: ${value}`);
      }
    }

    // A 404 is not indexable. Next injects a bare `<meta name="robots"
    // content="noindex">`; the root layout's own meta may say index,follow in a
    // Production build, so requiring "no indexable meta at all" would refuse a
    // correct artifact.
    if (page.status === 404) {
      if (!metas.some((meta) => meta.directives.includes("noindex"))) {
        failures.push(`${page.route} is served as 404 but carries no noindex metadata`);
      }
      continue;
    }
    if (page.status === 500 || NOT_A_PAGE.has(page.route)) continue;

    if (metas.length === 0) {
      failures.push(`${page.path} (${page.route}) has no robots metadata`);
      continue;
    }

    if (ALWAYS_NOINDEX.has(page.route)) {
      if (!metas.some((meta) => meta.directives.includes("noindex"))) {
        failures.push(`${page.route} must stay noindex but declares ${JSON.stringify(metas.map((meta) => meta.directives.join(",")).join(" / "))}`);
      }
      continue;
    }

    if (expected.allowed) {
      for (const meta of metas) {
        if (!isIndexable(meta.directives) || !isFollowable(meta.directives)) {
          failures.push(`${page.route} is not indexable: ${meta.name}=${JSON.stringify(meta.directives.join(", "))}`);
        }
      }
    } else {
      for (const meta of metas) {
        if (!meta.directives.includes("noindex") || meta.directives.includes("index")) {
          failures.push(`${page.route} is indexable on ${target}: ${meta.name}=${JSON.stringify(meta.directives.join(", "))}`);
        }
      }
    }
  }

  // Route-level `X-Robots-Tag` headers that block indexing.
  const outputConfig = await readIfPresent(path.join(output, "config.json"));
  if (outputConfig) {
    try {
      const parsed = JSON.parse(outputConfig.toString("utf8"));
      for (const entry of Array.isArray(parsed.headers) ? parsed.headers : []) {
        for (const header of Array.isArray(entry?.headers) ? entry.headers : []) {
          if (String(header?.key ?? "").toLowerCase() === "x-robots-tag" && headerBlocksIndexing(String(header?.value ?? ""))) {
            blockedHeaders.push(`config.json ${JSON.stringify(entry?.source ?? "")}: x-robots-tag: ${header.value}`);
          }
        }
      }
    } catch (error) {
      failures.push(`config.json cannot be parsed: ${error.message}`);
    }
  }
  if (expected.allowed) {
    for (const blocked of blockedHeaders) {
      failures.push(`a blocking X-Robots-Tag header contradicts ${target}: ${blocked}`);
    }
  }

  // 3. A Production sitemap must advertise exactly the crawlable pages. It is
  //    the discovery surface: an omitted page is invisible and an
  //    excluded/noindex page advertises something that contradicts robots.
  let sitemapCount = 0;
  let sitemapOrigin = null;
  if (expected.allowed) {
    if (!sitemap) {
      failures.push("no sitemap.xml in the frozen Production artifact");
    } else {
      // The canonical origin is a launch-gate fact (0027), not something the
      // artifact gets to redefine: a build with a wrong NEXT_PUBLIC_SITE_URL
      // would otherwise emit a self-consistent robots+sitemap pair on the wrong
      // host and pass, while no page of the real site is advertised.
      const declared = policy?.sitemaps?.[0];
      if (declared) {
        let declaredOrigin = null;
        try {
          declaredOrigin = new URL(declared).origin;
        } catch {
          failures.push(`robots.txt advertises an unparsable sitemap URL ${JSON.stringify(declared)}`);
        }
        if (declaredOrigin && declaredOrigin !== SITE_ORIGIN) {
          failures.push(`robots.txt advertises its sitemap on ${declaredOrigin}, expected ${SITE_ORIGIN}`);
        }
      }
      sitemapOrigin = SITE_ORIGIN;
      const parsed = sitemapRoutes(sitemap.bytes.toString("utf8"), sitemapOrigin);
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
          .filter(
            (page) =>
              !page.other &&
              page.status === 200 &&
              !page.dynamic &&
              !NOT_A_PAGE.has(page.route) &&
              !ALWAYS_NOINDEX.has(page.route),
          )
          .map((page) => page.route);
        for (const route of crawlable) {
          if (!seen.has(route)) failures.push(`${route} is prerendered and indexable but missing from sitemap.xml`);
        }
      }
    }
  }

  const judged = pages.filter((page) => !page.other).sort((left, right) => (left.route < right.route ? -1 : left.route > right.route ? 1 : 0));
  const pageDigest = sha256(
    judged.map((page) => `${page.route}\t${sha256(page.bytes)}`).join("\n"),
  );

  return {
    ok: failures.length === 0,
    failures,
    evidence: {
      target,
      expected: { allowed: expected.allowed, reason: expected.reason },
      artifact: {
        robots: robots
          ? {
              path: robots.path,
              sha256: sha256(robots.bytes),
              allowsRoot: policy.allowsRoot,
              blocksRoot: policy.blocksRoot,
              groups: policy.groups,
            }
          : null,
        sitemap: sitemap
          ? { path: sitemap.path, sha256: sha256(sitemap.bytes), routes: sitemapCount, origin: sitemapOrigin }
          : null,
        pages: { count: judged.length, sha256: pageDigest },
        staticPages: pages.filter((page) => page.other).map((page) => page.path),
        blockedHeaders,
      },
    },
  };
}
