import type { Metadata } from "next";
import Link from "next/link";
import { Download, ShieldCheck, ArrowRight } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { ScrollableTable } from "@/components/scrollable-table";
import {
  getNewestPublicLedgerEntries,
  getPublicLedgerEntries,
  getPublicLedgerManifest,
  getPublicLedgerChainHead,
  getPublicLedgerVersionCounts,
} from "@/lib/content/public-ledger";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";

export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "Public ledger",
  description: pageDescriptions.ledger,
  alternates: {
    canonical: "/ledger",
  },
  openGraph: {
    url: "/ledger",
    images: [homeOgImage],
  },
  twitter: {
    images: [homeOgImage.url],
  },
};

function formatDate(iso: string | null): string {
  if (!iso) return "none";
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function truncateHex(hex: string | null, n = 8): string {
  if (!hex) return "none";
  if (hex.length <= n + 5) return hex;
  return `${hex.slice(0, n)}…${hex.slice(-4)}`;
}

function displayMask(text: string | null): string {
  if (!text) return "none";
  return text
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[REDACTED_EMAIL]")
    .replace(/((?:Signed-off-by|Co-Authored-by):\s*)([^\u003c\n\r]+)/gi, "$1[REDACTED_NAME]");
}

export default function LedgerPage() {
  const allEntries = getPublicLedgerEntries();
  const manifest = getPublicLedgerManifest();
  const chainHead = getPublicLedgerChainHead();
  const counts = getPublicLedgerVersionCounts(allEntries);

  // Bundle is chronological (oldest → newest). Surface the newest rows first.
  const entries = getNewestPublicLedgerEntries();
  const remainingCount = allEntries.length - entries.length;

  return (
    <PageShell>
      <div className="ledger-page">
      <section className="ledger-hero page-hero compact">
        <h1>Ledgerful&apos;s development ledger, an editorial snapshot.</h1>
        <p>
          An editorial snapshot of the Ledgerful engine&apos;s own change
          ledger, redacted and published as static files. It has{" "}
          {counts.total} entries: {counts.version1} version 1 entries and{" "}
          {counts.version2} version 2 entries. Entries are signed with Ed25519
          by default. If signing fails and signing is not required, the entry is
          recorded without a signature. The browser can fully check signed
          version 1 entries over the published five fields. The {counts.version2}{" "}
          version 2 entries cannot be fully checked from the public copy because
          some signed fields are removed. An entry without a signature is not
          verified.
        </p>
      </section>

      <section className="content-band">
        <div className="ledger-honest-ceiling disclosure-notice">
          <p>
            <strong>What this proves:</strong> for each signed version 1 entry,
            the Ed25519 signature over the published five fields, checked in
            your browser with no backend call. For version 2 entries, only that
            a signature is present.
          </p>
          <p className="u-space-top-12">
            <strong>What this does not show:</strong> that no entry is missing,
            the order or set of entries (chain continuity), signer identity
            unless you compare the key through another channel, or the removed
            version 2 signed fields. Only someone with the original ledger can
            fully check version 2 entries.
          </p>
          <p className="u-space-top-12">
            <strong>CLI check:</strong> <code>ledgerful verify --signatures</code>{" "}
            checks the ledger of the repository you run it in. It does not check
            the downloaded bundle.
          </p>
          <p className="u-space-top-12">
            The bundle is refreshed by export, not live-streamed. The signed
            chain head is included in the manifest when present; per-entry
            identity still requires out-of-band fingerprint comparison.
          </p>
          <p className="u-space-top-12">
            <strong>Redaction note:</strong> published signed fields are
            byte-exact so verification stays valid. Author identity is replaced
            by an HMAC pseudonym. Seven of the project&apos;s own entries, all
            internal work notes, are left out rather than altered. Entries copied
            from linked projects are never included.
          </p>
        </div>
      </section>

      <section className="content-band">
        <div className="ledger-stats">
          <div className="ledger-stat">
            <span className="ledger-stat-value">{manifest.entryCount}</span>
            <span className="ledger-stat-label">Entries</span>
          </div>
          <div className="ledger-stat">
            <span className="ledger-stat-value">
              {formatDate(manifest.timeRange.first)}
            </span>
            <span className="ledger-stat-label">First entry</span>
          </div>
          <div className="ledger-stat">
            <span className="ledger-stat-value">
              {formatDate(manifest.timeRange.last)}
            </span>
            <span className="ledger-stat-label">Last entry</span>
          </div>
          <div className="ledger-stat">
            <span className="ledger-stat-value">
              {formatDate(manifest.generatedAt)}
            </span>
            <span className="ledger-stat-label">Generated</span>
          </div>
          {chainHead && (
            <div className="ledger-stat">
              <span className="ledger-stat-value">{chainHead.length}</span>
              <span className="ledger-stat-label">
                Chain head length{" "}
                <a
                  href="/ledger/chain_head.json"
                  className="inline-link web-text-regular"
                >
                  (JSON)
                </a>
              </span>
            </div>
          )}
        </div>
        {chainHead && (
          <p className="doc-caption">
            The signed chain starts on {formatDate(chainHead.genesis)}. Older
            entries are signed but not part of it. Its length also counts the
            entries that were left out of this copy.
          </p>
        )}
      </section>

      <section className="content-band">
        <SectionHeading title="Ledger entries">
          Each row links to its entry detail page where the signature
          verification controls are shown. You can download the entries and
          the other published files below.
        </SectionHeading>

        <ScrollableTable
          label="Ledger entries, horizontally scrollable"
          variant="scroll"
        >
          <table className="ledger-table">
            <thead>
              <tr>
                <th scope="col">tx_id</th>
                <th scope="col">Category</th>
                <th scope="col">Summary</th>
                <th scope="col">Committed</th>
                <th scope="col">Risk</th>
                <th scope="col">Author</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => {
                const signed = Boolean(entry.signature && entry.public_key);
                return (
                  <tr key={entry.tx_id} data-ledger-row>
                    <td className="mono">
                      <a
                        href={`/ledger/${entry.tx_id}`}
                        className="inline-link"
                        title={entry.tx_id}
                      >
                        {truncateHex(entry.tx_id, 12)}
                      </a>
                    </td>
                    <td>{entry.category ?? "none"}</td>
                    <td className="ledger-summary-cell">
                      {displayMask(entry.summary)}
                    </td>
                    <td>{formatDate(entry.committed_at)}</td>
                    <td>{entry.risk_level ?? "none"}</td>
                    <td className="mono" title={entry.author_pseudonym ?? ""}>
                      {truncateHex(entry.author_pseudonym, 10)}
                    </td>
                    <td>{signed ? "signed" : "unsigned"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </ScrollableTable>
          {remainingCount > 0 && (
            <p className="ledger-remaining-note web-ledger-note">
              Showing the {entries.length} most recent entries. {remainingCount} earlier
              entries are in the{" "}
              <a href="/ledger/entries.ndjson" download className="inline-link">
                full download
              </a>
              .
            </p>
          )}
      </section>

      <section className="content-band">
        <SectionHeading title="Verify and download">
          Open the offline verifier to check version 1 signatures in your
          browser, or download the published files.
        </SectionHeading>
        <div className="ledger-actions">
          <a
            href="/ledger/verifier.html"
            target="_blank"
            rel="noopener noreferrer"
            className="button-primary"
          >
            <ShieldCheck size={18} aria-hidden="true" />
            Verify entries (offline verifier)
          </a>
          <a
            href="/ledger/entries.ndjson"
            download
            className="button-secondary"
          >
            <Download size={18} aria-hidden="true" />
            Download entries.ndjson
          </a>
          <Link href="/docs/public-ledger" className="button-secondary">
            Read the docs
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </div>
        <p className="doc-caption">
          Other published files:{" "}
          <a href="/ledger/manifest.json" className="inline-link">manifest.json</a>,{" "}
          <a href="/ledger/manifest.sig" className="inline-link">manifest.sig</a>,{" "}
          <a href="/ledger/manifest.pub" className="inline-link">manifest.pub</a>,{" "}
          <a href="/ledger/chain_head.json" className="inline-link">chain_head.json</a>{" "}
          and{" "}
          <a href="/ledger/README.md" className="inline-link">README.md</a>.
        </p>
      </section>
      </div>
    </PageShell>
  );
}
