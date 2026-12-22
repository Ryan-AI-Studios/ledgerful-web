import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import {
  assertLoopbackBaseUrl,
  compareSitemapRoutes,
  extractPageDocument,
  isWrongType,
  runInternalLinkAudit,
} from "../scripts/lib/internal-links.mjs";
import {
  validateManifestCoverage,
  validateSitemapXml,
} from "../scripts/check-sitemap.mjs";

const SITE_ORIGIN = "https://www.ledgerful.dev";
const URLSET = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">';
const INDEXABLE_ROUTES = ["/", "/product", "/docs/dashboard", "/docs/cli", "/orphan", "/ledger"];
const EXCLUDED_ROUTES = ["/docs/soc2-mapping"];
const REQUIRED_PATHS = [
  "/ledger/verifier.html",
  "/ledger/verifier.js",
  "/ledger/verifier.css",
  "/ledger/entries.ndjson",
  "/ledger/manifest.json",
  "/ledger/chain_head.json",
  "/evidence/sample-soc2/ledgerful-soc2-evidence-sample.zip",
  "/changelog/feed.xml",
];

function document(body, head = "") {
  return `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
}

function sitemapXml(origin, routes) {
  return `<?xml version="1.0" encoding="UTF-8"?>${URLSET}${routes
    .map((route) => `<url><loc>${origin}${route === "/" ? "/" : route}</loc></url>`)
    .join("")}</urlset>`;
}

function sitemapHandler(routes) {
  return (_request, response) => {
    response.writeHead(200, { "content-type": "application/xml" });
    response.end(sitemapXml(SITE_ORIGIN, routes));
  };
}

function fixtureRoutes(overrides = {}) {
  const ogImage = `${SITE_ORIGIN}/og/home.png`;
  const routes = {
    "/": {
      headers: { "content-type": "text/html; charset=utf-8" },
      body: document(
        [
          '<a href="/product">Product</a>',
          `<a href="${SITE_ORIGIN}/orphan#section">Orphan</a>`,
          '<a href="https://example.com/external">External</a>',
          '<a href="mailto:test@example.com">Mail</a>',
          '<a href="//example.com/protocol">Protocol</a>',
          '<a href="/ledger">Ledger</a>',
          '<img src="/img/logo.png">',
          '<picture><source srcset="/img/logo.webp 1x"><img src="/img/fallback.png"></picture>',
        ].join(""),
        [
          '<link rel="icon" href="/icon.svg">',
          `<meta property="og:image" content="${ogImage}">`,
          `<meta name="twitter:image" content="${ogImage}">`,
        ].join(""),
      ),
    },
    "/product": {
      headers: { "content-type": "text/html; charset=utf-8" },
      body: document('<a href="/docs/dashboard#change-evidence">Change evidence</a>'),
    },
    "/docs/dashboard": {
      headers: { "content-type": "text/html; charset=utf-8" },
      body: document('<section id="change-evidence">Change evidence</section>'),
    },
    "/docs/cli": {
      headers: { "content-type": "text/html; charset=utf-8" },
      body: document('<h1 id="cli">Orphan CLI page</h1>'),
    },
    "/orphan": {
      headers: { "content-type": "text/html; charset=utf-8" },
      body: document('<h1 id="section">Orphan page</h1>'),
    },
    "/ledger": {
      headers: { "content-type": "text/html; charset=utf-8" },
      body: document(
        [
          '<a href="/ledger/detail-1">Entry</a>',
          '<a href="/ledger/verifier.html">Verifier</a>',
          '<a href="/ledger/entries.ndjson" download>Download</a>',
          '<a href="/ledger/manifest.json">Manifest</a>',
        ].join(""),
      ),
    },
    "/ledger/detail-1": {
      headers: { "content-type": "text/html; charset=utf-8" },
      body: document(
        [
          '<h2 id="details">Details</h2>',
          '<a href="/ledger">Back</a>',
          '<a href="/ledger/verifier.html">Verifier</a>',
          '<a href="/ledger/entries.ndjson" download>Download</a>',
        ].join(""),
      ),
    },
    "/ledger/verifier.html": {
      headers: { "content-type": "text/html; charset=utf-8" },
      body: document('<h1 id="verifier">Verifier</h1>'),
    },
    "/ledger/entries.ndjson": {
      headers: { "content-type": "application/x-ndjson" },
      body: "{}\n",
    },
    "/ledger/manifest.json": {
      headers: { "content-type": "application/json" },
      body: "{}\n",
    },
    "/ledger/chain_head.json": {
      headers: { "content-type": "application/json" },
      body: "{}\n",
    },
    "/ledger/verifier.js": {
      headers: { "content-type": "text/javascript" },
      body: "console.log(1);\n",
    },
    "/ledger/verifier.css": {
      headers: { "content-type": "text/css" },
      body: "body{}\n",
    },
    "/evidence/sample-soc2/ledgerful-soc2-evidence-sample.zip": {
      headers: { "content-type": "application/zip" },
      body: "PK",
    },
    "/changelog/feed.xml": {
      headers: { "content-type": "application/atom+xml" },
      body: "<feed/>",
    },
    "/robots.txt": {
      headers: { "content-type": "text/plain" },
      body: "User-agent: *\nAllow: /\n",
    },
    "/icon.svg": { headers: { "content-type": "image/svg+xml" }, body: "<svg></svg>" },
    "/img/logo.png": { headers: { "content-type": "image/png" }, body: "x" },
    "/img/logo.webp": { headers: { "content-type": "image/webp" }, body: "x" },
    "/img/fallback.png": { headers: { "content-type": "image/png" }, body: "x" },
    "/og/home.png": { headers: { "content-type": "image/png" }, body: "x" },
    "/pricing": (_request, response) => {
      response.writeHead(301, { location: "/editions" });
      response.end();
    },
    "/editions": {
      headers: { "content-type": "text/html; charset=utf-8" },
      body: document('<h1>Editions</h1><section id="legend">Legend</section>'),
    },
    "/docs/soc2-mapping": {
      status: 404,
      headers: { "content-type": "text/html; charset=utf-8" },
      body: document("<h1>Not found</h1>"),
    },
    "/sitemap.xml": sitemapHandler(INDEXABLE_ROUTES),
  };
  return { ...routes, ...overrides };
}

async function withFixtureServer(routes, run) {
  const requests = [];
  const server = createServer((request, response) => {
    const url = new URL(`http://127.0.0.1${request.url}`);
    requests.push(`${url.pathname}${url.search}`);
    const handler = routes[url.pathname];
    if (!handler) {
      response.writeHead(404, { "content-type": "text/html; charset=utf-8" });
      response.end(document("<h1>Not found</h1>"));
      return;
    }
    if (typeof handler === "function") {
      handler(request, response);
      return;
    }
    response.writeHead(handler.status ?? 200, handler.headers ?? {});
    response.end(handler.body ?? "");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await run(baseUrl, requests);
  } finally {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections?.();
    });
  }
}

