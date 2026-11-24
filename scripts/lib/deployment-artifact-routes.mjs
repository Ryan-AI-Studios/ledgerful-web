const policyName = "content-security-policy";
const fallbackPattern = "^(?:/(.*))(?:/)?$";
const slashRedirectPattern = "^(?:/((?:[^/]+?)(?:/(?:[^/]+?))*))/$";
const pricingPatterns = new Set(["^/pricing(?:/)?$", "^(?!/_next)/pricing(?:/)?$"]);
const phaseOrder = ["filesystem", "resource", "miss", "rewrite", "hit", "error"];

export function requireArtifact(condition, message) {
  if (!condition) throw new Error(message);
}

function keysOnly(value, keys) {
  return Object.keys(value).every((key) => keys.includes(key));
}

function normalizeSlashes(source) {
  return typeof source === "string" ? source.replaceAll("\\/", "/") : "";
}

function literalPattern(route) {
  return `^${route.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:/)?$`;
}

function policyHeader(entries) {
  const names = new Set();
  let policy;
  for (const [name, value] of entries) {
    requireArtifact(typeof name === "string" && typeof value === "string", "Invalid route header");
    const key = name.toLowerCase();
    requireArtifact(!names.has(key), "Duplicate route header");
    names.add(key);
    requireArtifact(key !== `${policyName}-report-only`, "Unexpected report-only CSP route header");
    if (key === policyName) policy = value;
  }
  return policy;
}

function orderedPolicies(records, publicRoutes) {
  const routesByPattern = new Map(publicRoutes.map((route) => [literalPattern(route), route]));
  const [fallback, ...specific] = records;
  requireArtifact(fallback?.pattern === fallbackPattern && fallback.policy, "CSP catch-all must come first");
  const policies = new Map();
  for (const { pattern, policy } of specific) {
    const route = routesByPattern.get(pattern);
    requireArtifact(route && !policies.has(route) && policy, "Unexpected or repeated concrete CSP rule");
    policies.set(route, policy);
  }
  requireArtifact(policies.size === publicRoutes.length, "Concrete CSP rule set differs from prerender inventory");
  return { fallback: fallback.policy, policies };
}

export function nextPolicies(manifest, publicRoutes) {
  requireArtifact(manifest.version === 3 && manifest.appType === "app" && manifest.basePath === "", "Unsupported Next route manifest");
  requireArtifact(
    Array.isArray(manifest.onMatchHeaders) && !manifest.onMatchHeaders.length &&
    manifest.rewriteHeaders?.pathHeader === "x-nextjs-rewritten-path" &&
    manifest.rewriteHeaders?.queryHeader === "x-nextjs-rewritten-query" &&
    keysOnly(manifest.rewriteHeaders, ["pathHeader", "queryHeader"]) &&
    manifest.rewrites && keysOnly(manifest.rewrites, ["beforeFiles", "afterFiles", "fallback"]) &&
    ["beforeFiles", "afterFiles", "fallback"].every((kind) => Array.isArray(manifest.rewrites[kind]) && !manifest.rewrites[kind].length),
    "Unexpected Next rewrite or on-match header rules",
  );
  requireArtifact(manifest.pages404 === true && manifest.dynamicRoutes?.length === 1 &&
    manifest.dynamicRoutes[0].page === "/ledger/[txId]" && manifest.dynamicRoutes[0].regex === "^/ledger/([^/]+?)(?:/)?$",
  "Unexpected Next error or dynamic HTML routing");
  const [trailing, pricing] = manifest.redirects ?? [];
  requireArtifact(manifest.redirects?.length === 2 && trailing.source === "/:path+/" && trailing.destination === "/:path+" &&
    trailing.statusCode === 308 && normalizeSlashes(trailing.regex) === slashRedirectPattern &&
    pricing.source === "/pricing" && pricing.destination === "/editions" && pricing.statusCode === 301 &&
    pricingPatterns.has(normalizeSlashes(pricing.regex)) && !trailing.has && !trailing.missing && !pricing.has && !pricing.missing,
  "Unexpected Next redirect rules");
  const records = manifest.headers.map((record) => {
    const pattern = normalizeSlashes(record.regex);
    requireArtifact(keysOnly(record, ["source", "regex", "headers"]) &&
      (pattern === fallbackPattern ? record.source === "/(.*)" : pattern === literalPattern(record.source)),
    "Unsupported Next header route");
    const policy = policyHeader(record.headers.map(({ key, value }) => [key, value]));
    requireArtifact(policy, "Next header rule is missing CSP");
    return { pattern, policy };
  });
  return orderedPolicies(records, publicRoutes);
}

