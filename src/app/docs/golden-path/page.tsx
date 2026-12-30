import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { StatusPill } from "@/components/status-pill";
import { keepFlags } from "@/components/inline-code";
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
} from "@/lib/content/golden-path";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";

export const metadata: Metadata = {
  title: "Run the demo and check the evidence",
  description: pageDescriptions.docsGoldenPath,
  alternates: { canonical: "/docs/golden-path" },
  openGraph: { url: "/docs/golden-path", images: [homeOgImage] },
  twitter: { images: [homeOgImage.url] },
};

export default function DocsGoldenPathPage() {
  return (
    <PageShell>
      <section className="page-hero compact">
        <Breadcrumbs name="Run the demo and check the evidence" href="/docs/golden-path" />
        <h1>{goldenPathPage.title}</h1>
        <StatusPill maturity="available" deployment="runs-locally" />
        <p>{goldenPathPage.lead}</p>
        <p className="hero-subhead">
          {goldenPathPage.successCriterion} The path is{" "}
          <strong>CLI-only</strong>: no dashboard required.
        </p>
      </section>

      {/* ── What this demo is and is not ─────────────────────── */}
      <section className="content-band" id="honesty">
        <SectionHeading title="What this demo is and is not">
          The demo builds its own sample repository and signs records in it.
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

      {/* ── Install link ──────────────────────────────────────── */}
      <section className="content-band" id="install">
        <SectionHeading title="Already installed? Start at the demo.">
          If not, the install guide covers Homebrew, Scoop, winget, cargo
          binstall, the release installer and source builds.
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
        <SectionHeading title="Run the demo">
          <code>ledgerful demo --keep</code> keeps the zip, then restores your HOME and
          working directory, so run the verify commands{" "}
          <strong>inside</strong> the kept directory.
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
            <code>{keepFlags(goldenPathCanonicalSteps.signaturesChain)}</code> → exit 0
            with VALID entries / chain verified.{" "}
            <code>{keepFlags(goldenPathCanonicalSteps.againstExport)}</code> → exit 0 (live
            chain extends or equals retained export). Open{" "}
            <code>{goldenPathCanonicalSteps.keepZip}</code>.
          </p>
        </div>
      </section>

      {/* ── What demo already does ───────────────────────────── */}
      <section className="content-band" id="what-demo-does">
        <SectionHeading title="What the demo does">
          The result that matters is CRYPTO VALID, which checks signatures,
          chain and export binding.
        </SectionHeading>
        <ul className="doc-step-list web-doc-bullet-list">
          {goldenPathDemoDoes.map((step) => (
            <li key={step}>{keepFlags(step)}</li>
          ))}
        </ul>
      </section>

      {/* ── What you should see ──────────────────────────────── */}
      <section className="content-band" id="what-you-should-see">
        <SectionHeading title="What you should see">
          You should see all of the following before calling the path done.
        </SectionHeading>
        <ul className="doc-step-list web-doc-bullet-list">
          {goldenPathSkepticChecklist.map((item) => (
            <li key={item.id} id={`check-${item.id}`}>
              {keepFlags(item.label)}
            </li>
          ))}
        </ul>
      </section>

      {/* ── Real evidence asset (0021) ───────────────────────── */}
      <section className="content-band" id="evidence-preview">
        <SectionHeading title="What the retained evidence looks like">
          This preview shows the real, redacted export-manifest shape from the
          July 2026 sample-soc2 export. Your DEMO zip is generated live by{" "}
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

      {/* ── Post-success: public ledger sidebar ──────────────── */}
      <section className="content-band" id="also-public-ledger">
        <SectionHeading title="Also: check our public ledger">
          After the demo succeeds, you can also check Ledgerful&apos;s
          published development ledger in your browser.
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
        <SectionHeading title="Licensing">
          Noncommercial use is free under the PolyForm Noncommercial License,
          and qualifying small entities are free under the Small-Entity
          Commercial Exception. Broader commercial Internal Business Use needs a
          commercial license.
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