function createAuditOptions(baseUrl, requested, overrides = {}) {
  const origin = new URL(baseUrl).origin;
  const { limits = {}, ...rest } = overrides;
  return {
    baseUrl,
    siteUrl: SITE_ORIGIN,
    indexableRoutes: INDEXABLE_ROUTES,
    excludedRoutes: EXCLUDED_ROUTES,
    firstPartyOrigins: [SITE_ORIGIN],
    aliases: [{ from: "/pricing", to: "/editions", statuses: [301] }],
    disabledRoutes: ["/docs/soc2-mapping"],
    requiredPaths: REQUIRED_PATHS,
    fetchImpl: async (url, init) => {
      requested.push(String(url));
      if (new URL(url).origin !== origin) {
        throw new Error(`external request attempted: ${url}`);
      }
      return fetch(url, init);
    },
    limits: {
      maxPages: 50,
      maxRequests: 500,
      timeoutMs: 5_000,
      ...limits,
    },
    ...rest,
  };
}

test("the loopback candidate passes and records links, fragments, downloads, images, social cards and ledger details", async () => {
  await withFixtureServer(fixtureRoutes(), async (baseUrl) => {
    const requested = [];
    const report = await runInternalLinkAudit(createAuditOptions(baseUrl, requested));
    assert.equal(report.ok, true, report.failures.join("\n"));
    assert.deepEqual(report.failures, []);
    assert.equal(report.schemaVersion, 1);
    assert.ok(report.pages.includes("/docs/cli"), "orphan route must be seeded and crawled");
    assert.ok(report.pages.includes("/orphan"));
    assert.ok(report.pages.includes("/ledger/detail-1"), "ledger detail link must be followed");
    assert.ok(report.pages.includes("/ledger/verifier.html"));
    assert.ok(
      requested.every((url) => url.startsWith(`${baseUrl}/`)),
      "only the loopback candidate may be requested",
    );

    const absoluteFirstParty = report.records.find(
      (record) =>
        record.sourcePage === "/" &&
        record.originalTarget === `${SITE_ORIGIN}/orphan#section`,
    );
    assert.ok(absoluteFirstParty);
    assert.equal(absoluteFirstParty.resolvedDestination, `${baseUrl}/orphan#section`);
    assert.equal(absoluteFirstParty.httpOutcome, 200);
    assert.equal(absoluteFirstParty.fragmentOutcome, "present");
    assert.equal(absoluteFirstParty.exceptionReason, null);
    assert.deepEqual(Object.keys(absoluteFirstParty).sort(), [
      "exceptionReason",
      "failure",
      "fragmentOutcome",
      "httpOutcome",
      "kind",
      "ok",
      "originalTarget",
      "resolvedDestination",
      "sourcePage",
    ]);

    const external = report.records.find(
      (record) => record.originalTarget === "https://example.com/external",
    );
    assert.match(external.exceptionReason, /external link not requested/);
    assert.equal(external.httpOutcome, null);

    const protocolRelative = report.records.find(
      (record) => record.originalTarget === "//example.com/protocol",
    );
    assert.match(protocolRelative.exceptionReason, /protocol-relative/);

    const socialCard = report.records.find(
      (record) => record.kind === "social-card" && record.sourcePage === "/",
    );
    assert.equal(socialCard.resolvedDestination, `${baseUrl}/og/home.png`);
    assert.equal(socialCard.httpOutcome, 200);

    const download = report.records.find(
      (record) =>
        record.sourcePage === "/ledger" &&
        record.kind === "download" &&
        record.originalTarget === "/ledger/entries.ndjson",
    );
    assert.equal(download.httpOutcome, 200);
  });
});

