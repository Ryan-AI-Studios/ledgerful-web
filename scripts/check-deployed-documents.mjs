import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { inspectDocument, packageStyleMode, sha256, verifyDocumentCsp } from "./lib/deployment-document.mjs";
import { anonymousDeploymentUrl, deploymentFetch } from "./lib/deployment-requests.mjs";
import { expectedIndexing, robotsHeaderBlocks, robotsMetaMatches, robotsTxtMatches } from "./lib/deployment-robots.mjs";
import { immutableOrigin, publicOrigin } from "./lib/deployment-target.mjs";

const { PLAYWRIGHT_BASE_URL, EXPECT_INDEXING, DEPLOYMENT_SHA, DEPLOYMENT_PACKAGE_DIR } = process.env;
if (!PLAYWRIGHT_BASE_URL || !/^[0-9a-f]{40}$/.test(DEPLOYMENT_SHA ?? "")) {
  throw new Error("Deployed document checks require the resolved URL and full deployment SHA");
}
anonymousDeploymentUrl(PLAYWRIGHT_BASE_URL);
const baseUrl = [publicOrigin, `${publicOrigin}/`].includes(PLAYWRIGHT_BASE_URL)
  ? publicOrigin
  : immutableOrigin(PLAYWRIGHT_BASE_URL);
const indexing = expectedIndexing(baseUrl, EXPECT_INDEXING);
const get = deploymentFetch();

const artifacts = DEPLOYMENT_PACKAGE_DIR
  ? path.join(DEPLOYMENT_PACKAGE_DIR, "functions")
  : path.join(".next", "server", "app");
const styleMode = DEPLOYMENT_PACKAGE_DIR
  ? packageStyleMode(JSON.parse(await readFile(path.join(DEPLOYMENT_PACKAGE_DIR, "config.json"), "utf8")))
  : "legacy";
const htmlSuffix = DEPLOYMENT_PACKAGE_DIR ? ".prerender-fallback.html" : ".html";
const draftRoute = "/docs/soc2-mapping";
// Package mode is authoritative: the routes come from the deployed package and
// no local rebuild exists to compare against.
const prerendered = DEPLOYMENT_PACKAGE_DIR
  ? undefined
  : JSON.parse(await readFile(".next/prerender-manifest.json", "utf8")).routes;
if (!DEPLOYMENT_PACKAGE_DIR) {
  const buildId = (await readFile(".next/BUILD_ID", "utf8")).trim();
  if (buildId !== DEPLOYMENT_SHA) throw new Error("Route inventory was built from a different SHA");
}

const routes = new Map();
for (const entry of await readdir(artifacts, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith(htmlSuffix)) continue;
  const file = path.join(entry.parentPath, entry.name);
  const relative = path.relative(artifacts, file).split(path.sep).join("/");
  const key = `/${relative.slice(0, -htmlSuffix.length)}`;
  const route = key === "/index" ? "/" : key;
  if (routes.has(route) || /[\[\]?#%]/.test(route) || new URL(route, baseUrl).pathname !== route) {
    throw new Error(`Invalid or duplicate HTML artifact path: ${route}`);
  }
  routes.set(route, file);
}

if (DEPLOYMENT_PACKAGE_DIR) {
  routes.set("/_not-found", path.join(DEPLOYMENT_PACKAGE_DIR, "static", "404.html"));
}
if (!DEPLOYMENT_PACKAGE_DIR) {
  const prerenderedHtml = Object.keys(prerendered).filter((route) => prerendered[route].dataRoute?.endsWith(".rsc"));
  if (routes.size !== prerenderedHtml.length || prerenderedHtml.some((route) => !routes.has(route))) {
    throw new Error("Prerender manifest and emitted HTML route inventory differ");
  }
}
for (const required of ["/", "/architecture", "/ledger", draftRoute, "/_not-found", "/_global-error"]) {
  if (!routes.has(required)) throw new Error(`Prerender inventory is missing ${required}`);
}
if (![...routes.keys()].some((route) => route.startsWith("/ledger/"))) {
  throw new Error("Prerender inventory contains no concrete ledger entries");
}

const draft = inspectDocument(await readFile(routes.get(draftRoute), "utf8"));
const draftEnabled = !robotsMetaMatches(draft.robots, 404, false);
if (draftEnabled !== (process.env.ENABLE_SOC2_MAPPING === "true")) {
  throw new Error("Draft feature flag and emitted HTML do not agree");
}
// A local rebuild can identify routes and the draft setting, but a matching
// Git SHA does not establish the generated fallback bytes of a deployment.
const packageFallback = DEPLOYMENT_PACKAGE_DIR ? {
  globalError: inspectDocument(await readFile(routes.get("/_global-error"), "utf8")).inlineHashes,
  notFound: inspectDocument(await readFile(routes.get("/_not-found"), "utf8")).inlineHashes,
} : undefined;
const missingPackageEvidence = "Deployment package evidence is unavailable. Set DEPLOYMENT_PACKAGE_DIR to the package from the same deployment.";
const verifierPath = DEPLOYMENT_PACKAGE_DIR
  ? path.join(DEPLOYMENT_PACKAGE_DIR, "static", "ledger", "verifier.html")
  : "public/ledger/verifier.html";
const verifierAssets = styleMode === "strict" ? [
  { route: "/ledger/verifier.css", kind: "verifier-asset", status: 200, types: ["text/css"] },
  { route: "/ledger/verifier.js", kind: "verifier-asset", status: 200, types: ["text/javascript", "application/javascript"] },
] : [];

async function probe(route) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await get(new URL(route, baseUrl));
      if (![429, 502, 503, 504].includes(response.status) || attempt === 2) {
        return { response, bytes: Buffer.from(await response.arrayBuffer()) };
      }
      await response.body?.cancel();
    } catch (error) {
      if (attempt === 2) throw error;
    }
    await delay(500 * (attempt + 1));
  }
}

