import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  buildContextVerdict,
  expectedIndexingPolicy,
} from "../src/lib/indexing-policy.mjs";
import { verifyIndexingArtifact } from "../scripts/lib/indexing-artifact.mjs";

// The exact bytes the 2026-12-10 Production artifact served: the fail-safe
// policy baked into a `target=production` build. This is the regression the
// gate exists to refuse.
const NOINDEX_ROBOTS = "User-Agent: *\nDisallow: /\n\nSitemap: https://www.ledgerful.dev/sitemap.xml\n";
const ALLOW_ROBOTS = "User-Agent: *\nAllow: /\n\nSitemap: https://www.ledgerful.dev/sitemap.xml\n";
const NOINDEX_META = '<meta name="robots" content="noindex, nofollow, nocache"/>';
const INDEX_META = '<meta name="robots" content="index, follow"/>';

const DEFAULT_PAGES = ["/", "/architecture", "/ledger", "/_not-found"];

function pageHtml(meta) {
  return `<!doctype html><html><head>${meta}</head><body>page</body></html>`;
}

function sitemapXml(routes) {
  const urls = routes
    .map((route) => `<url><loc>https://www.ledgerful.dev${route === "/" ? "" : route}</loc></url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

async function writeArtifact(root, options) {
  const output = path.join(root, ".vercel", "output");
  const functions = path.join(output, "functions");
  await mkdir(functions, { recursive: true });
  const pages = options.pages ?? DEFAULT_PAGES;
  const indexableMeta = options.indexing ? INDEX_META : NOINDEX_META;
  const pageMeta = options.pageMeta ?? {};
  for (const route of pages) {
    const relative = route === "/" ? "index" : route.slice(1);
    const stem = path.join(functions, relative.split("/").join(path.sep));
    const target = `${stem}.prerender-fallback.html`;
    await mkdir(path.dirname(target), { recursive: true });
    // The not-found route is a deliberate exclusion: it stays noindex even in a
    // Production artifact, like the real output.
    const meta = pageMeta[route] ?? (route === "/_not-found" ? NOINDEX_META : indexableMeta);
    await writeFile(target, pageHtml(meta));
    const sourcePath = options.sourcePath?.[route];
    await writeFile(
      `${stem}.prerender-config.json`,
      JSON.stringify({
        type: "Prerender",
        isDynamicRoute: false,
        ...(sourcePath ? { sourcePath } : {}),
      }),
    );
  }
  if (!options.omitRobots) {
    await writeFile(
      path.join(functions, "robots.txt.prerender-fallback.body"),
      options.robots ?? (options.indexing ? ALLOW_ROBOTS : NOINDEX_ROBOTS),
    );
  }
  if (!options.omitSitemap) {
    await writeFile(
      path.join(functions, "sitemap.xml.prerender-fallback.body"),
      options.sitemap ?? sitemapXml(options.sitemapRoutes ?? pages.filter((route) => route !== "/_not-found")),
    );
  }
  return output;
}

async function withArtifact(options, run) {
  const root = await mkdtemp(path.join(tmpdir(), "indexing-artifact-"));
  try {
    const output = await writeArtifact(root, options);
    return await run(output);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("accepts a Production artifact that allows crawling everywhere it should", async () => {
  const result = await withArtifact({ indexing: true }, (output) =>
    verifyIndexingArtifact({ output, target: "production" }),
  );
  assert.equal(result.ok, true, result.failures.join("\n"));
  assert.equal(result.evidence.expected.allowed, true);
  assert.match(result.evidence.artifact.pages.sha256, /^[0-9a-f]{64}$/);
});

test("refuses the 2026-12-10 fail-safe noindex baked into a Production artifact", async () => {
  const result = await withArtifact(
    {
      indexing: false,
      // The real artifact advertised the same 20 URLs in its sitemap.
      sitemapRoutes: ["/", "/architecture", "/ledger"],
    },
    (output) => verifyIndexingArtifact({ output, target: "production" }),
  );
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) => /robots\.txt disallows "\/" for production/.test(failure)),
    result.failures.join("\n"),
  );
  assert.ok(
    result.failures.some((failure) => /\/ is not indexable/.test(failure)),
    result.failures.join("\n"),
  );
});

test("refuses a Production artifact when a single canonical page is noindex", async () => {
  const result = await withArtifact(
    { indexing: true, pageMeta: { "/architecture": NOINDEX_META } },
    (output) => verifyIndexingArtifact({ output, target: "production" }),
  );
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) => /\/architecture is not indexable/.test(failure)),
    result.failures.join("\n"),
  );
});

test("refuses a Production sitemap that omits a crawlable page", async () => {
  const result = await withArtifact(
    { indexing: true, sitemapRoutes: ["/", "/ledger"] },
    (output) => verifyIndexingArtifact({ output, target: "production" }),
  );
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) => /\/architecture is prerendered and indexable but missing from sitemap\.xml/.test(failure)),
    result.failures.join("\n"),
  );
});

test("refuses a Production sitemap that advertises a deliberate exclusion", async () => {
  const result = await withArtifact(
    {
      indexing: true,
      pages: [...DEFAULT_PAGES, "/docs/soc2-mapping"],
      pageMeta: { "/docs/soc2-mapping": NOINDEX_META },
      sitemapRoutes: ["/", "/architecture", "/ledger", "/docs/soc2-mapping"],
    },
    (output) => verifyIndexingArtifact({ output, target: "production" }),
  );
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) => /advertises \/docs\/soc2-mapping, which must stay noindex/.test(failure)),
    result.failures.join("\n"),
  );
});

test("refuses an indexable not-found route", async () => {
  const result = await withArtifact(
    { indexing: true, pageMeta: { "/_not-found": INDEX_META } },
    (output) => verifyIndexingArtifact({ output, target: "production" }),
  );
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) => /\/_not-found must stay noindex/.test(failure)),
    result.failures.join("\n"),
  );
});

test("allows a prerendered dynamic instance to stay out of the sitemap", async () => {
  const detail = "/ledger/008106fe-abef-4534-8e79-5ef679039700";
  const result = await withArtifact(
    {
      indexing: true,
      pages: [...DEFAULT_PAGES, detail],
      sourcePath: { [detail]: "/ledger/[txId]" },
      sitemapRoutes: ["/", "/architecture", "/ledger"],
    },
    (output) => verifyIndexingArtifact({ output, target: "production" }),
  );
  assert.equal(result.ok, true, result.failures.join("\n"));
});

test("refuses a noindex dynamic instance in a Production artifact", async () => {
  const detail = "/ledger/008106fe-abef-4534-8e79-5ef679039700";
  const result = await withArtifact(
    {
      indexing: true,
      pages: [...DEFAULT_PAGES, detail],
      pageMeta: { [detail]: NOINDEX_META },
      sourcePath: { [detail]: "/ledger/[txId]" },
      sitemapRoutes: ["/", "/architecture", "/ledger"],
    },
    (output) => verifyIndexingArtifact({ output, target: "production" }),
  );
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) => failure.includes(`${detail} is not indexable`)),
    result.failures.join("\n"),
  );
});

test("refuses a Production artifact with no robots.txt at all", async () => {
  const result = await withArtifact({ indexing: true, omitRobots: true }, (output) =>
    verifyIndexingArtifact({ output, target: "production" }),
  );
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) => /no robots\.txt in the frozen artifact/.test(failure)),
    result.failures.join("\n"),
  );
});

test("accepts a Preview artifact that hides every page", async () => {
  const result = await withArtifact({ indexing: false }, (output) =>
    verifyIndexingArtifact({ output, target: "preview" }),
  );
  assert.equal(result.ok, true, result.failures.join("\n"));
  assert.equal(result.evidence.expected.allowed, false);
});

test("refuses a Preview artifact that allows crawling", async () => {
  const result = await withArtifact({ indexing: true }, (output) =>
    verifyIndexingArtifact({ output, target: "preview" }),
  );
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) => /robots\.txt does not disallow "\/" for preview/.test(failure)),
    result.failures.join("\n"),
  );
});

test("ignores the ambient build environment: a Production env cannot bless a noindex artifact", async () => {
  const previous = {
    VERCEL_ENV: process.env.VERCEL_ENV,
    NEXT_PUBLIC_ALLOW_INDEXING: process.env.NEXT_PUBLIC_ALLOW_INDEXING,
  };
  process.env.VERCEL_ENV = "production";
  process.env.NEXT_PUBLIC_ALLOW_INDEXING = "true";
  try {
    const result = await withArtifact({ indexing: false }, (output) =>
      verifyIndexingArtifact({ output, target: "production" }),
    );
    assert.equal(result.ok, false);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("build context refuses an unset VERCEL_ENV for a Production artifact", () => {
  // The exact 2026-12-10 context: the opt-in was present, VERCEL_ENV was not.
  const verdict = buildContextVerdict({
    target: "production",
    vercelEnv: undefined,
    allowIndexing: "true",
  });
  assert.equal(verdict.ok, false);
  assert.match(verdict.failures.join("\n"), /VERCEL_ENV=null but the artifact target is production/);
});

test("build context refuses a Production artifact built with a non-Production environment", () => {
  const verdict = buildContextVerdict({
    target: "production",
    vercelEnv: "preview",
    allowIndexing: "true",
  });
  assert.equal(verdict.ok, false);
});

test("build context accepts the matching target and exact opt-in", () => {
  assert.equal(
    buildContextVerdict({ target: "production", vercelEnv: "production", allowIndexing: "true" }).ok,
    true,
  );
  assert.equal(
    buildContextVerdict({ target: "preview", vercelEnv: "preview", allowIndexing: undefined }).ok,
    true,
  );
  // A stray opt-in on a Preview build is harmless: indexing still requires the
  // Production deployment environment, so the artifact is noindex either way.
  assert.equal(
    buildContextVerdict({ target: "preview", vercelEnv: "preview", allowIndexing: "true" }).ok,
    true,
  );
  // ...but a Production build without the approved opt-in must be refused.
  assert.equal(
    buildContextVerdict({ target: "production", vercelEnv: "production", allowIndexing: undefined }).ok,
    false,
  );
});

test("the intent is defined by the target, not the environment", () => {
  assert.deepEqual(expectedIndexingPolicy("production").allowed, true);
  assert.deepEqual(expectedIndexingPolicy("preview").allowed, false);
  assert.throws(() => expectedIndexingPolicy("development"), /unknown deployment target/);
  assert.throws(() => expectedIndexingPolicy(undefined), /unknown deployment target/);
});
