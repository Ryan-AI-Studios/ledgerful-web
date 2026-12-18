import type { Metadata } from "next";
import type { SoftwareApplication, WithContext } from "schema-dts";
import Link from "next/link";
import { ArtifactPreview } from "@/components/artifact-preview";
import { AudienceRoutes } from "@/components/audience-routes";
import { ConceptIllustration } from "@/components/concept-illustration";
import { EvidencePanel } from "@/components/evidence-panel";
import { HeroProof } from "@/components/hero-proof";
import { LegendHashRedirect } from "@/components/legend-hash-redirect";
import { PageShell } from "@/components/page-shell";
import { ProofStrip } from "@/components/proof-strip";
import { SectionHeading } from "@/components/section-heading";
import { WaitlistForm } from "@/components/waitlist-form";
import { captureDashboardUrl, captureDate, captureReceiptUrl, captureRunUrl, captureTag, invoiceChange } from "@/components/captured-evidence";
import { launchTruth } from "@/lib/content/launch-facts";
import { pageDescriptions, siteUrl } from "@/lib/content/navigation";
import { pillars, askCaveat } from "@/lib/content/pillars";

export const metadata: Metadata = {
  description: pageDescriptions.home,
  alternates: { canonical: "/" },
};

const softwareApplicationJsonLd: WithContext<SoftwareApplication> = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Ledgerful",
  applicationCategory: "DeveloperApplication",
  operatingSystem: "Linux, macOS, Windows",
  url: siteUrl,
  description:
    "Local-first change intelligence and signed provenance for repo risk and verification evidence.",
  featureList: pillars.map((p) => p.label),
};

function ChangeEvidencePreview() {
  return (
    <figure className="evidence-frame">
      <picture>
        <source srcSet="/product/dashboard-change-evidence.avif" type="image/avif" />
        <source srcSet="/product/dashboard-change-evidence.webp" type="image/webp" />
        <img
          loading="lazy"
          decoding="async"
          className="evidence-frame-media"
          src="/product/dashboard-change-evidence.webp"
          alt="Ledgerful Change Evidence showing the selected revision and first-parent baseline for the sample invoice-service repo"
          width={2880}
          height={1800}
        />
      </picture>
      <figcaption className="evidence-frame-meta">
        <span className="evidence-frame-caption">
          Local dashboard · sample invoice-service repo · {captureDate}
        </span>
        <span className="evidence-frame-url">{captureDashboardUrl}</span>
        <a href="/evidence/dashboard-changes.png" className="inline-link">View raw screenshot</a>
      </figcaption>
    </figure>
  );
}

function DependencyChangesPreview() {
  return (
    <figure className="evidence-frame">
      <picture>
        <source srcSet="/product/dashboard-dependency-changes.avif" type="image/avif" />
        <source srcSet="/product/dashboard-dependency-changes.webp" type="image/webp" />
        <img
          loading="lazy"
          decoding="async"
          className="evidence-frame-media"
          src="/product/dashboard-dependency-changes.webp"
          alt="Ledgerful Change Evidence dependency changes showing the added call from src/invoice.ts to src/discount.ts for the sample invoice-service repo"
          width={1880}
          height={814}
        />
      </picture>
      <figcaption className="evidence-frame-meta">
        <span className="evidence-frame-caption">
          Dependency changes — added call from src/invoice.ts to src/discount.ts · sample invoice-service repo · {captureDate}
        </span>
        <a href="/evidence/dashboard-dependency.png" className="inline-link">View raw screenshot</a>
      </figcaption>
    </figure>
  );
}

