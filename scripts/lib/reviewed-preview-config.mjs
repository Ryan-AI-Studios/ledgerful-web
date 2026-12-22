import { isDeepStrictEqual } from "node:util";
import { packagePolicies, requireArtifact } from "./deployment-artifact-routes.mjs";

const errors = ["/_not-found", "/_global-error"];
const fallbackHeaders = {
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=()",
  "strict-transport-security": "max-age=300",
};

// Output API policy first recorded on Next 16.5.0 and re-qualified for
// each later version before the pin moved. For 16.5.3, no-deploy `vercel build`
// runs of the change at 9f16f75 (run 51099473383; later commits touch comments
// and semver only) and of main on 16.5.1 (run 51099479899) produced the same images, overrides, crons and 633 routes in the same order
// once per-build hashes and commit IDs are masked; only framework.version
// differed. Runs 49533416865 and 49533976972 found only framework.version
// different between 16.5.1 and 16.5.0 (629 routes). Recorded for the Preview
// builder. A change to framework, scheduler, image or routing policy needs
// qualification on the protected validator. Build IDs, concrete pages and
// their CSP hashes come from the separately checked candidate artifacts.
const framework = { slug: "nextjs", version: "16.5.3" };
export { framework as reviewedPreviewFramework };
const images = {
  domains: [],
  sizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840, 32, 48, 64, 96, 128, 256, 384],
  qualities: [75],
  remotePatterns: [],
  localPatterns: [{
    pathname: String.raw`^(?:(?!(?:^|\/)\.{1,2}(?:\/|$))(?:(?:(?!(?:^|\/)\.{1,2}(?:\/|$)).)*?)\/?)$`,
    search: "",
  }],
  minimumCacheTTL: 14400,
  formats: ["image/webp"],
  dangerouslyAllowSVG: false,
  contentSecurityPolicy: "script-src 'none'; frame-src 'none'; sandbox;",
  contentDispositionType: "attachment",
};
const overrides = Object.fromEntries([
  ...[404, 500].flatMap((status) => [
    [`${status}.html`, { path: String(status), contentType: "text/html; charset=utf-8" }],
    [`${status}.rsc.json`, { path: `${status}.rsc`, contentType: "application/json" }],
    [`${status}.segments/_tree.segment.rsc.json`, {
      path: `${status}.segments/_tree.segment.rsc`, contentType: "application/json",
    }],
  ]),
  ["_next/static/not-found.txt", { contentType: "text/plain" }],
]);

const beforeCsp = [
  {
    src: "^(?:/((?:[^/]+?)(?:/(?:[^/]+?))*))/$",
    headers: { location: "/$1" }, status: 308, continue: true,
  },
  { src: "/_next/__private/trace", dest: "/404", status: 404, continue: true },
];

const rsc = { type: "header", key: "rsc", value: "1" };
const segmentHeaders = [
  rsc,
  { type: "header", key: "next-router-prefetch", value: "1" },
  { type: "header", key: "next-router-segment-prefetch", value: "/(?<segmentPath>.+)" },
];
const rscResponseHeaders = {
  vary: "rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch",
};
const segmentPattern = String.raw`^/(?<path>.+)(?<rscSuffix>\.segments/.+\.segment\.rsc)(?:/)?$`;

