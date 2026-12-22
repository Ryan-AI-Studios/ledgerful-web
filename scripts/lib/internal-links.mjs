// Self-contained internal link audit for a loopback candidate server.
// Only the candidate origin is requested; external links are reported as
// skipped and redirects to external (including protocol-relative) destinations
// are refused rather than followed.

import { parse } from "parse5";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const DEFAULT_FIRST_PARTY_ORIGINS = [
  "https://www.ledgerful.dev",
  "http://www.ledgerful.dev",
  "https://ledgerful.dev",
  "http://ledgerful.dev",
];
const CANONICAL_ORIGIN = DEFAULT_FIRST_PARTY_ORIGINS[0];
const DEFAULT_LIMITS = Object.freeze({
  maxPages: 200,
  maxRequests: 2000,
  maxRedirects: 5,
  timeoutMs: 10_000,
  maxBodyChars: 5_000_000,
});
const DOWNLOAD_EXTENSION_RE =
  /\.(?:zip|ndjson|json|txt|md|csv|pdf|sig|pub|tar\.gz)$/i;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

class BudgetExceededError extends Error {}

export function normalizeRoute(route) {
  let value = String(route ?? "").trim();
  if (!value) return "/";
  if (!value.startsWith("/")) value = `/${value}`;
  const withoutTrailingSlash = value.replace(/\/+$/, "");
  return withoutTrailingSlash || "/";
}

export function assertLoopbackBaseUrl(baseUrl) {
  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error("Invalid candidate base URL");
  }
  // These messages reach the uploaded report, so they never repeat credentials.
  if (url.username || url.password) {
    throw new Error("Candidate base URL must not contain credentials");
  }
  if (!["http:", "https:"].includes(url.protocol) || !LOOPBACK_HOSTS.has(url.hostname)) {
    throw new Error(`Candidate base URL must be loopback: ${url.origin}`);
  }
  return url;
}

function excludedRouteSet(excludedRoutes) {
  return new Set(
    (excludedRoutes ?? []).map((entry) =>
      normalizeRoute(typeof entry === "string" ? entry : entry?.route),
    ),
  );
}

const SITEMAP_DOCUMENT =
  /^\s*(?:<\?xml[^<>]*\?>\s*)?<urlset\s+xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9"\s*>([\s\S]*)<\/urlset>\s*$/;
const SITEMAP_LOC = /<loc>\s*([^<]*?)\s*<\/loc>/g;

/**
 * Reads only the plain form this site writes: a urlset of url elements, each
 * with one loc and optionally changefreq and priority. Any other markup is an
 * error, also a comment, CDATA or an entity: this site writes none, and a
 * crawler could read them differently from this check.
 */