// Only recognize generated routing we can account for on an anonymous ordinary
// HTML GET. RSC requests, platform runtime behavior and deployment binding are
// outside this offline check.
const rscDestinations = new Set(["/$path.segments/$segmentPath.segment.rsc", "/index.segments/$segmentPath.segment.rsc", "/index.rsc", "/$1.rsc"]);
const rscPatterns = new Set(["/(?<path>.+?)(?:/)?$", "^/?$", "^/?", "^/((?!.+\\.rsc).+?)(?:/)?$"]);
const segmentPattern = "^/(?<path>.+)(?<rscSuffix>\\.segments/.+\\.segment\\.rsc)(?:/)?$";
const ledgerDraftPattern = "^[/]?/ledger/(?<nxtPtxId>[^/]+?)(\\.rsc|\\.segments/.+\\.segment\\.rsc|)(?:/)?$";

function simpleHeaders(rule, names) {
  return Object.keys(rule.headers ?? {}).every((name) => names.includes(name.toLowerCase()));
}

function generatedPassThrough(rule, src, phase) {
  if (phase === "pre") {
    if (src === "/_next/__private/trace") return keysOnly(rule, ["src", "dest", "status", "continue"]) && rule.dest === "/404" && rule.status === 404 && rule.continue === true;
    if (src === "/404/?") return keysOnly(rule, ["src", "status", "continue", "missing"]) && rule.status === 404 && rule.continue === true &&
      rule.missing?.length === 1 && rule.missing[0].type === "header" && rule.missing[0].key === "x-prerender-revalidate" && keysOnly(rule.missing[0], ["type", "key"]);
    if (src === "/500" || src === "/500/?") return keysOnly(rule, ["src", "status", "continue"]) && rule.status === 500 && rule.continue === true;
    return rscPatterns.has(src) && rscDestinations.has(rule.dest) && rule.continue === true && rule.override === true &&
      keysOnly(rule, ["src", "dest", "has", "continue", "override", "headers"]) && simpleHeaders(rule, ["vary"]) &&
      Array.isArray(rule.has) && rule.has.some((condition) => condition.type === "header" && condition.key === "rsc" && condition.value === "1");
  }
  if (phase === "filesystem") {
    const pairs = new Map([
      ["/index(\\.action|\\.rsc)", "/"], ["/_next/data/(.*)", "/_next/data/$1"],
      ["/\\.rsc$", "/index.rsc"], ["/(.+)/\\.rsc$", "/$1.rsc"],
      ["/\\.prefetch\\.rsc$", "/__index.prefetch.rsc"], ["/(.+)/\\.prefetch\\.rsc$", "/$1.prefetch.rsc"],
    ]);
    return pairs.get(src) === rule.dest && pairs.has(src) && keysOnly(rule, ["src", "dest", "check", "continue"]) &&
      (src === "/index(\\.action|\\.rsc)" ? rule.continue === true : rule.check === true);
  }
  if (phase === "resource") return src === "/.*" && rule.status === 404 && keysOnly(rule, ["src", "status"]);
  if (phase === "miss" && src === "/_next/static/.+") {
    return rule.status === 404 && rule.dest === "/_next/static/not-found.txt" && rule.check === true &&
      keysOnly(rule, ["src", "status", "dest", "check", "headers"]) && simpleHeaders(rule, ["content-type"]);
  }
  if ((phase === "miss" || phase === "rewrite") && src === segmentPattern) {
    return rule.dest === "/$path.rsc" && rule.check === true && keysOnly(rule, ["src", "dest", "check", "override"]);
  }
  if (phase === "rewrite" && src === ledgerDraftPattern) {
    return rule.dest === "/ledger/[txId]$2?nxtPtxId=$nxtPtxId" && rule.check === true &&
      keysOnly(rule, ["src", "dest", "has", "check"]) && rule.has?.length === 1 &&
      rule.has[0].type === "cookie" && rule.has[0].key === "__prerender_bypass" && typeof rule.has[0].value === "string";
  }
  if (phase === "hit") return rule.continue === true && rule.important === true &&
    keysOnly(rule, ["src", "continue", "important", "headers"]) && simpleHeaders(rule, ["cache-control", "x-matched-path"]);
  return false;
}

