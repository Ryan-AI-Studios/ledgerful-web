import type { NextConfig } from "next";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const routeScriptHashes = (() => {
  try {
    return JSON.parse(
      readFileSync(new URL("./.csp/csp-script-hashes.json", import.meta.url), "utf8"),
    ) as Record<string, string[]>;
  } catch {
    return {};
  }
})();

const cspFor = (hashes: string[]) => {
  const scriptSource = [
    "'self'",
    ...[...new Set(hashes)].map((hash) => `'${hash}'`),
  ].join(" ");
  return `default-src 'self'; script-src ${scriptSource}; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`;
};

const buildId = () =>
  process.env.VERCEL_GIT_COMMIT_SHA ??
  process.env.GITHUB_SHA ??
  "ledgerful-local-build";

const commonHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value:
      "camera=(), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=()",
  },
  { key: "Strict-Transport-Security", value: "max-age=300" },
];

const fallbackHashes = [
  ...(routeScriptHashes["/_not-found"] ?? []),
  ...(routeScriptHashes["/_global-error"] ?? []),
];

const nextConfig: NextConfig = {
  outputFileTracingRoot: process.cwd(),
  // Vercel repeats the traced files of all pages in each of its about 3,100
  // functions, and the reviewed Preview package has a size limit for those lists.
  // These captures are read or bundled while the pages are built, never by a request.
  outputFileTracingExcludes: {
    "*": [
      "public/evidence/demo/**",
      "public/evidence/capture-lines.json",
      "public/evidence/invoice-capture.json",
      "public/evidence/invoice-capture-provenance.json",
      "public/evidence/verify-health.json",
    ],
  },
  generateBuildId: async () => buildId(),
  // The static App Router 500 is a distinct Next built-in from global-error.
  // Replace only that exact module so its HTML honors the strict style policy.
  webpack(config, { webpack }) {
    config.plugins.push(new webpack.NormalModuleReplacementPlugin(
      /^next\/dist\/client\/components\/builtin\/app-error\.js$/,
      fileURLToPath(new URL("./src/app/static-500.tsx", import.meta.url)),
    ));
    return config;
  },
  // Explicitly acknowledge the custom webpack configuration while keeping
  // Next's default Turbopack development server available.
  turbopack: {},
  // Next 16 treats localhost vs 127.0.0.1 as cross-origin for dev assets/HMR.
  // Without this, hydration (theme toggle, etc.) can hang when browsing via 127.0.0.1.
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  // Do not re-enable experimental SRI without a real Vercel deploy proving CDN parity.
  // Vercel can serve transformed chunk bytes that fail browser validation:
  // https://github.com/vercel/next.js/issues/91633
  async redirects() {
    return [
      {
        source: "/pricing",
        destination: "/editions",
        statusCode: 301,
      },
    ];
  },
  async headers() {
    // Production (and `next start`) uses hash-locked CSP from build-with-csp.
    // `next dev` injects changing Turbopack/HMR/React refresh inline scripts that
    // are not in the static hash allowlist. Applying production CSP there blocks
    // hydration — client components (theme toggle, BrandMark) never become live.
    // Keep the other security headers in all environments.
    if (process.env.NODE_ENV === "development") {
      return [
        {
          source: "/(.*)",
          headers: commonHeaders,
        },
      ];
    }

    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: cspFor(fallbackHashes) },
          ...commonHeaders,
        ],
      },
      ...Object.entries(routeScriptHashes)
        .filter(([route]) => !route.startsWith("/_"))
        .map(([route, hashes]) => ({
          source: route,
          headers: [
            {
              key: "Content-Security-Policy",
              value: cspFor([
                ...hashes,
                ...(routeScriptHashes["/_global-error"] ?? []),
              ]),
            },
          ],
        })),
    ];
  },
};

export default nextConfig;