function sitemapLocations(body) {
  const special = body.match(/<!--|<!\[CDATA\[|&/)?.[0];
  if (special) return { locations: [], errors: [`Sitemap must be plain, without ${special}.`] };
  const content = body.match(SITEMAP_DOCUMENT)?.[1];
  if (content === undefined) return { locations: [], errors: ["Sitemap is not a plain sitemap urlset."] };
  const locations = [];
  const errors = [];
  const unexpected = (text) => {
    // Name the element only: the rest may hold an address with credentials.
    if (text.trim()) errors.push(`Sitemap has unexpected content: ${text.match(/<[\w:.-]+/)?.[0] ?? "text"}`);
  };
  const outside = content.replace(/<url>([\s\S]*?)<\/url>/g, (_entry, inner) => {
    const found = [...inner.matchAll(SITEMAP_LOC)];
    if (found.length !== 1) errors.push(`Sitemap entry has ${found.length} locations, expected 1.`);
    for (const [, loc] of found) locations.push(loc);
    unexpected(
      inner.replace(SITEMAP_LOC, "").replace(/<(changefreq|priority)>[^<]*<\/\1>/g, ""),
    );
    return "";
  });
  unexpected(outside);
  return { locations, errors };
}

/** The same path on the candidate server. Assigning the path keeps `//host` a path, never a host. */
function onOrigin(url, origin) {
  const target = new URL(origin);
  target.pathname = url.pathname;
  target.search = url.search;
  target.hash = url.hash;
  return target;
}

export function parseSitemapLocations(xml, options = {}) {
  // Search engines must see the one canonical address, so http or the bare
  // domain is wrong here even though the site owns both.
  const siteOrigin = new URL(options.siteUrl).origin;
  const errors = [];
  const entries = [];
  const seen = new Map();
  const duplicates = [];
  const body = String(xml ?? "");

  if (/<sitemapindex\b/i.test(body)) {
    errors.push("Sitemap is a sitemap index, not a urlset.");
  }
  const { locations, errors: structureErrors } = sitemapLocations(body);
  errors.push(...structureErrors);
  if (locations.length === 0) errors.push("Sitemap contains no <loc> entries.");
  if (/<(?:[\w.-]+:)?lastmod[\s/>]/i.test(body)) {
    errors.push(
      "sitemap must not include <lastmod> (intentionally omitted — wrong dates are worse than none)",
    );
  }
  for (const [index, loc] of locations.entries()) {
    let url;
    try {
      url = new URL(loc);
    } catch {
      // Not repeated here: an address that cannot be read cannot be redacted.
      errors.push(`Sitemap location ${index + 1} is not an absolute URL.`);
      continue;
    }
    if (url.username || url.password) {
      errors.push(`Sitemap location must not contain credentials: ${url.origin}${url.pathname}`);
      continue;
    }
    if (url.origin !== siteOrigin) {
      errors.push(`Sitemap location is not on ${siteOrigin}: ${url.origin}${url.pathname}`);
      continue;
    }
    // A bare "#" or "?" leaves the parsed parts empty, so look at the text.
    if (/[?#]/.test(loc)) {
      errors.push(`Sitemap location must not include a query or fragment: ${siteOrigin}${url.pathname}`);
      continue;
    }
    const route = normalizeRoute(url.pathname);
    // Compare the text: parsing repairs backslashes, dot segments and tabs.
    if (loc !== `${siteOrigin}${route}` && !(route === "/" && loc === siteOrigin)) {
      errors.push(`Sitemap location is not the canonical path ${route}: ${loc}`);
    }
    if (seen.has(route)) {
      duplicates.push(route);
      errors.push(`Sitemap includes duplicate route ${route}.`);
    } else {
      seen.set(route, loc);
    }
    entries.push({ loc, route });
  }
  return { entries, routes: entries.map((entry) => entry.route), duplicates: [...new Set(duplicates)], errors };
}

export function compareSitemapRoutes({
  xml,
  siteUrl,
  indexableRoutes = [],
  excludedRoutes = [],
}) {
  const parsed = parseSitemapLocations(xml, { siteUrl });
  const errors = [...parsed.errors];
  const indexable = new Set(indexableRoutes.map(normalizeRoute));
  const excluded = excludedRouteSet(excludedRoutes);
  for (const route of indexable) {
    if (excluded.has(route)) {
      errors.push(`Route ${route} is simultaneously indexable and excluded.`);
    }
  }
  const listed = new Set(parsed.routes);
  for (const route of parsed.routes) {
    if (indexable.has(route)) continue;
    if (excluded.has(route)) errors.push(`Sitemap includes excluded route ${route}.`);
    else errors.push(`Sitemap includes unexpected route ${route}.`);
  }
  for (const route of indexable) {
    if (!listed.has(route)) errors.push(`Sitemap missing exact route ${route}.`);
  }
  return [...new Set(errors)];
}

function attributesOf(node) {
  const map = new Map();
  for (const attribute of node.attrs ?? []) {
    map.set(String(attribute.name).toLowerCase(), attribute.value);
  }
  return map;
}

function parseSrcset(value) {
  // A URL runs to the next space, so it may contain commas (data: URIs do).
  return [...String(value ?? "").matchAll(/[\s,]*(\S*[^\s,])(?:,|\s[^,]*|$)/g)].map((match) => match[1]);
}

export function extractPageDocument(html) {
  const document = parse(String(html ?? ""));
  const ids = new Set();
  const references = [];
  const add = (kind, target, label, filename) => {
    const value = String(target ?? "").trim();
    if (!value) return;
    references.push({ kind, target: value, label, ...(filename ? { filename } : {}) });
  };
  const stack = [document];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node) continue;
    if (node.tagName) {
      const attributes = attributesOf(node);
      const id = attributes.get("id");
      if (typeof id === "string" && id.length > 0) ids.add(id);
      if (node.tagName === "a") {
        const name = attributes.get("name");
        if (typeof name === "string" && name.length > 0) ids.add(name);
      }
      switch (node.tagName) {
        case "a":
        case "area": {
          if (attributes.has("href")) {
            const href = attributes.get("href");
            const isDownload = attributes.has("download") || DOWNLOAD_EXTENSION_RE.test(href.replace(/[?#][\s\S]*$/, ""));
            add(isDownload ? "download" : "link", href, node.tagName, attributes.get("download"));
          }
          break;
        }
        case "link": {
          if (!attributes.has("href")) break;
          const rel = String(attributes.get("rel") ?? "").toLowerCase().split(/\s+/).filter(Boolean);
          const href = attributes.get("href");
          if (rel.includes("alternate")) add("feed", href, rel.join(" "));
          else if (rel.includes("canonical")) add("canonical", href, "canonical");
          else if (
            rel.includes("icon") ||
            rel.includes("apple-touch-icon") ||
            rel.includes("mask-icon")
          ) {
            add("icon", href, rel.join(" "));
          }
          break;
        }
        case "img": {
          if (attributes.has("src")) add("image", attributes.get("src"), "img");
          for (const source of parseSrcset(attributes.get("srcset"))) {
            add("image", source, "img srcset");
          }
          break;
        }
        case "source": {
          const media = ["video", "audio"].includes(node.parentNode?.tagName);
          if (attributes.has("src")) add(media ? "media" : "image", attributes.get("src"), "source");
          for (const source of parseSrcset(attributes.get("srcset"))) {
            add("image", source, "source srcset");
          }
          break;
        }
        case "video": {
          if (attributes.has("poster")) add("image", attributes.get("poster"), "video poster");
          break;
        }
        case "meta": {
          const property = String(attributes.get("property") ?? "").toLowerCase();
          const name = String(attributes.get("name") ?? "").toLowerCase();
          if (property === "og:image" && attributes.has("content")) {
            add("social-card", attributes.get("content"), "og:image");
          }
          if (name === "twitter:image" && attributes.has("content")) {
            add("social-card", attributes.get("content"), "twitter:image");
          }
          break;
        }
        default:
          break;
      }
    }
    const children = node.childNodes ?? [];
    for (let index = children.length - 1; index >= 0; index -= 1) {
      stack.push(children[index]);
    }
    // Content inside <template> is inert: its links and ids do not exist on the page.
  }
  return { ids, references };
}

export function createReferenceResolver({ baseUrl, firstPartyOrigins = [] }) {
  const base = new URL(baseUrl);
  const candidateOrigin = base.origin;
  const firstParty = new Set([
    candidateOrigin,
    ...firstPartyOrigins,
    ...DEFAULT_FIRST_PARTY_ORIGINS,
  ]);

  const internal = (url, originalTarget) => ({
    internal: true,
    originalTarget,
    url,
    pathname: url.pathname || "/",
    search: url.search,
    hash: url.hash,
  });

  return function resolveReference(originalTarget, sourceRoute) {
    let raw = String(originalTarget ?? "").trim();
    if (!raw) return { internal: false, exceptionReason: "empty target" };
    if (/^(?:mailto|tel|sms|javascript|data|blob|ftp):/i.test(raw)) {
      const scheme = raw.slice(0, raw.indexOf(":")).toLowerCase();
      return { internal: false, exceptionReason: `non-HTTP scheme ${scheme}` };
    }
    if (raw.startsWith("//")) {
      let url;
      try {
        url = new URL(`https:${raw}`);
      } catch {
        return { internal: false, error: "invalid protocol-relative URL" };
      }
      if (!firstParty.has(url.origin)) {
        return { internal: false, exceptionReason: "protocol-relative external reference not requested" };
      }
      raw = url.href;
    }
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) {
      let url;
      try {
        url = new URL(raw);
      } catch {
        return { internal: false, error: "invalid absolute URL" };
      }
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        return {
          internal: false,
          exceptionReason: `non-HTTP scheme ${url.protocol.replace(/:$/, "")}`,
        };
      }
      if (!firstParty.has(url.origin)) {
        return { internal: false, exceptionReason: "external link not requested" };
      }
      return internal(onOrigin(url, candidateOrigin), raw);
    }
    const sourcePath = sourceRoute.startsWith("/") ? sourceRoute : `/${sourceRoute}`;
    // Joined as text: a path that starts with "//" must stay a path.
    const sourceUrl = new URL(`${candidateOrigin}${sourcePath}`);
    let resolved;
    try {
      resolved = new URL(raw, sourceUrl);
    } catch {
      return { internal: false, error: "invalid relative URL" };
    }
    // Browsers read a backslash as a slash, so "/\\host/page" leaves the site.
    if (resolved.origin !== candidateOrigin) {
      return { internal: false, error: `leaves the site for ${resolved.origin}` };
    }
    return internal(resolved, raw);
  };
}

function isHtmlContentType(contentType) {
  return /text\/html|application\/xhtml\+xml/i.test(String(contentType ?? ""));
}

const IMAGE_TYPE = /^image\//;
const MEDIA_TYPE = /^(?:video|audio)\//;
const HTML_TYPE = /^(?:text\/html|application\/xhtml\+xml)$/;
const JSON_TYPE = /^application\/(?:[\w.-]+\+)?json$/;
/** The content types each file extension may be answered with. */
const FILE_TYPES = {
  html: HTML_TYPE,
  htm: HTML_TYPE,
  css: /^text\/css$/,
  js: /^(?:application|text)\/javascript$/,
  json: /^application\/json$/,
  ndjson: /^application\/(?:x-ndjson|ndjson|octet-stream)$/,
  // Any XML format, such as Atom or RDF, but not an error description.
  xml: /^(?:application|text)\/(?:(?!problem\+)[\w.-]+\+)?xml$/,
  zip: /^application\/(?:zip|x-zip-compressed|octet-stream)$/,
  pdf: /^application\/(?:pdf|octet-stream)$/,
  txt: /^text\/plain$/,
  md: /^text\/(?:markdown|plain)$/,
  // Next and Vercel serve the ledger's signature and public key as these.
  sig: /^application\/(?:pgp-signature|octet-stream)$/,
  pub: /^application\/(?:x-mspublisher|octet-stream)$/,
  ...Object.fromEntries(["png", "webp", "avif", "jpg", "jpeg", "gif", "svg", "ico"].map((name) => [name, IMAGE_TYPE])),
};

/**
 * True when a destination was answered with another kind of content than the
 * reference is for, such as a fallback page or an error body. `name` is the
 * path, or the file name that a download is saved under.
 */
export function isWrongType(kind, name, contentType) {
  const type = String(contentType ?? "").split(";")[0].trim().toLowerCase();
  if (["image", "icon", "social-card"].includes(kind)) return !IMAGE_TYPE.test(type);
  if (kind === "media") return !MEDIA_TYPE.test(type);
  const extension = name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase() ?? "";
  if (Object.hasOwn(FILE_TYPES, extension)) return !FILE_TYPES[extension].test(type);
  if (kind === "download" || kind === "required") return HTML_TYPE.test(type) || JSON_TYPE.test(type);
  if (kind === "canonical") return !HTML_TYPE.test(type);
  // The address does not say what a link leads to: a page such as /releases/v1.2
  // or a file such as /apple-icon. Refuse what an error answer looks like.
  return kind === "link" && (type === "" || type === "text/plain" || JSON_TYPE.test(type));
}

/** Reads until the first byte. A streamed answer does not declare its length. */
async function hasContent(response) {
  if (!response.body) return false;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return false;
      if (value.length > 0) return true;
    }
  } finally {
    await reader.cancel();
  }
}