test("removing a linked section ID fails with the stable source and target message", async () => {
  const routes = fixtureRoutes({
    "/docs/dashboard": {
      headers: { "content-type": "text/html; charset=utf-8" },
      body: document('<section id="other">Changed</section>'),
    },
  });
  await withFixtureServer(routes, async (baseUrl) => {
    const requested = [];
    const report = await runInternalLinkAudit(createAuditOptions(baseUrl, requested));
    assert.equal(report.ok, false);
    assert.deepEqual(report.failures, [
      "Source /product links to missing fragment /docs/dashboard#change-evidence.",
    ]);
    const record = report.records.find(
      (entry) =>
        entry.sourcePage === "/product" &&
        entry.originalTarget === "/docs/dashboard#change-evidence",
    );
    assert.equal(record.fragmentOutcome, "missing");
    assert.equal(record.httpOutcome, 200);
  });
});

test("removing an internally linked download fails with source, target and status", async () => {
  const routes = fixtureRoutes({
    "/ledger/entries.ndjson": {
      status: 404,
      headers: { "content-type": "text/html; charset=utf-8" },
      body: document("<h1>Not found</h1>"),
    },
  });
  await withFixtureServer(routes, async (baseUrl) => {
    const requested = [];
    const report = await runInternalLinkAudit(createAuditOptions(baseUrl, requested));
    assert.equal(report.ok, false);
    assert.ok(
      report.failures.includes("Source /ledger links to /ledger/entries.ndjson (HTTP 404)."),
      report.failures.join("\n"),
    );
    const record = report.records.find(
      (entry) =>
        entry.sourcePage === "/ledger" &&
        entry.originalTarget === "/ledger/entries.ndjson",
    );
    assert.equal(record.httpOutcome, 404);
    assert.equal(record.fragmentOutcome, "not-checked");
  });
});

test("sitemap comparison is exact and rejects missing, duplicate, unexpected and excluded routes", () => {
  const indexable = ["/", "/docs", "/docs/cli"];
  const excluded = ["/docs/soc2-mapping"];
  const missingDocs = sitemapXml(SITE_ORIGIN, ["/", "/docs/cli"]);
  const missingErrors = compareSitemapRoutes({
    xml: missingDocs,
    siteUrl: SITE_ORIGIN,
    indexableRoutes: indexable,
    excludedRoutes: excluded,
  });
  assert.ok(missingErrors.includes("Sitemap missing exact route /docs."));
  assert.ok(
    validateSitemapXml({
      sitemapXml: missingDocs,
      siteUrl: SITE_ORIGIN,
      indexableRoutes: indexable,
      excludedRoutes: excluded,
    }).includes("Sitemap missing exact route /docs."),
  );

  const duplicateErrors = compareSitemapRoutes({
    xml: sitemapXml(SITE_ORIGIN, ["/", "/docs", "/docs/", "/docs/cli"]),
    siteUrl: SITE_ORIGIN,
    indexableRoutes: indexable,
    excludedRoutes: excluded,
  });
  assert.ok(duplicateErrors.includes("Sitemap includes duplicate route /docs."));

  const unexpectedErrors = compareSitemapRoutes({
    xml: sitemapXml(SITE_ORIGIN, ["/", "/docs", "/docs/cli", "/unlisted"]),
    siteUrl: SITE_ORIGIN,
    indexableRoutes: indexable,
    excludedRoutes: excluded,
  });
  assert.ok(unexpectedErrors.includes("Sitemap includes unexpected route /unlisted."));

  const excludedErrors = compareSitemapRoutes({
    xml: sitemapXml(SITE_ORIGIN, ["/", "/docs", "/docs/cli", "/docs/soc2-mapping"]),
    siteUrl: SITE_ORIGIN,
    indexableRoutes: indexable,
    excludedRoutes: excluded,
  });
  assert.ok(excludedErrors.includes("Sitemap includes excluded route /docs/soc2-mapping."));

  const overlapErrors = compareSitemapRoutes({
    xml: sitemapXml(SITE_ORIGIN, ["/docs"]),
    siteUrl: SITE_ORIGIN,
    indexableRoutes: ["/docs"],
    excludedRoutes: ["/docs"],
  });
  assert.ok(overlapErrors.includes("Route /docs is simultaneously indexable and excluded."));

  const manifestErrors = validateManifestCoverage({
    manifestKeys: ["/page", "/docs/cli/page"],
    indexableRoutes: ["/", "/docs"],
    excludedRoutes: [],
  });
  assert.ok(manifestErrors.some((error) => error.includes("Registered route is missing")));
});

