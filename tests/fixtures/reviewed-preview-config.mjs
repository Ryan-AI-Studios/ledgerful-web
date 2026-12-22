// Reduced shape recorded from a retained package produced by the pinned
// builder on Next 16.5.0; the 16.5.1 and 16.5.3 builds were compared and differ only in
// framework.version (see scripts/lib/reviewed-preview-config.mjs). Keep three ordinary CSP rows and substitute synthetic CSP and SHA.
const routeFixture = [
  {"src":"^(?:/((?:[^/]+?)(?:/(?:[^/]+?))*))/$","headers":{"Location":"/$1"},"status":308,"continue":true},
  {"src":"/_next/__private/trace","dest":"/404","status":404,"continue":true},
  {"src":"^(?:/(.*))(?:/)?$","headers":{"Content-Security-Policy":"script-src 'self'","X-Frame-Options":"DENY","X-Content-Type-Options":"nosniff","Referrer-Policy":"strict-origin-when-cross-origin","Permissions-Policy":"camera=(), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=()","Strict-Transport-Security":"max-age=300"},"continue":true},
  {"src":"^/(?:/)?$","headers":{"Content-Security-Policy":"script-src 'self'"},"continue":true},
  {"src":"^/architecture(?:/)?$","headers":{"Content-Security-Policy":"script-src 'self'"},"continue":true},
  {"src":"/404/?","status":404,"continue":true,"missing":[{"type":"header","key":"x-prerender-revalidate"}]},
  {"src":"/500","status":500,"continue":true},
  {"src":"^(?!/_next)/pricing(?:/)?$","headers":{"Location":"/editions"},"status":301},
  {"src":"/(?<path>.+?)(?:/)?$","dest":"/$path.segments/$segmentPath.segment.rsc","has":[{"type":"header","key":"rsc","value":"1"},{"type":"header","key":"next-router-prefetch","value":"1"},{"type":"header","key":"next-router-segment-prefetch","value":"/(?<segmentPath>.+)"}],"continue":true,"override":true},
  {"src":"^/?$","dest":"/index.segments/$segmentPath.segment.rsc","has":[{"type":"header","key":"rsc","value":"1"},{"type":"header","key":"next-router-prefetch","value":"1"},{"type":"header","key":"next-router-segment-prefetch","value":"/(?<segmentPath>.+)"}],"continue":true,"override":true},
  {"src":"^/?","has":[{"type":"header","key":"rsc","value":"1"}],"dest":"/index.rsc","headers":{"vary":"rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch"},"continue":true,"override":true},
  {"src":"^/((?!.+\\.rsc).+?)(?:/)?$","has":[{"type":"header","key":"rsc","value":"1"}],"dest":"/$1.rsc","headers":{"vary":"rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch"},"continue":true,"override":true},
  {"handle":"filesystem"},
  {"src":"/index(\\.action|\\.rsc)","dest":"/","continue":true},
  {"src":"/\\.prefetch\\.rsc$","dest":"/__index.prefetch.rsc","check":true},
  {"src":"/(.+)/\\.prefetch\\.rsc$","dest":"/$1.prefetch.rsc","check":true},
  {"src":"/\\.rsc$","dest":"/index.rsc","check":true},
  {"src":"/(.+)/\\.rsc$","dest":"/$1.rsc","check":true},
  {"handle":"resource"},
  {"src":"/.*","status":404},
  {"handle":"miss"},
  {"src":"/_next/static/.+","status":404,"check":true,"dest":"/_next/static/not-found.txt","headers":{"content-type":"text/plain; charset=utf-8"}},
  {"src":"^/(?<path>.+)(?<rscSuffix>\\.segments/.+\\.segment\\.rsc)(?:/)?$","dest":"/$path.rsc","check":true},
  {"handle":"rewrite"},
  {"src":"^/(?<path>.+)(?<rscSuffix>\\.segments/.+\\.segment\\.rsc)(?:/)?$","dest":"/$path.rsc","check":true,"override":true},
  {"handle":"hit"},
  {"src":"/_next/static/(?:[^/]+/pages|pages|chunks|runtime|css|image|media|aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa)/.+","headers":{"cache-control":"public,max-age=31536000,immutable"},"continue":true,"important":true},
  {"src":"/index(?:/)?","headers":{"x-matched-path":"/"},"continue":true,"important":true},
  {"src":"/((?!index$).*?)(?:/)?","headers":{"x-matched-path":"/$1"},"continue":true,"important":true},
  {"handle":"error"},
  {"src":"/.*","dest":"/404","status":404,"headers":{"x-next-error-status":"404"}},
  {"src":"/.*","dest":"/500","status":500,"headers":{"x-next-error-status":"500"}}
];
const frozenFixture = {
  version: 3,
  framework: {"slug":"nextjs","version":"16.5.3"},
  crons: [],
  images: {
    "domains": [],
    "sizes": [
      640,
      750,
      828,
      1080,
      1200,
      1920,
      2048,
      3840,
      32,
      48,
      64,
      96,
      128,
      256,
      384
    ],
    "qualities": [
      75
    ],
    "remotePatterns": [],
    "localPatterns": [
      {
        "pathname": "^(?:(?!(?:^|\\/)\\.{1,2}(?:\\/|$))(?:(?:(?!(?:^|\\/)\\.{1,2}(?:\\/|$)).)*?)\\/?)$",
        "search": ""
      }
    ],
    "minimumCacheTTL": 14400,
    "formats": [
      "image/webp"
    ],
    "dangerouslyAllowSVG": false,
    "contentSecurityPolicy": "script-src 'none'; frame-src 'none'; sandbox;",
    "contentDispositionType": "attachment"
  },
  overrides: {
    "404.html": {
      "path": "404",
      "contentType": "text/html; charset=utf-8"
    },
    "500.html": {
      "path": "500",
      "contentType": "text/html; charset=utf-8"
    },
    "404.rsc.json": {
      "path": "404.rsc",
      "contentType": "application/json"
    },
    "404.segments/_tree.segment.rsc.json": {
      "path": "404.segments/_tree.segment.rsc",
      "contentType": "application/json"
    },
    "500.rsc.json": {
      "path": "500.rsc",
      "contentType": "application/json"
    },
    "500.segments/_tree.segment.rsc.json": {
      "path": "500.segments/_tree.segment.rsc",
      "contentType": "application/json"
    },
    "_next/static/not-found.txt": {
      "contentType": "text/plain"
    }
  },
  routes: routeFixture,
};

export function previewConfigFixture(expectedSha, publicRoutes) {
  const config = structuredClone(frozenFixture);
  config.routes.splice(3, 2, ...publicRoutes.map((route) => ({
    src: `^${route.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:/)?$`,
    headers: { "Content-Security-Policy": "script-src 'self'" },
    continue: true,
  })));
  const cacheRule = config.routes.find((rule) => rule.headers?.["cache-control"]);
  cacheRule.src = cacheRule.src.replace("a".repeat(40), expectedSha);
  return config;
}
