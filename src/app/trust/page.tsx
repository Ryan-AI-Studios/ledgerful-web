import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { ScrollableTable } from "@/components/scrollable-table";
import { launchTruth } from "@/lib/content/launch-facts";
import { pageDescriptions } from "@/lib/content/navigation";
import { getPublicLedgerVersionCounts } from "@/lib/content/public-ledger";
import {
  policyCheckBaseBranchConstraint,
  policyCheckHonestLimit,
} from "@/lib/content/policy-check";

export const metadata: Metadata = {
  title: "Trust and security — local-first data flow and SOC 2-style evidence",
  description: pageDescriptions.trust,
  alternates: {
    canonical: "/trust",
  },
  openGraph: {
    url: "/trust",
    images: [
      {
        url: "/og/trust.png",
        width: 1200,
        height: 630,
        alt: "Trust and security — local-first data flow and SOC 2-style evidence, with Ledgerful v0.2.26 Hotspots dashboard risk table for a sample invoice-service repo.",
      },
    ],
  },
  twitter: {
    images: ["/og/trust.png"],
  },
};

export default function TrustPage() {
  const { disclosure, license, repository } = launchTruth.facts;
  const ledgerCounts = getPublicLedgerVersionCounts();

  return (
    <PageShell>
      {/* ── Hero ─────────────────────────────────────────────── */}
      <section className="page-hero compact">
        <p className="hero-kicker">Security posture</p>
        <h1>Security starts at the local-first boundary.</h1>
        <p>
          What Ledgerful reads, writes, and transmits — and what stays on your
          machine.
        </p>
      </section>

      {/* Concise /trust is full-width content only — no section-nav rail.
          Do not wrap in .trust-layout (that grid reserves a left rail column
          for /docs/security; a lone child would sit in a ~260px track). */}

      {/* ── Executive summary (procurement quick view) ──────── */}
      <section className="content-band trust-landing-band" id="exec-summary">
        <SectionHeading title="Executive summary">
          The short version for procurement reviewers.
        </SectionHeading>
        <p className="trust-disclaimer">
          Ledgerful produces technical evidence only; it is not legal advice and
          does not guarantee regulatory compliance.
        </p>
        <ScrollableTable
          label="Executive summary, horizontally scrollable"
          variant="scroll"
        >
          <table className="exec-summary-table">
            <tbody>
              <tr>
                <th scope="row">Is source uploaded by default?</th>
                <td>Core analysis and evidence run locally. Model-assisted features can send inputs to configured origins.</td>
              </tr>
              <tr>
                <th scope="row">Where does analysis run?</th>
                <td>Your machine. The dashboard daemon listens on 127.0.0.1 by default and uses a session bearer token.</td>
              </tr>
              <tr>
                <th scope="row">Where are keys stored?</th>
                <td>Locally. ~/.ledgerful/keys/ (Ed25519).</td>
              </tr>
              <tr>
                <th scope="row">Is evidence signed?</th>
                <td>
                  Entries are signed with Ed25519 by default. If signing fails
                  and signing is not required, the entry is recorded without a
                  signature. <code>ledgerful verify --signatures</code> marks an
                  entry without a signature as <code>UNSIGNED</code>.
                </td>
              </tr>
              <tr>
                <th scope="row">Is telemetry required?</th>
                <td>No. Opt-in only, disabled by default.</td>
              </tr>
              <tr>
                <th scope="row">Is output deterministic?</th>
                <td>Yes. Same repository, same state, same risk score.</td>
              </tr>
              <tr>
                <th scope="row">How are checks handled?</th>
                <td>
                  Ledgerful previews suggested build and test commands or runs
                  them and records their results.
                </td>
              </tr>
              <tr>
                <th scope="row">Hosted control plane?</th>
                <td>Planned. Not built.</td>
              </tr>
            </tbody>
          </table>
        </ScrollableTable>
      </section>

      {/* ── Procurement facts ─────────────────────────────────── */}
      <section className="content-band trust-landing-band" id="procurement">
        <SectionHeading title="Procurement facts">
          What a security reviewer needs to know.
        </SectionHeading>
        <dl className="procurement-facts">
          <dt>Security contact</dt>
          <dd>security@ledgerful.dev (active, monitored)</dd>

          <dt>Disclosure policy</dt>
          <dd>
            Responsible disclosure with safe-harbor. See{" "}
            <Link href="#disclosure">disclosure section</Link>.
          </dd>

          <dt>Release verification</dt>
          <dd>
            SHA-256 checksums, cosign keyless signing, SLSA build provenance. See{" "}
            <Link href="/docs/security#release-verification">
              release verification
            </Link>
            .
          </dd>

          <dt>SBOM availability</dt>
          <dd>CycloneDX SBOM published with every release.</dd>

          <dt>Signing mechanism</dt>
          <dd>Ed25519 for ledger entries; cosign for release artifacts.</dd>

          <dt>Data-handling statement</dt>
          <dd>No source uploads by default. Telemetry is opt-in only.</dd>

          <dt>Last updated</dt>
          <dd>December 25, 2026</dd>

          <dt>Public ledger</dt>
          <dd>
            Change ledger; signed version 1 entries can be verified in the
            browser at{" "}
            <Link href="/ledger" className="inline-link">
              /ledger
            </Link>
            .
          </dd>
        </dl>
      </section>

      {/* ── Public ledger ─────────────────────────────────────── */}
      <section className="content-band trust-landing-band" id="public-ledger">
        <SectionHeading title="Public ledger">
          Ledgerful publishes an editorial snapshot of its own development
          change ledger as a redacted static bundle you can inspect in the
          browser. Entries are signed with Ed25519 by default. If signing fails
          and signing is not required, the entry is recorded without a
          signature. The public copy has {ledgerCounts.total} entries:{" "}
          {ledgerCounts.version1} version 1 entries and {ledgerCounts.version2}{" "}
          version 2 entries. The browser can fully check signed version 1
          entries over the published five fields. The {ledgerCounts.version2}{" "}
          version 2 entries cannot be fully checked from the public copy because
          some signed fields are removed.
        </SectionHeading>
        <p>
          View the ledger at{" "}
          <Link href="/ledger" className="inline-link">
            /ledger
          </Link>
          , or read the docs at{" "}
          <Link href="/docs/public-ledger" className="inline-link">
            /docs/public-ledger
          </Link>
          .
        </p>
        <div className="disclosure-notice disclosure-notice--follow">
          <p>
            <strong>What this proves:</strong> for each signed version 1 entry,
            the Ed25519 signature over the published five fields. An entry
            without a signature is not verified. For version 2 entries, only
            that a signature is present. The browser cannot fully check version 2
            entries from the public copy because some signed fields are removed.
          </p>
          <p className="disclosure-notice-gap">
            <strong>What this does not show:</strong> that no entry is missing,
            the order of entries (chain continuity), signer identity unless you
            compare the key through another channel, or the removed version 2
            signed fields. Only someone with the original ledger can fully check
            version 2 entries.
          </p>
          <p className="disclosure-notice-gap">
            <strong>CLI check:</strong> <code>ledgerful verify --signatures</code>{" "}
            checks the ledger of the repository you run it in. It does not check
            the downloaded bundle.
          </p>
        </div>
      </section>

      {/* ── Policy as code (0049) ─────────────────────────────── */}
      <section className="content-band trust-landing-band" id="policy-as-code">
        <SectionHeading title="Policy as code">
          Gate merges on declared named rules — offline evaluation, not a
          compliance certificate.
        </SectionHeading>
        <p>
          <code>ledgerful policy check</code> evaluates a flat policy (
          <code>.ledgerful/policy.toml</code>) against PR/diff/ledger state and
          exits nonzero on violation. Built-in rules cover signed entries,
          pending transactions, bound verification, high-risk changes without
          ADR coverage, and risk thresholds. There is no expression-language
          DSL.
        </p>
        <div className="disclosure-notice disclosure-notice--follow">
          <p>
            <strong>Honest limit:</strong> {policyCheckHonestLimit}
          </p>
          <p className="disclosure-notice-gap">
            <strong>Base-branch policy:</strong> {policyCheckBaseBranchConstraint}
          </p>
          <p className="disclosure-notice-gap">
            <strong>CI role:</strong> the engine only evaluates and exits.
            Posting PR comments or check-runs is the Action wrapper&apos;s job,
            not the engine. See the{" "}
            <Link href="/docs/policy-check" className="inline-link">
              policy check docs
            </Link>{" "}
            for rules, permissions, and a CI workflow example.
          </p>
        </div>
      </section>

      {/* ── Deep dive CTA ─────────────────────────────────────── */}
      <section
        className="content-band trust-landing-band trust-deep-dive"
        id="full-security-architecture"
      >
        <SectionHeading title="Full security architecture">
          Data flow, token model, signing, release verification, supply chain,
          telemetry, threat model, and subprocessors — the complete technical
          treatment.
        </SectionHeading>
        <div className="hero-actions">
          <Link href="/docs/security" className="button-primary">
            Read the security deep dive
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
          <Link href="/install" className="button-secondary">
            Install locally
          </Link>
        </div>
      </section>

      {/* ── Responsible disclosure ──────────────────────────── */}
      <section id="disclosure" className="content-band trust-landing-band trust-section">
        <SectionHeading title="Responsible disclosure">
          {disclosure.value}. The disclosure channel is verified and active.
        </SectionHeading>
        <div className="disclosure-notice">
          <p>
            <strong>Channel status:</strong> {disclosure.note}
          </p>
          <p className="disclosure-notice-gap">
            <strong>Forward note:</strong> Do not send vulnerability details to a
            public issue. Check this page for the current verified channel
            status.
          </p>
          <p className="disclosure-notice-gap">
            <strong>Source repository:</strong> {repository.note} Canonical URL:{" "}
            {repository.anonymousAccess ? (
              <a
                href={repository.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-link repo-url"
              >
                github.com/Ryan-AI-Studios/Ledgerful
                <span className="sr-only"> (opens in new tab)</span>
              </a>
            ) : (
              <code className="repo-url">github.com/Ryan-AI-Studios/Ledgerful</code>
            )}
            . General (non-security) bugs may be reported via GitHub Issues on
            the public repository.
          </p>
        </div>
      </section>

      {/* ── License ──────────────────────────────────────────── */}
      <section id="license" className="content-band trust-landing-band trust-section">
        <SectionHeading title="License">
          The source terms are {license.base} plus the small-entity exception.
          The license is in force.
        </SectionHeading>
        <div className="disclosure-notice">
          <p>
            The <em>Ledgerful source repository</em> is licensed under{" "}
            <strong>{license.base}</strong> with the{" "}
            <strong>{license.exception}</strong>. The{" "}
            {repository.anonymousAccess ? (
              <a
                href={`${repository.href}/blob/main/LICENSE`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-link"
              >
                source repository LICENSE file
                <span className="sr-only"> (opens in new tab)</span>
              </a>
            ) : (
              "reviewed Ledgerful source repo LICENSE file"
            )}{" "}
            and the{" "}
            <a
              href="/COMMERCIAL-EXCEPTION.md"
              className="inline-link"
              target="_blank"
              rel="noopener noreferrer"
            >
              Small-Entity Commercial Exception
            </a>{" "}
            reflect the in-force terms. Ledgerful, LLC is formed (FL, effective
            2026-07-01); individual→LLC IP assignment is executed; the
            Small-Entity Commercial Exception is counsel-reviewed; FL + USPTO
            trademark searches are clear. Introductory Commercial License
            pricing for broader Internal Business Use is published on{" "}
            <a href="/editions#commercial-license" className="inline-link">
              Editions
            </a>
            ; Hosted and Enterprise remain Pricing not announced. Any later
            change must update the reviewed truth baseline before it reaches
            public copy. (This website&rsquo;s own repository is proprietary and
            separately licensed — all rights reserved, no license granted.)
          </p>
        </div>
      </section>
    </PageShell>
  );
}