test("sitemap comparison rejects the site's other addresses and comments", () => {
  const compare = (xml) =>
    compareSitemapRoutes({ xml, siteUrl: SITE_ORIGIN, indexableRoutes: ["/", "/docs"] });
  for (const origin of ["http://www.ledgerful.dev", "https://ledgerful.dev", "http://ledgerful.dev"]) {
    const errors = compare(sitemapXml(origin, ["/", "/docs"]));
    assert.ok(errors.includes(`Sitemap location is not on ${SITE_ORIGIN}: ${origin}/docs`), origin);
    assert.ok(errors.includes("Sitemap missing exact route /docs."), origin);
  }
  const good = sitemapXml(SITE_ORIGIN, ["/", "/docs"]);
  assert.deepEqual(compare(good), []);
  assert.ok(
    compare(good.replace(/<url><loc>[^<]*\/docs<\/loc><\/url>/, "<!-- $& -->"))
      .includes("Sitemap missing exact route /docs."),
  );
});

test("sitemap markup that a crawler could read differently fails", () => {
  const compare = (xml) =>
    compareSitemapRoutes({ xml, siteUrl: SITE_ORIGIN, indexableRoutes: ["/", "/docs"] }).join("\n");
  const good = sitemapXml(SITE_ORIGIN, ["/", "/docs"]);
  const docs = `<url><loc>${SITE_ORIGIN}/docs</loc></url>`;
  const extra = `<url><loc>${SITE_ORIGIN}/extra</loc></url>`;
  assert.equal(compare(good), "");
  assert.equal(
    compare(good.replaceAll("</loc>", "</loc>\n<changefreq>weekly</changefreq><priority>1</priority>")),
    "",
  );
  const hidden = compare(good.replace(docs, `<![CDATA[${docs}]]>`));
  assert.match(hidden, /must be plain, without <!\[CDATA\[/);
  assert.match(compare(good.replace("/docs<", "/do&#x26;#99;s<")), /must be plain, without &/);
  assert.match(compare(good.replace(docs, `<!-- ${docs} -->`)), /must be plain, without <!--/);
  // Another prefix for the same namespace names the same elements.
  const prefixed = extra
    .replaceAll("<url>", '<sm:url xmlns:sm="http://www.sitemaps.org/schemas/sitemap/0.9">')
    .replaceAll("</url>", "</sm:url>")
    .replaceAll("loc>", "sm:loc>");
  assert.match(compare(good.replace("</urlset>", `${prefixed}</urlset>`)), /unexpected content: <sm:url/);
  for (const date of ["<lastmod/>", "<lastmod />", "<sm:lastmod>2026-12-21</sm:lastmod>"]) {
    assert.match(compare(good.replace("</loc>", `</loc>${date}`)), /must not include <lastmod>/, date);
  }
  assert.match(compare(good.replace("</loc>", `</loc><loc>${SITE_ORIGIN}/extra</loc>`)), /2 locations, expected 1/);
  assert.match(compare(good.replace(URLSET, "<urlset>")), /not a plain sitemap urlset/);
});

test("a page is checked at its exact address, with its query and trailing slash", async () => {
  const html = (body) => ({
    headers: { "content-type": "text/html; charset=utf-8" },
    body: document(body),
  });
  const audit = async (address, plain) => {
    const pages = {
      "/": html(`<a href="${address}">Full</a>`),
      [address]: html('<a href="/#missing">Broken</a><a href="#here">Here</a><i id="here"></i>'),
      ...(plain ? { "/entry": html("No links") } : {}),
      "/sitemap.xml": sitemapHandler(["/"]),
    };
    // The fixture server knows paths only, so answer by the whole address.
    const fetchImpl = async (href) => {
      const { pathname, search } = new URL(href);
      const page = pages[`${pathname}${search}`];
      if (typeof page === "function") {
        return new Response(sitemapXml(SITE_ORIGIN, ["/"]), { headers: { "content-type": "application/xml" } });
      }
      return page ? new Response(page.body, { headers: page.headers }) : new Response("", { status: 404 });
    };
    return runInternalLinkAudit({
      baseUrl: "http://127.0.0.1:9", siteUrl: SITE_ORIGIN, indexableRoutes: ["/"], fetchImpl,
    });
  };
  for (const address of ["/entry?view=full", "/entry?file=report.pdf", "/entry/"]) {
    for (const plain of [true, false]) {
      const report = await audit(address, plain);
      assert.deepEqual(report.failures, [`Source ${address} links to missing fragment /#missing.`]);
      assert.deepEqual(report.pages, ["/", address]);
    }
  }
});

test("a fragment named only by a redirect is checked", async () => {
  for (const [fragment, ok] of [["section", true], ["gone", false]]) {
    const routes = fixtureRoutes({
      "/": {
        headers: { "content-type": "text/html; charset=utf-8" },
        body: document('<a href="/moved">Moved</a>'),
      },
      "/moved": (_request, response) => {
        response.writeHead(302, { location: `/orphan#${fragment}` });
        response.end();
      },
      "/sitemap.xml": sitemapHandler(["/"]),
    });
    await withFixtureServer(routes, async (baseUrl) => {
      const report = await runInternalLinkAudit(
        createAuditOptions(baseUrl, [], { indexableRoutes: ["/"], requiredPaths: [] }),
      );
      assert.equal(report.ok, ok, report.failures.join("\n"));
      if (!ok) assert.deepEqual(report.failures, ["Source / links to missing fragment /orphan#gone."]);
    });
  }
});

async function auditPage(body, overrides = {}, options = {}) {
  let report;
  await withFixtureServer(
    fixtureRoutes({
      "/": { headers: { "content-type": "text/html; charset=utf-8" }, body: document(body) },
      "/sitemap.xml": sitemapHandler(options.indexableRoutes ?? ["/"]),
      ...overrides,
    }),
    async (baseUrl) => {
      report = await runInternalLinkAudit(
        createAuditOptions(baseUrl, [], { indexableRoutes: ["/"], requiredPaths: [], ...options }),
      );
    },
  );
  return report;
}

function redirectTo(location, status = 308) {
  return (_request, response) => {
    response.writeHead(status, { location });
    response.end();
  };
}

test("a link that a browser would send to another site fails", async () => {
  // The path exists on the candidate, so only the host shows the mistake.
  for (const target of ["/\\evil.example/product", "\\\\evil.example/product", "/\t/evil.example/product"]) {
    const report = await auditPage(`<a href="${target}">Out</a>`);
    assert.equal(report.ok, false, target);
    assert.match(report.failures.join("\n"), /leaves the site for http:\/\/evil\.example/);
  }
  const doubled = await auditPage(`<a href="${SITE_ORIGIN}//evil.example/product">Doubled</a>`);
  assert.equal(doubled.ok, false);
  assert.match(doubled.failures.join("\n"), /HTTP 404/);
});

test("an unreadable relative link is reported and the audit goes on", async () => {
  const report = await auditPage('<a href="\\\\[">Broken</a><a href="/missing">Missing</a>');
  assert.match(report.failures.join("\n"), /invalid relative URL/);
  assert.match(report.failures.join("\n"), /\/missing \(HTTP 404\)/);
});

test("an indexable route or required file that redirects fails", async () => {
  const route = await auditPage('<a href="/product">Product</a>', { "/orphan": redirectTo("/docs/cli") }, {
    indexableRoutes: ["/", "/orphan"],
  });
  assert.deepEqual(route.failures, ["Indexable route /orphan redirects to /docs/cli."]);
  const file = await auditPage("Home", { "/ledger/entries.ndjson": redirectTo("/product") }, {
    requiredPaths: ["/ledger/entries.ndjson"],
  });
  assert.deepEqual(file.failures, [
    "Required destination /ledger/entries.ndjson redirects to /product.",
  ]);
});

test("a page below a disabled route is a page of its own", async () => {
  const faq = "/docs/soc2-mapping/faq";
  const page = { headers: { "content-type": "text/html; charset=utf-8" }, body: document("<h1>Questions</h1>") };
  const notFound = { status: 404, headers: { "content-type": "text/html; charset=utf-8" }, body: document("<h1>Not found</h1>") };
  const options = { disabledRoutes: ["/docs/soc2-mapping"] };
  const report = await auditPage(`<a href="${faq}">Questions</a>`, { [faq]: page, "/docs/soc2-mapping": notFound }, options);
  assert.deepEqual(report.failures, []);
  const parent = await auditPage('<a href="/docs/soc2-mapping">Mapping</a>', { "/docs/soc2-mapping": notFound }, options);
  assert.deepEqual(parent.failures, ["Source / links to disabled route /docs/soc2-mapping."]);
});

test("a link to a page that answers without content fails", async () => {
  const report = await auditPage('<a href="/detail#more">More</a>', { "/detail": { status: 204, headers: {}, body: "" } });
  assert.deepEqual(report.failures, ["Source / links to /detail#more (HTTP 204)."]);
});

test("an image or download that is answered with something else fails", async () => {
  const page = { headers: { "content-type": "text/html" }, body: document("<h1>Home</h1>") };
  const json = { headers: { "content-type": "application/json" }, body: "{}" };
  const report = await auditPage(
    '<img src="/page"><a href="/page" download="entries.ndjson">Entries</a><a href="/sample.zip">Sample</a><a href="/list.json">List</a>',
    { "/page": page, "/sample.zip": json, "/list.json": json },
  );
  assert.deepEqual(report.failures.toSorted(), [
    "Source / links to /page, which returned the wrong type (text/html).",
    "Source / links to /sample.zip, which returned the wrong type (application/json).",
  ]);
  assert.equal(report.records.filter((record) => record.originalTarget === "/page" && !record.ok).length, 2);
});

test("each kind of reference accepts only its own content types", async () => {
  const cases = [
    ['<img src="/x.png">', "image/png", true],
    ['<img src="/robots.txt">', "text/plain", false],
    ['<img src="/x.ndjson">', "application/x-ndjson", false],
    ['<a href="/x.zip">x</a>', "application/zip", true],
    ['<a href="/x.zip">x</a>', "application/gzip", false],
    ['<a href="/x.pdf" download>x</a>', "application/json", false],
    ['<a href="/x.css">x</a>', "application/json", false],
    ['<a href="/x.ndjson" download>x</a>', "application/octet-stream", true],
    ['<a href="/x.sig" download>x</a>', "application/pgp-signature", true],
    ['<a href="/export" download="report.html">x</a>', "text/html", true],
    ['<a href="/export" download="report.zip">x</a>', "application/json", false],
    ['<a href="/x.html" download="entries.ndjson">x</a>', "text/html", false],
    ['<a href="/ledger/detail-9#details">x</a>', "application/json", false],
    ['<a href="/x.html#verifier">x</a>', "application/json", false],
    ['<a href="/docs/releases/v0.2.26">x</a>', "text/html", true],
    ['<a href="/docs/releases/v0.2.26">x</a>', "application/problem+json", false],
    ['<a href="/docs/releases/v0.2.26">x</a>', "text/plain", false],
    ['<a href="/ledger/detail-9">x</a>', "text/plain", false],
    ['<a href="/apple-icon">x</a>', "image/png", true],
    ['<link rel="canonical" href="/apple-icon">', "image/png", false],
    ['<a href="/catalog.xml" download>x</a>', "application/rdf+xml", true],
    ['<a href="/catalog.xml" download>x</a>', "application/problem+xml", false],
    ['<a href="/guide.htm">x</a>', "text/html", true],
    ['<a href="/x.html" download="report.htm">x</a>', "text/html", true],
    ['<video><source src="/demo.mp4"></video>', "video/mp4", true],
    ['<audio><source src="/demo.mp3"></audio>', "audio/mpeg", true],
    ['<video><source src="/demo.mp4"></video>', "text/html", false],
    ['<picture><source src="/x.webp"></picture>', "video/mp4", false],
  ];
  for (const [markup, type, ok] of cases) {
    const target = markup.match(/(?:src|href)="([^"#]*)/)[1];
    const report = await auditPage(markup, { [target]: { headers: { "content-type": type }, body: "x" } });
    assert.equal(report.ok, ok, `${markup} as ${type}: ${report.failures.join()}`);
  }
  for (const [target, type] of [["/x.png", "image/png"], ["/x.zip", "application/zip"], ["/x", "text/html"]]) {
    for (const headers of [{ "content-length": "0" }, {}]) {
      const empty = await auditPage(`<a href="${target}">x</a>`, {
        [target]: (_request, response) => {
          response.writeHead(200, { "content-type": type, ...headers });
          // Without a declared length the answer is sent in chunks.
          response.flushHeaders();
          response.end();
        },
      });
      assert.deepEqual(empty.failures, [`Source / links to ${target} (empty response).`]);
    }
  }
});

test("every required file refuses an answer of another kind", async () => {
  const { DEFAULT_REQUIRED_PATHS } = await import("../scripts/check-internal-links.mjs");
  assert.ok(DEFAULT_REQUIRED_PATHS.length > 10);
  for (const entry of DEFAULT_REQUIRED_PATHS) {
    const [name, kind] = typeof entry === "string" ? [entry, "required"] : [entry.path, entry.kind];
    for (const type of ["text/html", "text/css", "text/plain", "image/png", "application/problem+json", ""]) {
      const right =
        (type === "text/html" && name.endsWith(".html")) || (type === "text/css" && name.endsWith(".css")) ||
        (type === "text/plain" && /\.(?:txt|md)$/.test(name)) || (type === "image/png" && /icon/.test(name));
      assert.equal(isWrongType(kind, name, type), !right, `${name} as ${type}`);
    }
  }
});

test("two downloads of one address under different names are both recorded", async () => {
  const page = { headers: { "content-type": "text/html" }, body: "x" };
  const links = ['<a href="/export" download="report.html">H</a>', '<a href="/export" download="report.zip">Z</a>'];
  for (const markup of [links.join(""), links.toReversed().join("")]) {
    const report = await auditPage(markup, { "/export": page });
    const saved = report.records.filter((record) => record.originalTarget === "/export");
    assert.deepEqual(saved.map(({ filename, ok }) => `${filename} ${ok}`).toSorted(), ["report.html true", "report.zip false"]);
  }
});

test("a file that is answered with an HTML page fails", async () => {
  const zip = "/evidence/sample-soc2/ledgerful-soc2-evidence-sample.zip";
  const page = { headers: { "content-type": "text/html; charset=utf-8" }, body: document("<h1>Home</h1>") };
  const report = await auditPage(`<a href="${zip}" download>Sample</a>`, { [zip]: page }, { requiredPaths: [zip] });
  assert.deepEqual(report.failures.toSorted(), [
    `Required destination ${zip} returned the wrong type (text/html; charset=utf-8).`,
    `Source / links to ${zip}, which returned the wrong type (text/html; charset=utf-8).`,
  ]);
});

test("a route alias must redirect once, to its exact destination", async () => {
  const chained = await auditPage("Home", { "/editions": redirectTo("/product") });
  assert.deepEqual(chained.failures, ["Route alias /pricing redirects 2 times, expected once."]);
  const slash = await auditPage("Home", { "/pricing": redirectTo("/editions/", 301) });
  assert.deepEqual(slash.failures, ["Route alias /pricing redirected to /editions/, expected /editions."]);
});

test("a redirect loop stops at the limit", async () => {
  const report = await auditPage('<a href="/loop-a">Loop</a>', {
    "/loop-a": redirectTo("/loop-b"),
    "/loop-b": redirectTo("/loop-a"),
  });
  assert.equal(report.failures.length, 1);
  assert.match(report.failures[0], /more than 5 redirects/);
});

test("#top needs no element, and an id inside a template does not count", async () => {
  assert.deepEqual((await auditPage('<a href="#top">Top</a>')).failures, []);
  const inert = await auditPage('<a href="#later">Later</a><template><p id="later"></p></template>');
  assert.deepEqual(inert.failures, ["Source / links to missing fragment /#later."]);
});

test("old addresses and non-canonical redirects fail; own protocol-relative links are checked", async () => {
  assert.deepEqual((await auditPage('<a href="/pricing">Pricing</a>')).failures, [
    "Source / links to the old address /pricing; link to /editions.",
  ]);
  for (const spelling of ["/pricing/", "/%70ricing", "/pricing?plan=team", "/pricing#top"]) {
    assert.match(
      (await auditPage(`<a href="${spelling}">Pricing</a>`)).failures.join(),
      /links to the old address \/pricing/,
      spelling,
    );
  }
  for (const origin of ["http://www.ledgerful.dev", "https://ledgerful.dev"]) {
    const report = await auditPage('<a href="/moved">Moved</a>', { "/moved": redirectTo(`${origin}/product`) });
    assert.match(report.failures.join(), /external redirect to .* was disabled/, origin);
  }
  assert.deepEqual(
    (await auditPage('<a href="/moved">Moved</a>', { "/moved": redirectTo(`${SITE_ORIGIN}/product`) })).failures,
    [],
  );
  const own = await auditPage('<a href="//www.ledgerful.dev/missing">Own</a>');
  assert.match(own.failures.join(), /\/missing \(HTTP 404\)/);
});

test("sitemap entries may not hide a fragment, a query, credentials or a bad character", () => {
  const compare = (loc) => compareSitemapRoutes({
    xml: `${URLSET}<url><loc>${loc}</loc></url></urlset>`, siteUrl: SITE_ORIGIN, indexableRoutes: ["/docs"],
  }).join("\n");
  assert.equal(compare(`${SITE_ORIGIN}/docs`), "");
  assert.match(compare(`${SITE_ORIGIN}/docs#`), /query or fragment/);
  assert.match(compare(`${SITE_ORIGIN}/docs?`), /query or fragment/);
  assert.match(compare("https://user:pass@www.ledgerful.dev/docs"), /credentials/);
  assert.doesNotMatch(compare("https://user:pass@example.com/docs"), /pass/);
  assert.equal(compare("https://user:pass@bad host/docs").includes("pass"), false);
  assert.match(compare("https://user:pass@bad host/docs"), /location 1 is not an absolute URL/);
  const odd = compare("</loc><loc x='1'>https://user:pass@bad host/docs");
  assert.match(odd, /unexpected content: <loc/);
  assert.equal(odd.includes("pass"), false);
  assert.equal(compare(`${SITE_ORIGIN}/docs?token=secret`).includes("secret"), false);
  assert.match(compare(`${SITE_ORIGIN}/docs&#x110000;`), /must be plain, without &/);
  for (const path of ["\\docs", "/old/../docs", "/do\tcs"]) {
    assert.match(compare(`${SITE_ORIGIN}${path}`), /not the canonical path \/docs/, path);
  }
});

test("srcset addresses may contain commas", () => {
  const { references } = extractPageDocument(
    '<img srcset="data:image/png;base64,AAAA 1x, /b,c.png 2x,/d.png"><img srcset="/e.png, /f.png 2x">',
  );
  assert.deepEqual(
    references.map((reference) => reference.target),
    ["data:image/png;base64,AAAA", "/b,c.png", "/d.png", "/e.png", "/f.png"],
  );
});

test("sitemap entries use the canonical path and carry no dates", () => {
  const compare = (xml) =>
    compareSitemapRoutes({ xml, siteUrl: SITE_ORIGIN, indexableRoutes: ["/", "/docs"] });
  assert.deepEqual(compare(sitemapXml(SITE_ORIGIN, ["/", "/docs/"])), [
    `Sitemap location is not the canonical path /docs: ${SITE_ORIGIN}/docs/`,
  ]);
  const good = sitemapXml(SITE_ORIGIN, ["/", "/docs"]);
  assert.match(compare(good.replace("</loc>", "</loc><lastmod>2026-12-21</lastmod>")).join(), /lastmod/);
  const validate = (sitemapXml, indexableRoutes = ["/", "/docs"]) => validateSitemapXml({
    sitemapXml, siteUrl: SITE_ORIGIN, indexableRoutes, excludedRoutes: EXCLUDED_ROUTES,
  });
  assert.deepEqual(validate(good), []);
  assert.match(validate(good.replace("/docs<", "/docs/soc2-mapping<")).join(), /excluded route \/docs\/soc2-mapping/);
  // A page whose name starts the same is another page.
  const sibling = ["/", "/docs/soc2-mapping-faq"];
  assert.deepEqual(validate(sitemapXml(SITE_ORIGIN, sibling), sibling), []);
});

test("external redirects, including protocol-relative, are disabled and never requested", async () => {
  const routes = fixtureRoutes({
    "/": {
      headers: { "content-type": "text/html; charset=utf-8" },
      body: document(
        [
          '<a href="/escape-protocol">Protocol redirect</a>',
          '<a href="/escape-absolute">Absolute redirect</a>',
          '<a href="//example.com/skipped">Skipped</a>',
        ].join(""),
      ),
    },
    "/escape-protocol": (_request, response) => {
      response.writeHead(302, { location: "//198.51.100.1/blocked" });
      response.end();
    },
    "/escape-absolute": (_request, response) => {
      response.writeHead(302, { location: "https://example.com/blocked" });
      response.end();
    },
    "/sitemap.xml": sitemapHandler(["/"]),
  });
  await withFixtureServer(routes, async (baseUrl) => {
    const requested = [];
    const report = await runInternalLinkAudit(
      createAuditOptions(baseUrl, requested, {
        indexableRoutes: ["/"],
        requiredPaths: [],
      }),
    );
    assert.equal(report.ok, false);
    assert.ok(
      report.failures.some((failure) =>
        failure.includes("external redirect to //198.51.100.1/blocked was disabled"),
      ),
      report.failures.join("\n"),
    );
    assert.ok(
      report.failures.some((failure) =>
        failure.includes("external redirect to https://example.com/blocked was disabled"),
      ),
      report.failures.join("\n"),
    );
    assert.ok(requested.every((url) => url.startsWith(`${baseUrl}/`)));
    assert.ok(!requested.some((url) => /198\.51\.100\.1|example\.com/.test(url)));
  });
});

test("audit requests and pages are bounded", async () => {
  const page = document('<a href="/a">A</a><a href="/b">B</a><a href="/c">C</a>');
  const routes = fixtureRoutes({
    "/": { headers: { "content-type": "text/html; charset=utf-8" }, body: page },
    "/a": { headers: { "content-type": "text/html; charset=utf-8" }, body: document("A") },
    "/b": { headers: { "content-type": "text/html; charset=utf-8" }, body: document("B") },
    "/c": { headers: { "content-type": "text/html; charset=utf-8" }, body: document("C") },
    "/sitemap.xml": sitemapHandler(["/"]),
  });
  await withFixtureServer(routes, async (baseUrl) => {
    const pageRequested = [];
    const pageReport = await runInternalLinkAudit(
      createAuditOptions(baseUrl, pageRequested, {
        indexableRoutes: ["/"],
        requiredPaths: [],
        limits: { maxPages: 2 },
      }),
    );
    assert.equal(pageReport.ok, false);
    assert.ok(pageReport.failures.includes("Page budget of 2 exceeded."));
    assert.ok(pageRequested.length <= 50);

    const requestLimited = [];
    const requestReport = await runInternalLinkAudit(
      createAuditOptions(baseUrl, requestLimited, {
        indexableRoutes: ["/"],
        requiredPaths: [],
        limits: { maxPages: 50, maxRequests: 2 },
      }),
    );
    assert.equal(requestReport.ok, false);
    assert.ok(requestReport.failures.includes("Request budget of 2 exceeded."));
    assert.ok(requestLimited.length <= 2);
  });
});

test("the candidate base URL must be loopback", () => {
  assert.throws(() => assertLoopbackBaseUrl("https://example.com"), /loopback/);
  for (const secret of ["http://user:hunter2@127.0.0.1:4180", "http://user:hunter2@example.com", "http://user:hunter2@bad host"]) {
    assert.throws(() => assertLoopbackBaseUrl(secret), (error) => !error.message.includes("hunter2"));
  }
  assert.throws(() => assertLoopbackBaseUrl("http://192.168.1.10:4180"), /loopback/);
  assert.equal(assertLoopbackBaseUrl("http://127.0.0.1:4180").origin, "http://127.0.0.1:4180");
});

test("parse5 extraction includes links, fragments, downloads, images and social cards", () => {
  const parsed = extractPageDocument(
    document(
      [
        '<section id="change-evidence"></section>',
        '<a href="/docs#change-evidence">Docs</a>',
        '<a href="/ledger/entries.ndjson" download>Download</a>',
        '<picture><source srcset="/a.webp 1x, /b.webp 2x"><img src="/a.png" srcset="/a-2.png 2x"></picture>',
      ].join(""),
      `<meta property="og:image" content="${SITE_ORIGIN}/og/home.png">`,
    ),
  );
  assert.ok(parsed.ids.has("change-evidence"));
  assert.deepEqual(
    parsed.references.map((reference) => `${reference.kind}:${reference.target}`),
    [
      "social-card:https://www.ledgerful.dev/og/home.png",
      "link:/docs#change-evidence",
      "download:/ledger/entries.ndjson",
      "image:/a.webp",
      "image:/b.webp",
      "image:/a.png",
      "image:/a-2.png",
    ],
  );
});