function enforceStatus(response, status, type) {
  if (response.status !== status) throw new Error(`Expected HTTP ${status}, got ${response.status}`);
  if (type && response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== type) {
    throw new Error(`Expected ${type} response`);
  }
}

async function observe({ route, kind, status, destination, types }) {
  const url = new URL(route, baseUrl).href;
  const result = { route, kind, url, utc: new Date().toISOString() };
  try {
    const { response, bytes } = await probe(route);
    const csp = response.headers.get("content-security-policy");
    const reportOnly = response.headers.get("content-security-policy-report-only");
    const xRobotsTag = response.headers.get("x-robots-tag");
    Object.assign(result, {
      finalUrl: response.url,
      status: response.status,
      contentType: response.headers.get("content-type"),
      csp,
      reportOnly,
      xRobotsTag,
      bodySha256: sha256(bytes, "hex"),
    });
    if (response.url !== url) throw new Error("Deployment response was unexpectedly redirected");
    if (kind === "redirect") {
      enforceStatus(response, status);
      // Resolve only for comparison. The HTTP client never follows the returned location.
      if (new URL(response.headers.get("location") ?? "", baseUrl).href !== new URL(destination, baseUrl).href) {
        throw new Error("Redirect destination differs from the expected same-origin path");
      }
      return result;
    }
    if (kind === "verifier-asset") {
      enforceStatus(response, status);
      const responseType = result.contentType?.split(";")[0].trim().toLowerCase();
      if (!types.includes(responseType)) throw new Error("Verifier asset has an unexpected content type");
      const expectedBytes = await readFile(path.join(DEPLOYMENT_PACKAGE_DIR, "static", "ledger", path.posix.basename(route)));
      if (result.bodySha256 !== sha256(expectedBytes, "hex")) {
        throw new Error("Deployed verifier asset bytes differ from the retained package");
      }
      return result;
    }
    const body = new TextDecoder().decode(bytes);
    if (kind === "robots") {
      enforceStatus(response, 200, "text/plain");
      if (!robotsTxtMatches(body, indexing)) throw new Error("robots.txt does not match the deployment environment");
      return result;
    }

    enforceStatus(response, status, "text/html");
    const document = inspectDocument(body);
    Object.assign(result, { inlineHashes: document.inlineHashes, buildId: document.buildId, robots: document.robots });
    const policies = csp === null ? [] : [csp];
    const reportOnlyPolicies = reportOnly === null ? [] : [reportOnly];
    if (kind === "verifier") {
      const verifierBytes = await readFile(verifierPath);
      if (result.bodySha256 !== sha256(verifierBytes, "hex") ||
          document.inlineHashes.length !== 0 ||
          document.externalScripts.length !== 1 ||
          new URL(document.externalScripts[0], url).href !== new URL("/ledger/verifier.js", baseUrl).href) {
        throw new Error("Static ledger verifier does not match its external-script-only artifact");
      }
      if (styleMode === "strict" &&
          (document.stylesheets.length !== 1 || document.stylesheets[0] !== "verifier.css")) {
        throw new Error("Static ledger verifier must use its sibling stylesheet");
      }
    } else {
      if (document.applicationName !== "Ledgerful" || document.buildId !== DEPLOYMENT_SHA ||
          !document.externalScripts.length || !document.inlineHashes.length ||
          (status === 200 && document.headingCount !== 1)) {
        throw new Error("Response lacks the expected Ledgerful App Router build identity");
      }
      const appIndexing = kind === "page" && indexing;
      if (!robotsMetaMatches(document.robots, status, appIndexing)) {
        throw new Error("Robots metadata differs from the route's status or environment expectation");
      }
      if (baseUrl === publicOrigin && appIndexing && robotsHeaderBlocks(xRobotsTag)) {
        throw new Error("X-Robots-Tag blocks indexing on an ordinary Production page");
      }
    }
    let additionalHashes;
    if (packageFallback) {
      additionalHashes = kind === "not-found" || kind === "verifier"
        ? [...packageFallback.notFound, ...packageFallback.globalError]
        : packageFallback.globalError;
    }
    verifyDocumentCsp({ policies, reportOnly: reportOnlyPolicies, document, additionalHashes, styleMode });
  } catch (error) {
    result.failure = error instanceof Error ? error.message : String(error);
  }
  return result;
}