export default function Home() {
  const { release, repository } = launchTruth.facts;

  return (
    <PageShell>
      {/* Hero — headline, CTAs, and release line */}
      <div className="hero-section hero-section--stacked">
        <section className="hero-copy" id="hero">
          <h1>
            Understand code change risk before it ships. Runs locally.
          </h1>
          <p className="hero-subhead">
            Ledgerful analyzes Git repositories locally and produces risk,
            provenance, verification, and SOC 2-style evidence without
            uploading source code by default.
          </p>
          <div className="hero-actions hero-actions--primary hero-actions--with-release">
            <Link className="button-primary" href="/install">Install Ledgerful</Link>
            <Link className="button-secondary" href="/architecture">
              See how it works
            </Link>
            <div className="hero-launch-line">
              <span className="hero-launch-line-dot" aria-hidden="true" />
              <span>
                <strong>{release.value}.</strong> {repository.value} — see{" "}
                <Link href="/docs/releases">release notes</Link>.
              </span>
            </div>
          </div>
        </section>
        <section aria-label="Change impact scan and local dashboard">
          <HeroProof />
        </section>
      </div>

      {/* What Ledgerful does — above the sample receipt */}
      <section className="content-band" id="pillars">
        <SectionHeading title="What Ledgerful does">
          Core analysis and evidence run on your machine. Model-assisted
          features use the endpoints you configure. The{" "}
          <Link href="/docs/search" className="inline-link">code search guide</Link>{" "}
          shows how to find a definition, its uses, or a recorded decision.
        </SectionHeading>
        <div className="pillar-grid">
          {pillars.map((pillar) => (
            <div className="pillar-card" key={pillar.id}>
              <h3>{pillar.label}</h3>
              <p>{pillar.description}</p>
              <ul className="pillar-capabilities">
                {pillar.capabilities.map((cap) => (
                  <li key={cap}>{cap}</li>
                ))}
              </ul>
              {pillar.id === "ask" && (
                <p className="pillar-caveat">{askCaveat}</p>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="content-band" id="sample-receipt" aria-label="Sample signed provenance receipt">
        <p className="hero-visual-label">Signed sample receipt · July 2026</p>
        <ArtifactPreview id="provenanceRecord" className="hero-visual-frame" />
      </section>

      {/* Four-item proof strip */}
      <section className="content-band content-band--strip" id="proof-points">
        <h2 className="visually-hidden">Proof points, linked to evidence</h2>
        <ProofStrip />
      </section>

      {/* Problem and stakes */}
      <section className="split-band" id="problem">
        <SectionHeading title="The volume of change has outpaced the evidence for it.">
          More commits, more repositories, more evidence rebuilt after the fact.
        </SectionHeading>
        <div className="problem-grid">
          <article>
            <h3>More change, reviewed the same way</h3>
            <p>
              AI-assisted commits keep raising the volume of change a team
              produces, while most of it still gets the same diff-sized
              review it always did.
            </p>
          </article>
          <article>
            <h3>Risk spreads across repositories</h3>
            <p>
              Once work spans more than one repository, risk collects across
              all of them at once — and no single diff view shows that
              picture.
            </p>
          </article>
          <article>
            <h3>Evidence gets reconstructed after the fact</h3>
            <p>
              When an audit or incident review happens, evidence is usually
              rebuilt afterward from commit messages and memory, instead of
              captured at the time of the change.
            </p>
          </article>
        </div>
        <ConceptIllustration />
      </section>

      {/* What Ledgerful produces */}
      <section className="content-band" id="produces">
        <SectionHeading title="From change risk to evidence">
          Scan reports risk. Verification plans suggested steps or records
          executed commands. The commit flow records signed provenance, and
          an export packages evidence for offline review.
        </SectionHeading>
        <div className="produces-grid">
          <article className="produces-wide">
            <h3>Change Evidence</h3>
            <ChangeEvidencePreview />
          </article>
          <article className="produces-wide">
            <h3>Dependency changes</h3>
            <DependencyChangesPreview />
          </article>
          <article>
            <h3>Verification and test results</h3>
            <ArtifactPreview id="verificationPlan" />
          </article>
          <article>
            <h3>Evidence export · July 2026 sample</h3>
            <ArtifactPreview id="evidenceExport" />
          </article>
        </div>
        <p className="doc-caption">
          In the {captureTag} hosted capture of the sample invoice-service
          repo, the change modified <code>{invoiceChange.changedFiles.join(", ")}</code>.
          Change Evidence recorded one added resolved call from{" "}
          <code>{invoiceChange.addedEdge?.from ?? invoiceChange.callerPath}</code> to{" "}
          <code>{invoiceChange.addedEdge?.to ?? invoiceChange.calleePath}</code> and{" "}
          {invoiceChange.unchangedRelationships} unchanged resolved relationships.
          The capture also planned and ran four verification commands; the{" "}
          <a href={captureReceiptUrl} className="inline-link">capture receipt</a> and the{" "}
          <a href={captureRunUrl} className="inline-link">hosted capture run</a> record the
          same revision. The signed provenance record and export manifest shown above are
          from the July 2026 sample-soc2 export, not this capture. Follow the{" "}
          <Link href="/docs/dashboard#change-evidence" className="inline-link">
            Change Evidence walkthrough
          </Link>. For one complete walkthrough from edit to signed record, read the{" "}
          <Link href="/docs/change-review" className="inline-link">
            change review worked example
          </Link>.
        </p>
      </section>

      {/* Available today vs. planned */}
      <section className="split-band" id="capabilities">
        <SectionHeading title="What's available today">
          Local CLI, dashboard, signed provenance, and SOC 2-style evidence
          export are implemented now. Team sync is beta. Hosted and enterprise
          features are planned — see the full breakdown on{" "}
          <Link href="/editions" className="inline-link">
            the editions page
          </Link>
          .
        </SectionHeading>
      </section>

      {/* 9. How it stays local */}
      <section className="content-band" id="stays-local">
        <SectionHeading title="Local by default">
          The engine, ledger, and dashboard run on your machine. Hosted sync is{" "}
          <em className="web-emphasis-primary">
            planned
          </em>
          , not live — see{" "}
          <Link href="/architecture" className="inline-link">
            the architecture page
          </Link>{" "}
          and{" "}
          <Link href="/trust" className="inline-link">
            the trust page
          </Link>
          .
        </SectionHeading>
        <EvidencePanel />
      </section>

      {/* Public ledger proof link */}
      <section className="content-band" id="public-ledger-proof">
        <SectionHeading title="See the public ledger">
          Ledgerful&apos;s own development change ledger is published at{" "}
          <Link href="/ledger" className="inline-link">
            /ledger
          </Link>{" "}
          — signed for provenance; v1 sample rows verify offline in the browser,
          with a v2 honesty fence when redacted fields block full re-verify.
        </SectionHeading>
      </section>

      {/* 10. Audience routing */}
      <section className="split-band" id="audience">
        <SectionHeading title="Start where you sit">
          Pick the entry point that matches your role.
        </SectionHeading>
        <AudienceRoutes />
      </section>

      {/* 11. Waitlist / launch updates */}
      <section className="content-band" id="waitlist">
        <SectionHeading title="Get launch updates">
          Ledgerful {release.tag} is installed today. If you want launch announcements
          and changelog updates, leave your email.{" "}
          <Link href="/waitlist" className="inline-link">
            Open the full form
          </Link>
          .
        </SectionHeading>
        <WaitlistForm />
      </section>

      {/* 12. Final CTA */}
      <section className="content-band" id="install-cta">
        <SectionHeading title="Install now, or read the docs first">
          The full install guide has platform-specific binaries and
          verification steps.
        </SectionHeading>
        <div className="hero-actions">
          <Link href="/install" className="button-primary">
            Open the install guide
          </Link>
          <Link href="/docs" className="button-secondary">
            Docs
          </Link>
        </div>
      </section>

      {/* JSON-LD as a non-executable script type — valid in RSC; no runtime. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(softwareApplicationJsonLd),
        }}
      />
      {/* Old #legend → /editions#legend (client effect, not an inline script tag). */}
      <LegendHashRedirect />
    </PageShell>
  );
}
