import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  buildContextVerdict,
  expectedIndexingPolicy,
} from "../src/lib/indexing-policy.mjs";
import { verifyIndexingArtifact } from "../scripts/lib/indexing-artifact.mjs";
import { robotsPolicy } from "../scripts/lib/robots-txt.mjs";

// The exact bytes the 2026-12-10 Production artifact served: the fail-safe
// policy baked into a `target=production` build. This is the regression the
// gate exists to refuse.
const NOINDEX_ROBOTS = "User-Agent: *\nDisallow: /\n\nSitemap: https://www.ledgerful.dev/sitemap.xml\n";
const ALLOW_ROBOTS = "User-Agent: *\nAllow: /\n\nSitemap: https://www.ledgerful.dev/sitemap.xml\n";
const NOINDEX_META = "noindex, nofollow, nocache";
const INDEX_META = "index, follow";

const DEFAULT_PAGES = ["/", "/architecture", "/ledger", "/_not-found"];

const html = (head) => `<!doctype html><html><head>${head}</head><body>page</body></html>`;
const robotsMeta = (...values) =>
  values.map((value) => `<meta name="robots" content="${value}"/>`).join("");

function sitemapXml(routes, origin = "https://www.ledgerful.dev") {
  const urls = routes
    .map((route) => `<url><loc>${origin}${route === "/" ? "" : route}</loc></url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

function defaultSitemapRoutes(pages) {
  return pages
    .map((page) => (typeof page === "string" ? { route: page } : page))
    .filter(
      (page) =>
        page.route !== "/_not-found" &&
        page.route !== "/docs/soc2-mapping" &&
        page.initialStatus !== 404 &&
        !page.sourcePath?.includes("["),
    )
    .map((page) => page.route);
}

async function writeArtifact(root, options = {}) {
  const output = path.join(root, ".vercel", "output");
  const functions = path.join(output, "functions");
  await mkdir(functions, { recursive: true });
  const allowed = options.indexing ?? true;
  const defaultMeta = allowed ? INDEX_META : NOINDEX_META;
  const pages = options.pages ?? DEFAULT_PAGES;

  for (const entry of pages) {
    const spec = typeof entry === "string" ? { route: entry } : entry;
    const relative = spec.route === "/" ? "index" : spec.route.slice(1);
    const stem = path.join(functions, ...relative.split("/"));
    await mkdir(path.dirname(stem), { recursive: true });
    const head =
      spec.head ??
      robotsMeta(spec.meta ?? (spec.route === "/_not-found" ? NOINDEX_META : defaultMeta));
    await writeFile(`${stem}.prerender-fallback.html`, html(head));
    if (!spec.omitConfig) {
      await writeFile(
        `${stem}.prerender-config.json`,
        JSON.stringify({
          type: "Prerender",
          isDynamicRoute: spec.isDynamicRoute ?? false,
          ...(spec.sourcePath ? { sourcePath: spec.sourcePath } : {}),
          ...(spec.initialStatus ? { initialStatus: spec.initialStatus } : {}),
          ...(spec.headers ? { initialHeaders: spec.headers } : {}),
        }),
      );
    }
  }

  if (options.static) {
    for (const [name, head] of Object.entries(options.static)) {
      const target = path.join(output, "static", ...name.split("/"));
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, html(head));
    }
  }

  if (!options.omitRobots) {
    await writeFile(
      path.join(functions, "robots.txt.prerender-fallback.body"),
      options.robots ?? (allowed ? ALLOW_ROBOTS : NOINDEX_ROBOTS),
    );
  }
  if (options.staticRobots !== undefined) {
    const target = path.join(output, "static", "robots.txt");
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, options.staticRobots);
  }

  if (!options.omitSitemap) {
    if (options.staticSitemap !== undefined) {
      const target = path.join(output, "static", "sitemap.xml");
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, options.staticSitemap);
    } else {
      await writeFile(
        path.join(functions, "sitemap.xml.prerender-fallback.body"),
        options.sitemap ??
          sitemapXml(options.sitemapRoutes ?? defaultSitemapRoutes(pages), options.origin),
      );
    }
  }

  if (options.configHeaders) {
    await writeFile(
      path.join(output, "config.json"),
      JSON.stringify({ version: 3, headers: options.configHeaders }),
    );
  }

  return output;
}

async function withArtifact(options, run) {
  const root = await mkdtemp(path.join(tmpdir(), "indexing-artifact-"));
  try {
    return await run(await writeArtifact(root, options), root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const check = (options, target = "production") =>
  withArtifact(options, (output) => verifyIndexingArtifact({ output, target }));

test("accepts a Production artifact that allows crawling everywhere it should", async () => {
  const result = await check({ indexing: true });
  assert.equal(result.ok, true, result.failures.join("\n"));
  assert.equal(result.evidence.expected.allowed, true);
  assert.match(result.evidence.artifact.pages.sha256, /^[0-9a-f]{64}$/);
  assert.equal(result.evidence.artifact.robots.allowsRoot, true);
});

test("refuses the 2026-12-10 fail-safe noindex baked into a Production artifact", async () => {
  const result = await check({
    indexing: false,
    sitemapRoutes: ["/", "/architecture", "/ledger"],
  });
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) => /robots\.txt (does not allow|blocks) "\/" for production/.test(failure)),
    result.failures.join("\n"),
  );
  assert.ok(
    result.failures.some((failure) => /\/ is not indexable/.test(failure)),
    result.failures.join("\n"),
  );
});

test("refuses a Production artifact when a single canonical page is noindex", async () => {
  const result = await check({
    indexing: true,
    pages: ["/", "/ledger", "/_not-found", { route: "/architecture", meta: NOINDEX_META }],
  });
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) => /\/architecture is not indexable/.test(failure)),
    result.failures.join("\n"),
  );
});

test("refuses a googlebot-only noindex on a Production page", async () => {
  const result = await check({
    indexing: true,
    pages: [{ route: "/", head: `${robotsMeta(INDEX_META)}<meta name="googlebot" content="noindex, nofollow"/>` }, "/architecture"],
  });
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) => /\/ is not indexable: googlebot=/.test(failure)),
    result.failures.join("\n"),
  );
});

test("refuses a blocking X-Robots-Tag header", async () => {
  const withPageHeader = await check({
    indexing: true,
    pages: [{ route: "/", headers: { "x-robots-tag": "noindex" } }, "/architecture"],
  });
  assert.equal(withPageHeader.ok, false);
  assert.ok(
    withPageHeader.failures.some((failure) => /contradicts production/.test(failure)),
    withPageHeader.failures.join("\n"),
  );

  const withRouteHeader = await check({
    indexing: true,
    pages: ["/", "/architecture"],
    configHeaders: [{ source: "/(.*)", headers: [{ key: "X-Robots-Tag", value: "noindex" }] }],
  });
  assert.equal(withRouteHeader.ok, false);
});

test("refuses a Production sitemap that omits a crawlable page", async () => {
  const result = await check({ indexing: true, sitemapRoutes: ["/", "/ledger"] });
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) =>
      /\/architecture is prerendered and indexable but missing from sitemap\.xml/.test(failure),
    ),
    result.failures.join("\n"),
  );
});

test("refuses a Production sitemap that advertises a deliberate exclusion", async () => {
  const result = await check({
    indexing: true,
    pages: [
      ...DEFAULT_PAGES,
      { route: "/docs/soc2-mapping", meta: NOINDEX_META, initialStatus: 404 },
    ],
    sitemapRoutes: ["/", "/architecture", "/ledger", "/docs/soc2-mapping"],
  });
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) => /advertises \/docs\/soc2-mapping, which must stay noindex/.test(failure)),
    result.failures.join("\n"),
  );
});

test("refuses a 404 document with no noindex", async () => {
  const result = await check({
    indexing: true,
    pages: [{ route: "/_not-found", meta: INDEX_META, initialStatus: 404, head: robotsMeta(INDEX_META) }],
  });
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) => /served as 404 but carries no noindex metadata/.test(failure)),
    result.failures.join("\n"),
  );
});

test("refuses an indexable not-found route served at 200", async () => {
  const result = await check({
    indexing: true,
    pages: [{ route: "/_not-found", meta: INDEX_META }],
  });
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) => /\/_not-found must stay noindex/.test(failure)),
    result.failures.join("\n"),
  );
});

test("accepts the real 404 shape: injected bare noindex beside the layout meta", async () => {
  // Next injects `<meta name="robots" content="noindex">` for a 404 document and
  // the root layout contributes its own meta, which is index,follow in a
  // correct Production build. Requiring "no indexable meta" refused this.
  const result = await check({
    indexing: true,
    pages: [
      "/",
      "/architecture",
      {
        route: "/docs/soc2-mapping",
        initialStatus: 404,
        head: `${robotsMeta(INDEX_META)}<meta name="robots" content="noindex"/>`,
      },
    ],
    static: { "404.html": `${robotsMeta(INDEX_META)}<meta name="robots" content="noindex"/>` },
  });
  assert.equal(result.ok, true, result.failures.join("\n"));
});

test("refuses a static 404 that would be indexable", async () => {
  const result = await check({
    indexing: true,
    pages: ["/", "/architecture"],
    static: { "404.html": robotsMeta(INDEX_META) },
  });
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) => /\/_not-found is served as 404 but carries no noindex metadata/.test(failure)),
    result.failures.join("\n"),
  );
});

test("refuses robots.txt variants that block the site beside Allow: /", async () => {
  for (const robots of [
    "User-Agent: *\nAllow: /\nDisallow: /*\n",
    "User-Agent: *\nAllow: /\nDisallow: / # block everything\n",
    "user-agent: *\ndisallow: /\n",
  ]) {
    const result = await check({ indexing: true, robots });
    assert.equal(result.ok, false, `accepted ${JSON.stringify(robots)}`);
    assert.ok(
      result.failures.some((failure) => /blocks "\/" for production/.test(failure)),
      result.failures.join("\n"),
    );
  }
});

test("refuses every robots.txt pattern that matches every path", async () => {
  for (const disallow of ["/", "/*", "/**", "/*$", "/$", "*", "*/", "*/*", "**/*"]) {
    const result = await check({
      indexing: true,
      robots: `User-Agent: *\nAllow: /\nDisallow: ${disallow}\n`,
    });
    assert.equal(result.ok, false, `accepted Disallow: ${disallow}`);
  }
});

test("a double slash is not a site-wide block", async () => {
  const result = await check({
    indexing: true,
    robots: "User-Agent: *\nAllow: /\nDisallow: //\n",
  });
  assert.equal(result.ok, true, result.failures.join("\n"));
});

test("refuses a sitemap index and a sitemap origin mismatch", async () => {
  const index = await check({
    indexing: true,
    sitemap: '<?xml version="1.0"?><sitemapindex><sitemap><loc>https://www.ledgerful.dev/sitemap-1.xml</loc></sitemap></sitemapindex>',
  });
  assert.equal(index.ok, false);
  assert.ok(
    index.failures.some((failure) => /sitemap index/.test(failure)),
    index.failures.join("\n"),
  );

  const mismatch = await check({
    indexing: true,
    robots: "User-Agent: *\nAllow: /\nSitemap: https://ledgerful.dev/sitemap.xml\n",
  });
  assert.equal(mismatch.ok, false);
  assert.ok(
    mismatch.failures.some((failure) => /expected https:\/\/www\.ledgerful\.dev/.test(failure)),
    mismatch.failures.join("\n"),
  );
});

test("refuses a self-consistent sitemap on a foreign origin", async () => {
  const result = await check({
    indexing: true,
    robots: "User-Agent: *\nAllow: /\nSitemap: https://staging.example/sitemap.xml\n",
    origin: "https://staging.example",
  });
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) => /expected https:\/\/www\.ledgerful\.dev/.test(failure)),
    result.failures.join("\n"),
  );
});

test("the deploy extractor allows every root the build packs", async () => {
  const build = await readFile(new URL("../.github/workflows/vercel-prebuilt.yml", import.meta.url), "utf8");
  const deploy = await readFile(new URL("../.github/workflows/deploy-prebuilt.yml", import.meta.url), "utf8");
  const preview = await readFile(new URL("../.github/workflows/vercel-preview-reviewed.yml", import.meta.url), "utf8");
  const previewBuilder = await readFile(new URL("../scripts/build-reviewed-preview.py", import.meta.url), "utf8");
  const freezer = await readFile(new URL("../scripts/freeze-vercel-output.sh", import.meta.url), "utf8");
  assert.match(build, /bash scripts\/freeze-vercel-output\.sh archive/);
  assert.match(preview, /python3 -I -B -S \.\.\/control\/scripts\/build-reviewed-preview\.py/);
  assert.match(previewBuilder, /with_name\("freeze-vercel-output\.sh"\)/);
  assert.match(previewBuilder, /run\("bash", freeze, "archive"/);
  const tar = freezer.match(/-cf - ([^\n|]+)\| gzip/);
  assert.ok(tar, "the freeze step no longer packs a tar this test can read");
  const roots = tar[1].trim().split(/\s+/).sort();
  assert.deepEqual(roots, [".csp", ".vercel/output", "_mapped"]);
  // Derive the extractor's requirements from the roots rather than listing them:
  // a root added to the tar must bring its own exact-match and subtree entries,
  // or this fails (2026-12-10 review round 2: the tar gained `.csp` while the
  // extractor still refused it, which blocked every deploy).
  for (const root of roots) {
    const top = root.split("/")[0];
    assert.ok(deploy.includes(`key == "${top}"`), `the deploy extractor has no exact-match entry for ${top}`);
    if (root === top) {
      assert.ok(deploy.includes(`key.startswith("${top}/")`), `the deploy extractor has no subtree entry for ${top}/`);
    } else {
      assert.ok(deploy.includes(`key == "${root}"`), `the deploy extractor has no exact-match entry for ${root}`);
      assert.ok(deploy.includes(`key.startswith("${root}/")`), `the deploy extractor has no subtree entry for ${root}/`);
    }
  }
});

test("ignores a non-wildcard group that blocks itself", async () => {
  const result = await check({
    indexing: true,
    robots: "User-Agent: GPTBot\nDisallow: /\n\nUser-Agent: *\nAllow: /\n",
  });
  assert.equal(result.ok, true, result.failures.join("\n"));
});

test("refuses duplicate robots.txt candidates", async () => {
  const result = await check({ indexing: true, staticRobots: "User-Agent: *\nDisallow: /\n" });
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) => /robots\.txt exists at more than one path/.test(failure)),
    result.failures.join("\n"),
  );
});

test("allows a prerendered dynamic instance to stay out of the sitemap", async () => {
  const detail = "/ledger/008106fe-abef-4534-8e79-5ef679039700";
  const result = await check({
    indexing: true,
    pages: [...DEFAULT_PAGES, { route: detail, sourcePath: "/ledger/[txId]" }],
    sitemapRoutes: ["/", "/architecture", "/ledger"],
  });
  assert.equal(result.ok, true, result.failures.join("\n"));
});

test("refuses a noindex dynamic instance in a Production artifact", async () => {
  const detail = "/ledger/008106fe-abef-4534-8e79-5ef679039700";
  const result = await check({
    indexing: true,
    pages: [...DEFAULT_PAGES, { route: detail, meta: NOINDEX_META, sourcePath: "/ledger/[txId]" }],
    sitemapRoutes: ["/", "/architecture", "/ledger"],
  });
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) => failure.includes(`${detail} is not indexable`)),
    result.failures.join("\n"),
  );
});

test("fails closed when a page has no prerender config", async () => {
  const result = await check({ indexing: true, pages: [{ route: "/", omitConfig: true }] });
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) => /has no prerender config/.test(failure)),
    result.failures.join("\n"),
  );
});

test("accepts a trailing slash in the sitemap", async () => {
  const result = await check({
    indexing: true,
    pages: ["/", "/architecture"],
    sitemapRoutes: ["/", "/architecture/"],
  });
  assert.equal(result.ok, true, result.failures.join("\n"));
});

test("refuses a Production artifact with no robots.txt at all", async () => {
  const result = await check({ indexing: true, omitRobots: true });
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some((failure) => /no robots\.txt in the frozen artifact/.test(failure)),
    result.failures.join("\n"),
  );
});

test("accepts a Preview artifact that hides every page", async () => {
  const result = await check({ indexing: false }, "preview");
  assert.equal(result.ok, true, result.failures.join("\n"));
  assert.equal(result.evidence.expected.allowed, false);
});

test("refuses a Preview artifact that allows crawling", async () => {
  const result = await check({ indexing: true }, "preview");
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
    const result = await check({ indexing: false });
    assert.equal(result.ok, false);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("build context refuses an unset VERCEL_ENV for a Production artifact", () => {
  const verdict = buildContextVerdict({
    target: "production",
    vercelEnv: undefined,
    allowIndexing: "true",
  });
  assert.equal(verdict.ok, false);
  assert.match(verdict.failures.join("\n"), /VERCEL_ENV=null but the artifact target is production/);
});

test("build context refuses a Production artifact built with a non-Production environment", () => {
  assert.equal(
    buildContextVerdict({ target: "production", vercelEnv: "preview", allowIndexing: "true" }).ok,
    false,
  );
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
  assert.equal(expectedIndexingPolicy("production").allowed, true);
  assert.equal(expectedIndexingPolicy("preview").allowed, false);
  assert.throws(() => expectedIndexingPolicy("development"), /unknown deployment target/);
  assert.throws(() => expectedIndexingPolicy(undefined), /unknown deployment target/);
});

test("robotsPolicy reads directives, comments and groups", () => {
  assert.deepEqual(
    { allows: robotsPolicy(ALLOW_ROBOTS).allowsRoot, blocks: robotsPolicy(ALLOW_ROBOTS).blocksRoot },
    { allows: true, blocks: false },
  );
  assert.deepEqual(
    { allows: robotsPolicy(NOINDEX_ROBOTS).allowsRoot, blocks: robotsPolicy(NOINDEX_ROBOTS).blocksRoot },
    { allows: false, blocks: true },
  );
  const commented = robotsPolicy("User-agent: *\nallow: /  # yes\ndisallow: /* # everything\n");
  assert.equal(commented.blocksRoot, true);
  assert.equal(robotsPolicy("User-agent: *\nDisallow:\n").blocksRoot, false);
});

test("CLI: exit codes, the context gate and the evidence record", async () => {
  const cli = fileURLToPath(new URL("../scripts/verify-indexing-artifact.mjs", import.meta.url));
  const root = await mkdtemp(path.join(tmpdir(), "indexing-cli-"));
  try {
    const output = await writeArtifact(root, { indexing: false });
    const record = path.join(root, "indexing-policy.json");
    const env = { ...process.env };
    delete env.VERCEL_ENV;
    env.NEXT_PUBLIC_ALLOW_INDEXING = "true";

    const unknown = spawnSync(process.execPath, [cli, "--target", "staging", "--output", output], { env });
    assert.equal(unknown.status, 2, String(unknown.stderr));

    const noContext = spawnSync(
      process.execPath,
      [cli, "--target", "production", "--build-context", path.join(root, "ctx.json"), "--context-only"],
      { env },
    );
    assert.equal(noContext.status, 1, String(noContext.stderr));

    const refused = spawnSync(
      process.execPath,
      [cli, "--target", "production", "--output", output, "--record", record],
      { env },
    );
    assert.equal(refused.status, 1, String(refused.stderr));
    const evidence = JSON.parse(await readFile(record, "utf8"));
    assert.equal(evidence.verdict, "fail");
    assert.equal(evidence.expected.allowed, true);
    assert.equal(evidence.artifact.robots.blocksRoot, true);

    const preview = spawnSync(process.execPath, [cli, "--target", "preview", "--output", output], { env });
    assert.equal(preview.status, 0, String(preview.stderr));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