const pageControls = [...routes.keys()].sort().filter((route) => !route.startsWith("/_"))
  .map((route) => {
    if (route === draftRoute) return { route, kind: "draft", status: draftEnabled ? 200 : 404 };
    return { route, kind: "page", status: 200 };
  });
const targets = [
  ...pageControls,
  { route: "/0609-csp-parity-missing", kind: "not-found", status: 404 },
  { route: "/ledger/00000000-0000-0000-0000-000000000000", kind: "not-found", status: 404 },
  { route: "/ledger/verifier.html", kind: "verifier", status: 200 },
  ...verifierAssets,
  { route: "/robots.txt", kind: "robots" },
  { route: "/pricing", kind: "redirect", status: 301, destination: "/editions" },
  { route: "/architecture/", kind: "redirect", status: 308, destination: "/architecture" },
];

const before = await observe(pageControls[0]);
const results = [];
for (let i = 0; i < targets.length; i += 8) {
  results.push(...await Promise.all(targets.slice(i, i + 8).map(observe)));
}
const after = await observe(pageControls[0]);
const failures = [before, ...results, after].filter((result) => result.failure);
const receipt = {
  sha: DEPLOYMENT_SHA,
  environment: indexing ? "Production" : "Preview",
  baseUrl,
  deploymentId: process.env.DEPLOYMENT_ID,
  deploymentStatusId: process.env.DEPLOYMENT_STATUS_ID,
  workflowRunId: process.env.GITHUB_RUN_ID,
  styleMode,
  aliasAssignment: baseUrl === publicOrigin ? "Requires the accompanying deployment-smoke.json" : undefined,
  inventory: {
    source: packageFallback ? "supplied-package" : "local-rebuild",
    path: artifacts, count: routes.size, draftEnabled,
  },
  fallbackEvidence: packageFallback
    ? { source: "supplied-package", deploymentBinding: "requires-independent-verification" }
    : { source: "unavailable", reason: missingPackageEvidence },
  outcome: failures.length ? "observation-failed"
    : packageFallback ? "supplied-package-check-passed" : "package-evidence-unavailable",
  before,
  results,
  after,
};
const receiptPath = process.env.DEPLOYMENT_RECEIPT ?? "test-results/deployed-documents.json";
await mkdir(path.dirname(receiptPath), { recursive: true });
await writeFile(receiptPath, JSON.stringify(receipt, null, 2) + "\n");
if (failures.length) {
  for (const failed of failures.slice(0, 12)) console.error(`${failed.route}: ${failed.failure}`);
  throw new Error(`Deployed document check failed ${failures.length}/${results.length + 2} observations; see ${receiptPath}`);
}
if (!packageFallback) {
  throw new Error(`${missingPackageEvidence} See ${receiptPath} for response observations.`);
}
console.log(`Deployed document check passed for ${results.length} routes and before/after build identity probes against the supplied package.`);
console.log("Deployment binding requires independent verification.");
if (baseUrl === publicOrigin) {
  console.log("The public alias still requires the accompanying authenticated deployment-smoke receipt.");
}
