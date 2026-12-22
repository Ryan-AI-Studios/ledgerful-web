import type { Metadata } from "next";
import Link from "next/link";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { StatusPill } from "@/components/status-pill";
import { ScrollableTable } from "@/components/scrollable-table";
import { ArtifactPreview } from "@/components/artifact-preview";
import { captureReceiptUrl, captureRunUrl, captureTag } from "@/components/captured-evidence";
import {
  buildCommercialLicenseMailto,
  commercialPricing,
} from "@/lib/content/commercial-pricing";
import {
  goldenPathBash,
  goldenPathCanonicalSteps,
  goldenPathDemoDoes,
  goldenPathHonesty,
  goldenPathPage,
  goldenPathPowerShell,
  goldenPathSkepticChecklist,
  goldenPathTimings,
} from "@/lib/content/golden-path";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";

export const metadata: Metadata = {
  title: { absolute: "Golden path — prove it yourself — Ledgerful Docs" },
  description: pageDescriptions.docsGoldenPath,
  alternates: { canonical: "/docs/golden-path" },
  openGraph: { url: "/docs/golden-path", images: [homeOgImage] },
  twitter: { images: [homeOgImage.url] },
};

export default function DocsGoldenPathPage() {
  const { tProof, tFirst } = goldenPathTimings;

  return (
    <PageShell>
      <section className="page-hero compact">
        <p className="hero-kicker">{goldenPathPage.kicker}</p>
        <h1>{goldenPathPage.title}</h1>
        <StatusPill maturity="available" deployment="runs-locally" />
        <p>{goldenPathPage.lead}</p>
        <p className="hero-subhead">
          {goldenPathPage.successCriterion} Default path is{" "}
          <strong>CLI-only</strong>: no dashboard required.
        </p>
      </section>

      {/* ── What this demo is and is not ─────────────────────── */}
      <section className="content-band" id="honesty">
        <SectionHeading title="What this demo is and is not">
          The demo uses the same Ed25519 signature and chain mechanics as
          production, with synthetic data, disposable keys, and observe mode. It
          is not a compliance verdict.
        </SectionHeading>
        <div className="disclosure-notice">
          <ul className="doc-step-list web-doc-bullet-list">
            {goldenPathHonesty.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
        <p className="doc-caption">
          For a worked example from edit to signed record on the sample invoice-service
          repository, read{" "}
          <Link href="/docs/change-review" className="inline-link">
            review one change
          </Link>.
        </p>
      </section>

      {/* ── Two clocks ───────────────────────────────────────── */}
      <section className="content-band" id="two-clocks">
        <SectionHeading title="Two clocks (never average)">
          The proof-loop time is reported separately from the cold install time.
          Both timings were measured on {goldenPathTimings.measuredOn} on{" "}
          {goldenPathTimings.environment}. Never average them.
        </SectionHeading>
        <ScrollableTable
          label="Golden path two clocks, horizontally scrollable"
          variant="wrapper"
        >
          <table className="trust-table" aria-label="Golden path two clocks">
            <thead>
              <tr>
                <th scope="col">Clock and what it measures</th>
                <th scope="col">Measured (this host)</th>
                <th scope="col">How we ship it</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">
                  {tProof.meaning} <strong>{tProof.label}</strong>
                </th>
                <td>
                  Release median <strong>{tProof.releaseMedianSeconds}s</strong>{" "}
                  (max {tProof.releaseMaxSeconds}s). Debug median{" "}
                  {tProof.debugMedianSeconds}s.
                </td>
                <td>
                  Main claim: {tProof.shipClaim}. {tProof.note}{" "}
                  {tProof.remeasureNote}
                </td>
              </tr>
              <tr>
                <th scope="row">
                  {tFirst.meaning} <strong>{tFirst.label}</strong>
                </th>
                <td>
                  cargo-binstall + demo ≈{" "}
                  <strong>{tFirst.binstallPlusDemoSeconds}s</strong> on a warm
                  host (install {tFirst.installSeconds}s + demo{" "}
                  {tFirst.demoSeconds}s).
                </td>
                <td>{tFirst.honestDisclosure}</td>
              </tr>
            </tbody>
          </table>
        </ScrollableTable>
      </section>

      {/* ── Install link (T_first / cold start) ───────────────── */}
      <section className="content-band" id="install">
        <SectionHeading title="Already installed? Skip to the proof.">
          Cold start begins on the install guide (Homebrew, Scoop, cargo
          binstall, release installer, or source). After the binary is on{" "}
          <code>PATH</code>, start at the demo step below.
        </SectionHeading>
        <p>
          <Link href="/install" className="button-primary">
            Install Ledgerful
          </Link>{" "}
          <Link href="/docs/cli" className="button-secondary">
            CLI docs
          </Link>
        </p>
      </section>

      {/* ── Canonical path ───────────────────────────────────── */}
      <section className="content-band" id="canonical-path">
        <SectionHeading title="Canonical path (already-installed → VALID)">
          Exact steps mirrored from the engine golden-path narration.{" "}
          <code>demo --keep</code> retains the zip; HOME/CWD are restored after
          demo — follow-up verify must run <strong>inside</strong> the kept dir.
        </SectionHeading>

        <h3 className="doc-subhead">PowerShell</h3>
        <div className="terminal-window" aria-label="Golden path PowerShell commands">
          <div className="terminal-bar" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <pre>
            <code>{goldenPathPowerShell}</code>
          </pre>
        </div>

        <h3 className="doc-subhead">Bash</h3>
        <div className="terminal-window" aria-label="Golden path Bash commands">
          <div className="terminal-bar" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <pre>
            <code>{goldenPathBash}</code>
          </pre>
        </div>

        <div className="disclosure-notice u-space-top-20">
          <p>
            <strong>Expected outcomes:</strong>{" "}
            <code>{goldenPathCanonicalSteps.signaturesChain}</code> → exit 0
            with VALID entries / chain verified.{" "}
            <code>{goldenPathCanonicalSteps.againstExport}</code> → exit 0 (live
            chain extends or equals retained export). Open{" "}
            <code>{goldenPathCanonicalSteps.keepZip}</code>.
          </p>
        </div>
      </section>

      {/* ── What demo already does ───────────────────────────── */}
      <section className="content-band" id="what-demo-does">
        <SectionHeading title="What automated demo already does">
          The result that matters is CRYPTO VALID, which checks signatures,
          chain, and export binding. Optional project checks are secondary.
        </SectionHeading>
        <ol className="doc-step-list">
          {goldenPathDemoDoes.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </section>

      {/* ── What you should see ──────────────────────────────── */}
      <section className="content-band" id="what-you-should-see">
        <SectionHeading title="What you should see">
          You should see all of the following before calling the path done.
        </SectionHeading>
        <ul className="doc-step-list web-doc-bullet-list">
          {goldenPathSkepticChecklist.map((item) => (
            <li key={item.id} id={`check-${item.id}`}>
              {item.label}
            </li>
          ))}
        </ul>
      </section>

      {/* ── Real evidence asset (0021) ───────────────────────── */}
      <section className="content-band" id="evidence-preview">
        <SectionHeading title="What the retained evidence looks like">
          This preview shows the real, redacted export-manifest shape from the
          July 2026 sample-soc2 export. It does not come from the December 2026
          hosted capture. Your DEMO zip is generated live by{" "}
          <code>ledgerful demo --keep</code>.
        </SectionHeading>
        <ArtifactPreview id="evidenceExport" />
        <p className="doc-caption">
          This July 2026 sample-soc2 preview is separate from the {captureTag}{" "}
          hosted capture of the sample invoice-service repo. See the{" "}
          <a href={captureReceiptUrl} className="inline-link">capture receipt</a>{" "}
          and the{" "}
          <a href={captureRunUrl} className="inline-link">hosted capture run</a>.
        </p>
      </section>

      {/* ── Not in this stopwatch ────────────────────────────── */}
      <section className="content-band" id="not-in-stopwatch">
        <SectionHeading title="Not in this stopwatch">
          These are separate from the T_proof clock. Do not fold them into it.
        </SectionHeading>
        <ul className="doc-step-list web-doc-bullet-list">
          <li>
            <strong>Public ledger</strong>: use browser WebCrypto on
            Ledgerful&apos;s published development history at{" "}
            <Link href="/ledger" className="inline-link">
              /ledger
            </Link>
            . This is an optional check after the proof loop succeeds.
          </li>
          <li>
            <strong>Dashboard</strong> (<code>ledgerful web start</code>):
            optional. The default proof path is CLI-only.
          </li>
          <li>
            <strong>Control-mapping and certification claims</strong>: these are
            not on this path. The bundle is signed evidence only. This is not a
            certification and not a compliance verdict.
          </li>
        </ul>
      </section>

      {/* ── Post-success: public ledger sidebar ──────────────── */}
      <section className="content-band" id="also-public-ledger">
        <SectionHeading title="Also: check our public ledger">
          After your local DEMO path succeeds, you can separately check
          Ledgerful&apos;s published development ledger.
        </SectionHeading>
        <p>
          <Link href="/ledger" className="button-secondary">
            Open public ledger
          </Link>{" "}
          <Link href="/docs/public-ledger" className="button-secondary">
            Public ledger docs
          </Link>
        </p>
      </section>

      {/* ── Next step / commercial CTA (0069 shipped) ────────── */}
      <section className="content-band" id="next-step">
        <SectionHeading title="Convinced? Next step">
          Local and noncommercial use stay free under the Exception where you
          qualify. Broader commercial Internal Business Use needs a commercial
          license.
        </SectionHeading>
        <p>
          <a
            href={buildCommercialLicenseMailto()}
            className="button-primary"
          >
            Request commercial license
          </a>{" "}
          <Link href="/editions#commercial-license" className="button-secondary">
            See editions &amp; pricing
          </Link>
        </p>
        <p className="web-note-muted-top-12">
          {commercialPricing.fulfillmentSentence} Full terms:{" "}
          <a
            href={commercialPricing.exceptionHref}
            className="inline-link"
            target="_blank"
            rel="noopener noreferrer"
          >
            Commercial Exception
            <span className="sr-only"> (opens in new tab)</span>
          </a>
          .
        </p>
      </section>
    </PageShell>
  );
}