function afterCsp(sha) {
  return [
    { src: "/404/?", status: 404, continue: true, missing: [{ type: "header", key: "x-prerender-revalidate" }] },
    { src: "/500", status: 500, continue: true },
    { src: "^(?!/_next)/pricing(?:/)?$", headers: { location: "/editions" }, status: 301 },
    {
      src: "/(?<path>.+?)(?:/)?$", dest: "/$path.segments/$segmentPath.segment.rsc",
      has: segmentHeaders, continue: true, override: true,
    },
    {
      src: "^/?$", dest: "/index.segments/$segmentPath.segment.rsc",
      has: segmentHeaders, continue: true, override: true,
    },
    { src: "^/?", has: [rsc], dest: "/index.rsc", headers: rscResponseHeaders, continue: true, override: true },
    {
      src: String.raw`^/((?!.+\.rsc).+?)(?:/)?$`, has: [rsc], dest: "/$1.rsc",
      headers: rscResponseHeaders, continue: true, override: true,
    },
    { handle: "filesystem" },
    { src: String.raw`/index(\.action|\.rsc)`, dest: "/", continue: true },
    { src: String.raw`/\.prefetch\.rsc$`, dest: "/__index.prefetch.rsc", check: true },
    { src: String.raw`/(.+)/\.prefetch\.rsc$`, dest: "/$1.prefetch.rsc", check: true },
    { src: String.raw`/\.rsc$`, dest: "/index.rsc", check: true },
    { src: String.raw`/(.+)/\.rsc$`, dest: "/$1.rsc", check: true },
    { handle: "resource" },
    { src: "/.*", status: 404 },
    { handle: "miss" },
    {
      src: "/_next/static/.+", status: 404, check: true, dest: "/_next/static/not-found.txt",
      headers: { "content-type": "text/plain; charset=utf-8" },
    },
    { src: segmentPattern, dest: "/$path.rsc", check: true },
    { handle: "rewrite" },
    { src: segmentPattern, dest: "/$path.rsc", check: true, override: true },
    { handle: "hit" },
    {
      src: `/_next/static/(?:[^/]+/pages|pages|chunks|runtime|css|image|media|${sha})/.+`,
      headers: { "cache-control": "public,max-age=31536000,immutable" }, continue: true, important: true,
    },
    { src: "/index(?:/)?", headers: { "x-matched-path": "/" }, continue: true, important: true },
    { src: "/((?!index$).*?)(?:/)?", headers: { "x-matched-path": "/$1" }, continue: true, important: true },
    { handle: "error" },
    { src: "/.*", dest: "/404", status: 404, headers: { "x-next-error-status": "404" } },
    { src: "/.*", dest: "/500", status: 500, headers: { "x-next-error-status": "500" } },
  ];
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizedRule(rule) {
  requireArtifact(isObject(rule), "Expected a Vercel Preview route object");
  if (!Object.hasOwn(rule, "headers")) return rule;
  requireArtifact(isObject(rule.headers), "Expected a Vercel Preview route header object");
  const headers = Object.entries(rule.headers).map(([name, value]) => [name.toLowerCase(), value]);
  requireArtifact(new Set(headers.map(([name]) => name)).size === headers.length,
    "Duplicate Vercel Preview route header");
  return { ...rule, headers: Object.fromEntries(headers) };
}

export function verifyReviewedPreviewConfig(config, { expectedSha, publicRoutes, cspManifest }) {
  requireArtifact(typeof expectedSha === "string" && /^[a-f0-9]{40}$/.test(expectedSha),
    "Expected the reviewed source SHA for Vercel routing");
  requireArtifact(Array.isArray(publicRoutes) && publicRoutes.length > 0 &&
    publicRoutes.every((route) => typeof route === "string" && route.startsWith("/") && !errors.includes(route)) &&
    new Set(publicRoutes).size === publicRoutes.length, "Expected distinct concrete Preview routes");
  const expectedManifestRoutes = [...publicRoutes, ...errors];
  requireArtifact(isObject(cspManifest) && Object.keys(cspManifest).length === expectedManifestRoutes.length &&
    expectedManifestRoutes.every((route) => Object.hasOwn(cspManifest, route)),
  "Preview CSP manifest route roster differs from the verified prerender pages");

  requireArtifact(isObject(config) && config.version === 3 && Array.isArray(config.routes),
    "Expected Vercel output config version 3");
  requireArtifact(isDeepStrictEqual(config.framework, framework), "Unsupported Preview framework metadata");
  requireArtifact(isDeepStrictEqual(config.crons, []), "Unexpected Preview cron metadata");
  requireArtifact(isDeepStrictEqual(config.images, images), "Unsupported Preview image policy");
  requireArtifact(isDeepStrictEqual(config.overrides, overrides), "Unsupported Preview static overrides");

  const suffix = afterCsp(expectedSha);
  const cspCount = publicRoutes.length + 1;
  requireArtifact(config.routes.length === beforeCsp.length + cspCount + suffix.length,
    "Vercel Preview route count differs from the protected policy");
  const rules = config.routes.map(normalizedRule);
  const cspEnd = beforeCsp.length + cspCount;
  requireArtifact(isDeepStrictEqual(rules.slice(0, beforeCsp.length), beforeCsp),
    "Vercel Preview pre-CSP routing differs from the protected policy");
  requireArtifact(isDeepStrictEqual(rules.slice(cspEnd), suffix),
    "Vercel Preview route phases or request handling differ from the protected policy");

  for (const [index, rule] of rules.slice(beforeCsp.length, cspEnd).entries()) {
    const { "content-security-policy": policy, ...extra } = rule.headers ?? {};
    requireArtifact(typeof policy === "string" && policy.length > 0 &&
      isDeepStrictEqual(extra, index === 0 ? fallbackHeaders : {}),
    "Vercel Preview CSP header group contains unexpected response headers");
  }
  return packagePolicies(config, publicRoutes);
}