export function packagePolicies(config, publicRoutes) {
  const daemons = config.daemons;
  const validDaemons = !Object.hasOwn(config, "daemons") ||
    (daemons !== null && typeof daemons === "object" && Object.getPrototypeOf(daemons) === Object.prototype &&
      Reflect.ownKeys(daemons).length === 0);
  requireArtifact(config.version === 3 && Array.isArray(config.routes) && validDaemons &&
    keysOnly(config, ["version", "routes", "overrides", "framework", "images", "crons", "daemons"]), "Unsupported Vercel package route manifest");
  let phase = "pre";
  const phases = [];
  const records = [];
  const errors = [];
  const redirects = [];
  const fallbackStatuses = [];
  let resourceFallback = false;
  for (const [index, rule] of config.routes.entries()) {
    if (Object.hasOwn(rule, "handle")) {
      requireArtifact(keysOnly(rule, ["handle"]) && rule.handle === phaseOrder[phases.length], "Unsupported Vercel routing phase order");
      phases.push(rule.handle);
      phase = rule.handle;
      continue;
    }
    const src = normalizeSlashes(rule.src);
    requireArtifact(src, `Invalid Vercel route at index ${index}`);
    const headers = Object.entries(rule.headers ?? {});
    const policy = policyHeader(headers);
    if (policy !== undefined) {
      requireArtifact(phase === "pre" && rule.continue === true && keysOnly(rule, ["src", "headers", "continue"]),
        `Unsupported CSP rule at Vercel route index ${index}`);
      records.push({ pattern: src, policy });
      continue;
    }
    if (phase === "pre" && (src === slashRedirectPattern || pricingPatterns.has(src))) {
      const trailing = src === slashRedirectPattern;
      const location = headers.find(([name]) => name.toLowerCase() === "location")?.[1];
      requireArtifact(rule.status === (trailing ? 308 : 301) && location === (trailing ? "/$1" : "/editions") &&
        simpleHeaders(rule, ["location"]) && keysOnly(rule, ["src", "dest", "status", "headers", "continue"]) &&
        (trailing ? rule.continue === true && rule.dest === undefined : !rule.continue && [undefined, "/editions"].includes(rule.dest)),
      "Unexpected Vercel redirect contract");
      redirects.push(rule.status);
      continue;
    }
    if (phase === "error") {
      requireArtifact(src === "/.*" && [404, 500].includes(rule.status) && rule.dest === `/${rule.status}` &&
        keysOnly(rule, ["src", "dest", "status", "headers"]) && simpleHeaders(rule, ["x-next-error-status"]),
      "Unexpected Vercel error destination");
      errors.push(rule.status);
      continue;
    }
    requireArtifact(generatedPassThrough(rule, src, phase), `Unsupported Vercel route at index ${index} in ${phase} phase`);
    if (phase === "pre" && (src === "/404/?" || src === "/500" || src === "/500/?")) fallbackStatuses.push(rule.status);
    if (phase === "resource") {
      requireArtifact(!resourceFallback, "Repeated Vercel resource fallback");
      resourceFallback = true;
    }
  }
  requireArtifact(phases.length === phaseOrder.length && resourceFallback && fallbackStatuses.join() === "404,500" &&
    errors.join() === "404,500" && redirects.join() === "308,301", "Vercel redirect or fallback routing is incomplete");
  for (const status of [404, 500]) {
    const override = config.overrides?.[`${status}.html`];
    requireArtifact(override?.path === String(status) && override.contentType === "text/html; charset=utf-8", "Vercel static fallback override is missing or invalid");
  }
  for (const [file, override] of Object.entries(config.overrides ?? {})) {
    requireArtifact(["404.html", "500.html"].includes(file) ||
      (file === "_next/static/not-found.txt" && override.contentType === "text/plain" && override.path === undefined) ||
      (file === `${override.path}.json` && override.contentType === "application/json" &&
        /^(?:404|500)(?:\.rsc|\.segments\/.*\.rsc)$/.test(override.path)), "Unsupported Vercel file override");
  }
  return orderedPolicies(records, publicRoutes);
}
