import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { StatusPill } from "@/components/status-pill";
import {
  getPublicLedgerVersionCounts,
  publicLedgerAllowlist,
} from "@/lib/content/public-ledger";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";
import { WindowBar } from "@/components/window-bar";

export const metadata: Metadata = {
  title: "Checking the public ledger",
  description: pageDescriptions.docsPublicLedger,
  alternates: {
    canonical: "/docs/public-ledger",
  },
  openGraph: {
    url: "/docs/public-ledger",
    images: [homeOgImage],
  },
  twitter: {
    images: [homeOgImage.url],
  },
};

export default function DocsPublicLedgerPage() {
  const counts = getPublicLedgerVersionCounts();
  return (
    <PageShell>
      {/* ── Hero ─────────────────────────────────────────────── */}
      <section className="page-hero compact">
        <Breadcrumbs name="Checking the public ledger" href="/docs/public-ledger" />
        <h1>Public ledger.</h1>
        <StatusPill maturity="available" deployment="runs-locally" />
        <p>
          Ledgerful publishes an editorial snapshot of its own development
          change ledger at{" "}
          <Link href="/ledger" className="inline-link">
            /ledger
          </Link>
          . Entries are signed with Ed25519 by default. If signing fails and
          signing is not required, the entry is recorded without a signature.
          The public copy has {counts.total} entries: {counts.version1} version
          1 entries and {counts.version2} version 2 entries. The browser can
          fully check signed version 1 entries over the published five fields. The {counts.version2} version 2
          entries cannot be fully checked from the public copy because some
          signed fields are removed.
        </p>
      </section>

      {/* ── What it is ───────────────────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="What it is">
          A redacted static bundle, exported locally. It is refreshed by export,
          not streamed live.
        </SectionHeading>
      </section>

      {/* ── What it proves ─────────────────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="What it proves">
          For signed version 1 entries (or signed rows without{" "}
          <code>sig_version</code>), the browser recomputes Ed25519 over the
          published five fields with WebCrypto and makes no backend call. An
          entry without a signature is not verified. For version 2 entries, the
          browser can confirm only that a signature is present.
        </SectionHeading>
      </section>

      {/* ── What this does not show ────────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="What this does not show" />
        <div className="disclosure-notice">
          <p>
            A passing check does not show that no entry is missing, the order of
            entries (chain continuity), signer identity unless you compare the
            key through another channel, or the removed version 2 signed fields.
            Only someone with the original ledger can fully check version 2
            entries.
          </p>
        </div>
      </section>

      {/* ── Allowlist ────────────────────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="The allowlist">
          Only these fields are published:
        </SectionHeading>
        <ul className="doc-allowlist">
          {publicLedgerAllowlist.map((field) => (
            <li key={field}>
              <code>{field}</code>
            </li>
          ))}
        </ul>
        <div className="disclosure-notice u-space-top-24">
          <p>
            <strong>Author identity is a pseudonym.</strong> The{" "}
            <code>author_pseudonym</code> field is computed as HMAC-SHA256 over
            the author identity using a local secret key. The same author always
            produces the same pseudonym, so attribution patterns are
            correlatable, but the real identity is not recoverable from the
            bundle.
          </p>
          <p className="u-space-top-12">
            <strong>Redactions:</strong> file paths, entity names, author email,
            author name, commit messages beyond the published summary and
            reason, argv, environment variables, hostnames, machine
            identifiers, and the ticket field are removed. The published summary
            and reason can still mention files, tracks and pull requests. Email
            addresses and sign-off lines inside <code>summary</code> or{" "}
            <code>reason</code> are kept byte-exact in the bundle (editing them
            would break Ed25519 signatures) and masked at display time in the
            web UI. An entry whose signed text should not be public is left out
            of the bundle entirely, and the README says how many were left out.
            Not every entry has a page of its own here. The download has them
            all.
          </p>
        </div>
      </section>

      {/* ── How to verify ────────────────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="How to verify">
          Use the offline verifier to check signatures in the public bundle.
        </SectionHeading>
        <ol className="doc-step-list">
          <li>
            Open the offline verifier at{" "}
            <a
              href="/ledger/verifier.html"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-link"
            >
              /ledger/verifier.html
              <span className="sr-only"> (opens in new tab)</span>
            </a>
            , which is also linked from the{" "}
            <Link href="/ledger" className="inline-link">
              /ledger
            </Link>{" "}
            page. It works from <code>file://</code> with no network.
          </li>
          <li>
            To check your own repository&apos;s ledger, run{" "}
            <code>ledgerful verify --signatures</code> in that repository. That
            command checks the ledger of the repository you run it in. It does
            not check the downloaded bundle.
          </li>
        </ol>
      </section>

      {/* ── Thin chain head ──────────────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Thin signed chain head">
          A stable thin head artifact is published alongside the full bundle.
        </SectionHeading>
        <div className="disclosure-notice">
          <p>
            <strong>URL:</strong>{" "}
            <a href="/ledger/chain_head.json" className="inline-link">
              /ledger/chain_head.json
            </a>{" "}
            (canonical production:{" "}
            <code>https://www.ledgerful.dev/ledger/chain_head.json</code>
            ; same shape as the output of <code>ledgerful export head</code>{" "}
            and the <code>manifest.chainHead</code> field:{" "}
            <code>latest_entry_hash</code>, <code>genesis</code>,{" "}
            <code>length</code>, signature fields when signed).
          </p>
          <p className="u-space-top-12">
            <strong>Checkpoint semantics:</strong> download the public head,
            then compare your <em>local</em> workspace ledger against it. The
            local chain must <strong>extend or equal</strong> the published
            checkpoint (same genesis; hash at public <code>length</code>{" "}
            matches). That detects local rollback/rewrite relative to the
            published head. It is not “the public site proves your private product
            history.” Customer repos still need their own off-machine retention
            (operator path: <code>export head</code> + retain +{" "}
            <code className="web-nowrap">verify --against-export</code>).
          </p>
          <p className="u-space-top-16">Bash:</p>
          <div
            className="terminal-window u-space-top-12"
            role="region"
            aria-label="Bash commands to check a local ledger against the public head"
          >
            <WindowBar />
            <pre>
              <code>
                {`curl -fsSL -o head.json https://www.ledgerful.dev/ledger/chain_head.json
ledgerful verify --signatures `}
                <span className="web-nowrap">--against-export</span>
                {` ./head.json`}
              </code>
            </pre>
          </div>
          <p className="u-space-top-16">Windows PowerShell:</p>
          <div
            className="terminal-window u-space-top-12"
            role="region"
            aria-label="PowerShell commands to check a local ledger against the public head"
          >
            <WindowBar />
            <pre>
              <code>
                {`curl.exe -fsSL -o head.json https://www.ledgerful.dev/ledger/chain_head.json
ledgerful verify --signatures `}
                <span className="web-nowrap">--against-export</span>
                {` .\\head.json`}
              </code>
            </pre>
          </div>
          <p className="u-space-top-12">
            There is no <code>verify --against-url</code> (path-only by design).
            Compose <code>curl</code> + <code className="web-nowrap">--against-export</code> as above.
            No Rekor / multi-party transparency log is claimed.
          </p>
        </div>
      </section>

      {/* ── No network, local generation ───────────────────── */}
      <section className="content-band">
        <SectionHeading title="How the bundle is published">
          The public ledger is generated locally with{" "}
          <code>ledgerful ledger export-public</code>, then committed into this
          web repository. No data is sent to a Ledgerful server. CI on GitHub
          only checks the committed files.
        </SectionHeading>
        <div className="disclosure-notice">
          <p>
            <strong>Publish path:</strong> on a machine that holds the engine{" "}
            <code>.ledgerful</code> state (and bot key for{" "}
            <code className="web-nowrap">--sign</code>), run{" "}
            <code>ledgerful ledger export-public --output &lt;dir&gt; --sign</code>.
            Copy the files into{" "}
            <code>public/ledger/</code> (entries, manifest, README,{" "}
            <code>manifest.sig</code>/<code>manifest.pub</code>,{" "}
            <code>chain_head.json</code>) and open a PR. There is no engine{" "}
            <code>publish-public</code> command.
          </p>
          <p className="u-space-top-12">
            The helper <code>scripts/publish-public-ledger.mjs</code> does the
            same and is off unless{" "}
            <code>LEDGERFUL_PUBLISH_LEDGER_ENABLED=1</code>. It reads the engine
            from <code>LEDGERFUL_ENGINE_REPO</code> (default{" "}
            <code>../ledgerful</code>), prefers <code className="web-nowrap">--sign</code>, writes{" "}
            <code>chain_head.json</code> and only copies files unless{" "}
            <code>LEDGERFUL_PUBLISH_LEDGER_COMMIT=1</code>. Manifest and
            chain-head signatures are real when the bot key is available.
          </p>
          <p className="u-space-top-12">
            <strong>CSP dual-file verifier:</strong> production{" "}
            <code>verifier.html</code> + <code>verifier.js</code> are never
            overwritten by the publish helper.
          </p>
        </div>
      </section>

      {/* ── Trust model warning ──────────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Trust model warning">
          Treat the public ledger as an editorial snapshot, not a trust anchor.
        </SectionHeading>
        <div className="disclosure-notice">
          <p>
            <strong>manifest.pub originated from the same machine.</strong> The
            verifying key in this bundle came from the same environment that
            generated the ledger. A compromised machine could replace both the
            ledger data and the signing key, producing a convincing but
            fraudulent bundle.
          </p>
          <p className="u-space-top-12">
            <strong>Out-of-band verification required:</strong> to close that gap,
            the receiver must verify the public key against a trusted
            out-of-band copy of the Ed25519 fingerprint, for example a key
            fingerprint shared over a separate secure channel, or a copy stored
            in a location independent of the machine that generated the bundle.
            Without this step, the signature proves internal consistency but not
            the authenticity of the signing key itself.
          </p>
        </div>
      </section>
    </PageShell>
  );
}