function isTextContentType(url, contentType) {
  return (
    isHtmlContentType(contentType) ||
    /xml/i.test(String(contentType ?? "")) ||
    /\.xml$/i.test(url.pathname)
  );
}

function candidateUrlWithHash(origin, finalUrl, hash) {
  return `${origin}${finalUrl.pathname}${finalUrl.search}${hash || finalUrl.hash || ""}`;
}

export async function runInternalLinkAudit(options = {}) {
  const base = assertLoopbackBaseUrl(options.baseUrl);
  const origin = base.origin;
  const { siteUrl } = options;
  const limits = { ...DEFAULT_LIMITS, ...(options.limits ?? {}) };
  const fetchImpl = options.fetchImpl ?? fetch;
  const indexableRoutes = [...new Set((options.indexableRoutes ?? []).map(normalizeRoute))];
  const excludedRoutes = [...excludedRouteSet(options.excludedRoutes)];
  const disabledRoutes = [...new Set((options.disabledRoutes ?? []).map(normalizeRoute))];
  const aliases = options.aliases ?? [];
  // A path, or { path, kind } when its name does not say what it holds.
  const requiredPaths = new Map(
    (options.requiredPaths ?? []).map((entry) =>
      typeof entry === "string" ? [entry, "required"] : [entry.path, entry.kind],
    ),
  );
  const firstPartyOrigins = options.firstPartyOrigins ?? [];
  const resolve = createReferenceResolver({ baseUrl: origin, firstPartyOrigins });
  const isDisabledRoute = (pathname) => disabledRoutes.includes(normalizeRoute(pathname));

  // "/pricing/" and "/%70ricing" are the old address "/pricing" too.
  const aliasFor = (pathname) => {
    let decoded = pathname;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      // Not decodable: compare the text as it is.
    }
    return aliases.find(
      ({ from, to }) =>
        decoded === from ||
        (normalizeRoute(from) !== normalizeRoute(to) &&
          normalizeRoute(decoded) === normalizeRoute(from)),
    );
  };

  const records = [];
  const failures = [];
  const recordKeys = new Set();
  const pages = [];
  const queue = [];
  const enqueued = new Set();
  const fetchCache = new Map();
  const documentCache = new Map();
  let requestCount = 0;

  const addRecord = (record) => {
    const normalized = {
      sourcePage: record.sourcePage,
      originalTarget: record.originalTarget,
      resolvedDestination: record.resolvedDestination ?? null,
      httpOutcome: record.httpOutcome ?? null,
      fragmentOutcome: record.fragmentOutcome ?? "not-checked",
      exceptionReason: record.exceptionReason ?? null,
      kind: record.kind ?? "link",
      ...(record.filename ? { filename: record.filename } : {}),
      ok: record.ok ?? true,
      failure: record.failure ?? null,
    };
    const key = [
      normalized.sourcePage,
      normalized.kind,
      normalized.originalTarget,
      normalized.resolvedDestination,
      normalized.exceptionReason,
      normalized.filename,
    ].join("\u0000");
    if (recordKeys.has(key)) return;
    recordKeys.add(key);
    records.push(normalized);
  };

  const addFailure = (message) => {
    if (message) failures.push(message);
  };

  // A page is its exact address. "/x?view=full" can hold other links than "/x".
  const enqueuePage = (page) => {
    if (enqueued.has(page)) return;
    if (enqueued.size >= limits.maxPages) {
      throw new BudgetExceededError(`Page budget of ${limits.maxPages} exceeded.`);
    }
    enqueued.add(page);
    queue.push(page);
  };

  const requestOnce = async (url) => {
    if (requestCount >= limits.maxRequests) {
      throw new BudgetExceededError(`Request budget of ${limits.maxRequests} exceeded.`);
    }
    requestCount += 1;
    let response;
    try {
      response = await fetchImpl(url.href, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(limits.timeoutMs),
        headers: { Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" },
      });
    } catch (error) {
      const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
      return {
        status: 0,
        contentType: "",
        location: null,
        body: null,
        error: timedOut ? "request timed out" : `request failed: ${error?.message ?? String(error)}`,
      };
    }
    const status = response.status;
    const contentType = response.headers.get("content-type") ?? "";
    const location = response.headers.get("location");
    let body = null;
    let empty = false;
    try {
      if (status >= 300 && status < 400) {
        await response.body?.cancel();
      } else if (isTextContentType(url, contentType)) {
        body = await response.text();
        empty = status === 200 && body === "";
        if (body.length > limits.maxBodyChars) {
          return {
            status,
            contentType,
            location,
            body: null,
            error: `response body exceeds ${limits.maxBodyChars} characters`,
          };
        }
      } else if (status === 200) {
        empty = !(await hasContent(response));
      } else {
        await response.body?.cancel();
      }
    } catch (error) {
      return {
        status,
        contentType,
        location,
        body: null,
        error: `response read failed: ${error?.message ?? String(error)}`,
      };
    }
    return { status, contentType, location, body, error: empty ? "empty response" : null };
  };

  const fetchDestination = async (requestedUrl) => {
    const requestUrl = onOrigin(requestedUrl, origin);
    requestUrl.hash = "";
    const key = `${requestUrl.pathname}${requestUrl.search}`;
    if (fetchCache.has(key)) return fetchCache.get(key);
    let current = requestUrl;
    const chain = [];
    let redirectHash = "";
    let result;
    for (let hop = 0; ; hop += 1) {
      const response = await requestOnce(current);
      result = { ...response, finalUrl: current, redirectHash, chain: [...chain] };
      if (response.error) break;
      if (REDIRECT_STATUSES.has(response.status) && response.location) {
        if (hop >= limits.maxRedirects) {
          result = { ...result, error: `more than ${limits.maxRedirects} redirects` };
          break;
        }
        const location = response.location.trim();
        if (location.startsWith("//")) {
          result = {
            ...result,
            error: `external redirect to ${location} was disabled`,
          };
          break;
        }
        let next;
        try {
          next = new URL(location, current);
        } catch {
          result = { ...result, error: `invalid redirect location ${location}` };
          break;
        }
        // Only the canonical address: a redirect to http or the bare domain is a mistake.
        const firstParty = new Set([origin, CANONICAL_ORIGIN]);
        if ((next.protocol !== "http:" && next.protocol !== "https:") || !firstParty.has(next.origin)) {
          result = {
            ...result,
            error: `external redirect to ${location} was disabled`,
          };
          break;
        }
        const candidateOrigin = origin;
        if (next.origin !== candidateOrigin) {
          next = onOrigin(next, candidateOrigin);
        }
        chain.push({
          status: response.status,
          from: `${current.pathname}${current.search}`,
          to: location,
          destination: `${next.pathname}${next.search}${next.hash}`,
        });
        // A browser keeps the last fragment a redirect named.
        redirectHash = next.hash || redirectHash;
        current = onOrigin(next, candidateOrigin);
        current.hash = "";
        continue;
      }
      break;
    }
    fetchCache.set(key, result);
    return result;
  };

  const parsedDocumentFor = (result) => {
    const key = `${result.finalUrl.pathname}${result.finalUrl.search}`;
    if (documentCache.has(key)) return documentCache.get(key);
    const parsed = extractPageDocument(result.body ?? "");
    documentCache.set(key, parsed);
    return parsed;
  };

  const checkFragment = (result, hash) => {
    if (!hash) return { outcome: "not-applicable", missing: null };
    if (!isHtmlContentType(result.contentType)) return { outcome: "not-checked", missing: null };
    const ids = parsedDocumentFor(result).ids;
    const rawFragment = hash.slice(1);
    let decodedFragment = rawFragment;
    try {
      decodedFragment = decodeURIComponent(rawFragment);
    } catch {
      // Keep the raw fragment when percent-decoding fails.
    }
    // "#top" means the top of the page, with or without such an id.
    if (ids.has(rawFragment) || ids.has(decodedFragment) || /^top$/i.test(decodedFragment)) {
      return { outcome: "present", missing: null };
    }
    return { outcome: "missing", missing: rawFragment };
  };

  const processReference = async (sourcePage, ref, documentPath) => {
    const resolution = resolve(ref.target, documentPath);
    if (!resolution.internal) {
      if (resolution.error) {
        const failure = `Source ${sourcePage} has invalid target ${ref.target} (${resolution.error}).`;
        addFailure(failure);
        addRecord({
          sourcePage,
          originalTarget: ref.target,
          kind: ref.kind,
          ok: false,
          failure,
        });
        return;
      }
      addRecord({
        sourcePage,
        originalTarget: ref.target,
        exceptionReason: resolution.exceptionReason ?? "not requested",
        fragmentOutcome: "not-checked",
        kind: ref.kind,
      });
      return;
    }

    if (isDisabledRoute(resolution.pathname)) {
      const failure = `Source ${sourcePage} links to disabled route ${resolution.pathname}.`;
      addFailure(failure);
      addRecord({
        sourcePage,
        originalTarget: ref.target,
        resolvedDestination: resolution.url.href,
        fragmentOutcome: "not-checked",
        exceptionReason: "disabled route must not be linked",
        kind: ref.kind,
        ok: false,
        failure,
      });
      return;
    }

    const alias = aliasFor(resolution.pathname);
    if (alias) {
      const failure = `Source ${sourcePage} links to the old address ${alias.from}; link to ${alias.to}.`;
      addFailure(failure);
      addRecord({
        sourcePage,
        originalTarget: ref.target,
        resolvedDestination: resolution.url.href,
        fragmentOutcome: "not-checked",
        kind: ref.kind,
        ok: false,
        failure,
      });
      return;
    }

    const result = await fetchDestination(resolution.url);
    const finalUrl = result.finalUrl ?? resolution.url;
    const finalRoute = normalizeRoute(finalUrl.pathname);
    const hash = result.redirectHash || resolution.hash || "";
    const displayTarget = `${finalRoute}${finalUrl.search}${hash}`;
    const resolvedDestination = result.error
      ? resolution.url.href
      : candidateUrlWithHash(origin, finalUrl, hash);
    let failure = null;
    let fragmentOutcome = "not-applicable";
    if (result.error) {
      failure = `Source ${sourcePage} links to ${displayTarget} (${result.error}).`;
      fragmentOutcome = "not-checked";
    } else if (result.status < 200 || result.status >= 300 || [204, 205].includes(result.status)) {
      failure = `Source ${sourcePage} links to ${displayTarget} (HTTP ${result.status}).`;
      fragmentOutcome = "not-checked";
    } else {
      const name = /\.\w+$/.test(ref.filename ?? "") ? ref.filename : resolution.url.pathname;
      if (isWrongType(ref.kind, name, result.contentType)) {
        failure = `Source ${sourcePage} links to ${displayTarget}, which returned the wrong type (${result.contentType || "none"}).`;
      }
      const fragment = checkFragment(result, hash);
      fragmentOutcome = fragment.outcome;
      if (fragment.missing !== null) {
        failure = `Source ${sourcePage} links to missing fragment ${displayTarget}.`;
      }
    }
    if (failure) addFailure(failure);
    addRecord({
      sourcePage,
      originalTarget: ref.target,
      resolvedDestination,
      httpOutcome: result.status || null,
      fragmentOutcome,
      kind: ref.kind,
      filename: ref.filename,
      ok: !failure,
      failure,
    });

    if (
      !failure &&
      result.status === 200 &&
      isHtmlContentType(result.contentType) &&
      (ref.kind === "link" || ref.kind === "canonical")
    ) {
      enqueuePage(`${finalUrl.pathname}${finalUrl.search}`);
    }
  };

  try {
    for (const route of indexableRoutes) enqueuePage(route);

    while (queue.length > 0) {
      const sourcePage = queue.shift();
      const pageResult = await fetchDestination(new URL(`${origin}${sourcePage}`));
      const finalPage = `${pageResult.finalUrl.pathname}${pageResult.finalUrl.search}`;
      if (!pages.includes(finalPage)) pages.push(finalPage);
      if (pageResult.error) {
        addFailure(`Source ${sourcePage} failed (${pageResult.error}).`);
        addRecord({
          sourcePage,
          originalTarget: sourcePage,
          resolvedDestination: candidateUrlWithHash(origin, pageResult.finalUrl, ""),
          httpOutcome: pageResult.status || null,
          fragmentOutcome: "not-checked",
          kind: "page",
          ok: false,
          failure: `Source ${sourcePage} failed (${pageResult.error}).`,
        });
        continue;
      }
      if (pageResult.status !== 200 || !isHtmlContentType(pageResult.contentType)) {
        const failure = `Source ${sourcePage} returned HTTP ${pageResult.status}${isHtmlContentType(pageResult.contentType) ? "" : " (not HTML)"}.`;
        addFailure(failure);
        addRecord({
          sourcePage,
          originalTarget: sourcePage,
          resolvedDestination: candidateUrlWithHash(origin, pageResult.finalUrl, ""),
          httpOutcome: pageResult.status || null,
          fragmentOutcome: "not-checked",
          kind: "page",
          ok: false,
          failure,
        });
        continue;
      }
      if (pageResult.chain.length > 0 && indexableRoutes.includes(sourcePage)) {
        const failure = `Indexable route ${sourcePage} redirects to ${pageResult.chain.at(-1).destination}.`;
        addFailure(failure);
        addRecord({
          sourcePage,
          originalTarget: sourcePage,
          resolvedDestination: candidateUrlWithHash(origin, pageResult.finalUrl, ""),
          httpOutcome: pageResult.chain[0].status,
          fragmentOutcome: "not-checked",
          kind: "page",
          ok: false,
          failure,
        });
      }
      const document = parsedDocumentFor(pageResult);
      documentCache.set(`${pageResult.finalUrl.pathname}${pageResult.finalUrl.search}`, document);
      for (const ref of document.references) {
        await processReference(sourcePage, ref, finalPage);
      }
    }

    const sitemapUrl = new URL("/sitemap.xml", origin);
    const sitemapResult = await fetchDestination(sitemapUrl);
    const sitemapFailures = [];
    if (sitemapResult.error) {
      sitemapFailures.push(`Sitemap request failed (${sitemapResult.error}).`);
    } else if (sitemapResult.status !== 200 || typeof sitemapResult.body !== "string") {
      sitemapFailures.push(`Sitemap request returned HTTP ${sitemapResult.status} without an XML body.`);
    } else {
      sitemapFailures.push(
        ...compareSitemapRoutes({
          xml: sitemapResult.body,
          siteUrl,
          indexableRoutes,
          excludedRoutes,
        }),
      );
    }
    for (const message of sitemapFailures) addFailure(message);
    addRecord({
      sourcePage: "/sitemap.xml",
      originalTarget: "/sitemap.xml",
      resolvedDestination: candidateUrlWithHash(origin, sitemapResult.finalUrl ?? sitemapUrl, ""),
      httpOutcome: sitemapResult.status || null,
      fragmentOutcome: "not-applicable",
      kind: "sitemap",
      ok: sitemapFailures.length === 0,
      failure: sitemapFailures.length === 0 ? null : sitemapFailures.join(" "),
    });

    for (const alias of aliases) {
      const aliasUrl = new URL(alias.from, origin);
      const aliasResult = await fetchDestination(aliasUrl);
      const firstHop = aliasResult.chain?.[0] ?? null;
      const expectedStatuses = alias.statuses ?? [301, 308];
      let failure = null;
      if (aliasResult.error) {
        failure = `Route alias ${alias.from} failed (${aliasResult.error}).`;
      } else if (!firstHop) {
        failure = `Route alias ${alias.from} did not redirect to ${alias.to}.`;
      } else if (!expectedStatuses.includes(firstHop.status)) {
        failure = `Route alias ${alias.from} returned HTTP ${firstHop.status}, expected ${expectedStatuses.join(" or ")}.`;
      } else if (firstHop.destination !== alias.to) {
        failure = `Route alias ${alias.from} redirected to ${firstHop.destination}, expected ${alias.to}.`;
      } else if (aliasResult.chain.length > 1) {
        failure = `Route alias ${alias.from} redirects ${aliasResult.chain.length} times, expected once.`;
      } else if (aliasResult.status !== 200) {
        failure = `Route alias ${alias.from} destination ${alias.to} returned HTTP ${aliasResult.status}.`;
      }
      if (failure) addFailure(failure);
      addRecord({
        sourcePage: alias.from,
        originalTarget: alias.from,
        resolvedDestination: candidateUrlWithHash(
          origin,
          aliasResult.finalUrl ?? aliasUrl,
          new URL(alias.to, origin).hash,
        ),
        httpOutcome: firstHop?.status ?? aliasResult.status ?? null,
        fragmentOutcome: "not-applicable",
        exceptionReason: alias.reason ?? `approved route alias ${alias.from} -> ${alias.to}`,
        kind: "alias",
        ok: !failure,
        failure,
      });
    }

    for (const disabledRoute of disabledRoutes) {
      const routeUrl = new URL(disabledRoute, origin);
      const disabledResult = await fetchDestination(routeUrl);
      let failure = null;
      if (disabledResult.error) {
        failure = `Disabled route ${disabledRoute} request failed (${disabledResult.error}).`;
      } else if (disabledResult.chain.length > 0) {
        failure = `Disabled route ${disabledRoute} redirects to ${disabledResult.chain.at(-1).destination}, expected a direct 404.`;
      } else if (disabledResult.status !== 404) {
        failure = `Disabled route ${disabledRoute} returned HTTP ${disabledResult.status}, expected 404.`;
      }
      if (failure) addFailure(failure);
      addRecord({
        sourcePage: disabledRoute,
        originalTarget: disabledRoute,
        resolvedDestination: candidateUrlWithHash(origin, disabledResult.finalUrl ?? routeUrl, ""),
        httpOutcome: disabledResult.status || null,
        fragmentOutcome: "not-applicable",
        exceptionReason: "intended disabled route (ENABLE_SOC2_MAPPING off)",
        kind: "disabled-route",
        ok: !failure,
        failure,
      });
    }

    for (const [requiredPath, requiredKind] of requiredPaths) {
      const requiredUrl = new URL(requiredPath, origin);
      const requiredResult = await fetchDestination(requiredUrl);
      let failure = null;
      if (requiredResult.error) {
        failure = `Required destination ${requiredPath} failed (${requiredResult.error}).`;
      } else if (requiredResult.chain.length > 0) {
        failure = `Required destination ${requiredPath} redirects to ${requiredResult.chain.at(-1).destination}.`;
      } else if (requiredResult.status !== 200) {
        failure = `Required destination ${requiredPath} returned HTTP ${requiredResult.status}.`;
      } else if (isWrongType(requiredKind, requiredPath, requiredResult.contentType)) {
        failure = `Required destination ${requiredPath} returned the wrong type (${requiredResult.contentType || "none"}).`;
      }
      if (failure) addFailure(failure);
      addRecord({
        sourcePage: requiredPath,
        originalTarget: requiredPath,
        resolvedDestination: candidateUrlWithHash(origin, requiredResult.finalUrl ?? requiredUrl, ""),
        httpOutcome: requiredResult.status || null,
        fragmentOutcome: "not-applicable",
        kind: "required",
        ok: !failure,
        failure,
      });
    }
  } catch (error) {
    if (error instanceof BudgetExceededError) {
      addFailure(error.message);
    } else {
      throw error;
    }
  }

  const stableRecords = records.toSorted((left, right) => {
    const keys = [
      "sourcePage",
      "kind",
      "originalTarget",
      "resolvedDestination",
      "exceptionReason",
      "filename",
      "httpOutcome",
      "fragmentOutcome",
      "failure",
    ];
    for (const key of keys) {
      const a = String(left[key] ?? "");
      const b = String(right[key] ?? "");
      if (a !== b) return a < b ? -1 : 1;
    }
    return 0;
  });
  const stableFailures = [...new Set(failures)].toSorted();
  const exceptionCount = stableRecords.filter((record) => record.exceptionReason).length;
  return {
    schemaVersion: 1,
    ok: stableFailures.length === 0,
    baseUrl: origin,
    summary: {
      pages: pages.length,
      references: stableRecords.length,
      failures: stableFailures.length,
      exceptions: exceptionCount,
      requests: requestCount,
      redirects: [...fetchCache.values()].reduce((total, result) => total + (result.chain?.length ?? 0), 0),
    },
    pages: pages.toSorted(),
    failures: stableFailures,
    records: stableRecords,
  };
}
