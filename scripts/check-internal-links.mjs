/**
 * check-internal-links.mjs
 *
 * Runs a bounded, self-contained internal link audit against a loopback
 * candidate server. It parses actual page links, fragment IDs, local
 * downloads, image sources and social-card paths, follows the ledger detail
 * pages linked from /ledger, checks required local destinations and compares
 * the served sitemap exactly with the route registry.
 *
 * A JSON report is written on success and failure.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "./check-engineering-state.mjs";
import { runInternalLinkAudit } from "./lib/internal-links.mjs";

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const DEFAULT_BASE_URL = "http://127.0.0.1:4180";
export const DEFAULT_REPORT_PATH = "test-results/internal-links-report.json";
export const DEFAULT_ROUTE_ALIASES = Object.freeze([
  {
    from: "/pricing",
    to: "/editions",
    statuses: [301, 308],
    reason: "approved legacy route alias /pricing -> /editions",
  },
  {
    from: "/architecture/",
    to: "/architecture",
    statuses: [308],
    reason: "canonical trailing-slash route alias /architecture/ -> /architecture",
  },
]);
export const DEFAULT_REQUIRED_PATHS = Object.freeze([
  "/ledger/verifier.html",
  "/ledger/verifier.js",
  "/ledger/verifier.css",
  "/ledger/entries.ndjson",
  "/ledger/manifest.json",
  "/ledger/chain_head.json",
  "/ledger/manifest.sig",
  "/ledger/manifest.pub",
  "/ledger/README.md",
  "/evidence/sample-soc2/ledgerful-soc2-evidence-sample.zip",
  "/changelog/feed.xml",
  "/robots.txt",
  "/sitemap.xml",
  "/icon.svg",
  { path: "/apple-icon", kind: "icon" },
]);

export async function writeInternalLinksReport(reportPath, report) {
  const resolved = path.resolve(reportPath);
  await mkdir(path.dirname(resolved), { recursive: true });
  await writeFile(resolved, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  return resolved;
}

export function loadSiteLinkAuditConfig(root = DEFAULT_ROOT, options = {}) {
  const { indexableRoutes, excludedRoutes } = loadTsModule(root, "src/lib/content/routes.ts");
  const { siteUrl } = loadTsModule(root, "src/lib/content/navigation.ts");
  const { engineeringArticles, publishedEngineeringArticles } = loadTsModule(
    root,
    "src/lib/content/engineering.ts",
  );
  const published = publishedEngineeringArticles(engineeringArticles);
  const engineeringRoutes =
    published.length === 0
      ? []
      : ["/engineering", ...published.map((article) => `/engineering/${article.slug}`)];
  const excluded = excludedRoutes.map((entry) => entry.route);
  if (published.length > 0) {
    for (const route of ["/engineering/[slug]", "/engineering/feed.xml"]) {
      if (!excluded.includes(route)) excluded.push(route);
    }
  }
  const firstPartyOrigins = [];
  try {
    const origin = new URL(siteUrl).origin;
    if (origin !== "null") firstPartyOrigins.push(origin);
  } catch {
    // Fall back to the built-in first-party origins.
  }
  const soc2Enabled = options.soc2Enabled ?? false;
  return {
    siteUrl,
    indexableRoutes: [...indexableRoutes, ...engineeringRoutes],
    excludedRoutes: excluded,
    firstPartyOrigins,
    aliases: DEFAULT_ROUTE_ALIASES,
    disabledRoutes: soc2Enabled ? [] : ["/docs/soc2-mapping"],
    requiredPaths: [
      ...DEFAULT_REQUIRED_PATHS,
      ...(published.length > 0 ? ["/engineering/feed.xml"] : []),
    ],
  };
}

export async function runRepositoryAudit({
  root = DEFAULT_ROOT,
  baseUrl = DEFAULT_BASE_URL,
  reportPath,
  soc2Enabled = process.env.ENABLE_SOC2_MAPPING === "true",
  ...overrides
} = {}) {
  const config = loadSiteLinkAuditConfig(root, { soc2Enabled });
  const report = await runInternalLinkAudit({
    baseUrl,
    ...config,
    ...overrides,
  });
  if (reportPath) await writeInternalLinksReport(reportPath, report);
  return report;
}

function parseArgs(argv) {
  const options = {
    root: DEFAULT_ROOT,
    baseUrl: DEFAULT_BASE_URL,
    reportPath: DEFAULT_REPORT_PATH,
    soc2Enabled: process.env.ENABLE_SOC2_MAPPING === "true",
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (["--base-url", "--report", "--root"].includes(arg) && !argv[index + 1]) {
      throw new Error(`${arg} needs a value`);
    }
    if (arg === "--base-url") options.baseUrl = argv[++index];
    else if (arg === "--report") options.reportPath = argv[++index];
    else if (arg === "--root") options.root = path.resolve(argv[++index]);
    else if (arg === "--soc2-enabled") options.soc2Enabled = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node scripts/check-internal-links.mjs [--base-url URL] [--report PATH] [--root DIR] [--soc2-enabled]",
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  let report;
  try {
    report = await runRepositoryAudit(options);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`check-internal-links: ${message}`);
    await writeInternalLinksReport(options.reportPath, {
      schemaVersion: 1,
      ok: false,
      baseUrl: null,
      summary: { pages: 0, references: 0, failures: 1, exceptions: 0, requests: 0, redirects: 0 },
      pages: [],
      failures: [message],
      records: [],
    });
    process.exit(1);
  }
  if (report.ok) {
    console.log(
      `check-internal-links: passed (${report.summary.pages} pages, ${report.summary.references} references, ${report.summary.requests} requests)`,
    );
  } else {
    console.error(`check-internal-links: failed (${report.failures.length} failures)`);
    for (const failure of report.failures) console.error(`  - ${failure}`);
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await main();
}
