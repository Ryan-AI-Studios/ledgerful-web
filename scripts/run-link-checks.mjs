/**
 * Runs the internal link audit and a Linkinator crawl against the same
 * already-built loopback candidate server. Both stay on the candidate: other
 * sites may block or fail, so `npm run check:links:external` checks those
 * separately and never gates a merge.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LinkChecker, LinkState } from "linkinator";
import {
  DEFAULT_BASE_URL,
  DEFAULT_REPORT_PATH,
  DEFAULT_ROUTE_ALIASES,
  runRepositoryAudit,
  writeInternalLinksReport,
} from "./check-internal-links.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const baseUrl = DEFAULT_BASE_URL;
const origin = new URL(baseUrl).origin;
const reportPath = path.join(root, DEFAULT_REPORT_PATH);

let internalOk = true;
try {
  const report = await runRepositoryAudit({ root, baseUrl, reportPath });
  internalOk = report.ok;
  if (report.ok) {
    console.log(
      `check-internal-links: passed (${report.summary.pages} pages, ${report.summary.references} references, ${report.summary.requests} requests)`,
    );
  } else {
    console.error(`check-internal-links: failed (${report.failures.length} failures)`);
    for (const failure of report.failures) console.error(`  - ${failure}`);
  }
} catch (error) {
  internalOk = false;
  const message = error instanceof Error ? error.message : String(error);
  console.error(`check-internal-links: ${message}`);
  await writeInternalLinksReport(reportPath, {
    schemaVersion: 1,
    ok: false,
    baseUrl: origin,
    summary: { pages: 0, references: 0, failures: 1, exceptions: 0, requests: 0, redirects: 0 },
    pages: [],
    failures: [message],
    records: [],
  });
}

let linkinatorOk = true;
try {
  const checker = new LinkChecker();
  const result = await checker.check({
    path: `${origin}/`,
    recurse: true,
    // Do not follow redirects off the candidate. The internal audit checks
    // the first response and destination of every approved alias above.
    redirects: "error",
    // Pages are served without a trailing slash. Without this, Linkinator reads
    // a "#section" link on /product as /product/#section, which redirects.
    cleanUrls: true,
    timeout: 15_000,
    concurrency: 8,
    linksToSkip: (url) => {
      try {
        const target = new URL(url);
        return target.origin !== origin ||
          DEFAULT_ROUTE_ALIASES.some(({ from }) => from === target.pathname);
      } catch {
        return false; // Let Linkinator report a link it cannot read.
      }
    },
  });
  const broken = result.links.filter((link) => link.state === LinkState.BROKEN);
  linkinatorOk = result.passed && broken.length === 0;
  if (linkinatorOk) {
    console.log(`linkinator: passed (${result.links.length} candidate links checked)`);
  } else {
    console.error(`linkinator: failed (${broken.length} broken links)`);
    for (const link of broken) {
      console.error(
        `  - ${link.url} (${link.status})${link.parent ? ` from ${link.parent}` : ""}`,
      );
    }
  }
} catch (error) {
  linkinatorOk = false;
  console.error(`linkinator: ${error instanceof Error ? error.message : String(error)}`);
}

process.exitCode = internalOk && linkinatorOk ? 0 : 1;
