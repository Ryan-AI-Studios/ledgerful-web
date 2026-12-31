import type { Metadata } from "next";
import type { SoftwareApplication, WithContext } from "schema-dts";
import Link from "next/link";
import { ArtifactPreview } from "@/components/artifact-preview";
import { AudienceRoutes } from "@/components/audience-routes";
import { ChangeExampleSummary } from "@/components/change-example";
import { ChangeReach } from "@/components/change-reach";
import { InstallCommand } from "@/components/install-command";
import { LegendHashRedirect } from "@/components/legend-hash-redirect";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { WaitlistForm } from "@/components/waitlist-form";
import {
  captureDashboardUrl,
  captureDate,
  captureReceiptUrl,
  captureRunUrl,
  captureTag,
  invoiceChange,
} from "@/components/captured-evidence";
import { buildChangeExample } from "@/lib/change-example";
import { readVerifyExecutedSha256 } from "@/lib/change-example-file";
import { codingAgentsCheck, codingAgentsRule } from "@/lib/content/coding-agents";
import { launchTruth, wingetCatalogNote } from "@/lib/content/launch-facts";
import { getPublicLedgerVersionCounts } from "@/lib/content/public-ledger";
import { pageDescriptions, siteUrl } from "@/lib/content/navigation";
import { pillars } from "@/lib/content/pillars";
import invoiceCapture from "../../public/evidence/invoice-capture.json";
import verifyExecuted from "../../public/evidence/verify-executed.json";
import { WindowBar } from "@/components/window-bar";

const changeExample = buildChangeExample(
  invoiceCapture,
  verifyExecuted,
  readVerifyExecutedSha256(),
);

export const metadata: Metadata = {
  description: pageDescriptions.home,
  alternates: { canonical: "/" },
};

const softwareFeatures = [
  "Local CLI and engine",
  "Change impact analysis",
  "Dependency comparison",
  "Verification planning and recorded command results",
  "Signed ledger provenance",
  "Offline evidence verification",
  "SOC 2-style evidence export",
  "Local code search",
  "MCP server for coding agents",
  "GitHub Action for pull request risk comments",
  "Local team sync (Beta)",
];

const softwareApplicationJsonLd: WithContext<SoftwareApplication> = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Ledgerful",
  applicationCategory: "DeveloperApplication",
  operatingSystem: "Linux, macOS, Windows",
  url: siteUrl,
  description:
    "Command-line tool for reviewing Git changes on your machine, with a local impact report, recorded check results and signed records.",
  featureList: softwareFeatures,
};

function ChangeEvidencePreview() {
  return (
    <figure className="evidence-frame">
      <WindowBar />
      <picture>
        <source srcSet="/product/dashboard-change-evidence.avif" type="image/avif" />
        <source srcSet="/product/dashboard-change-evidence.webp" type="image/webp" />
        <img
          loading="lazy"
          decoding="async"
          className="evidence-frame-media"
          src="/product/dashboard-change-evidence.webp"
          alt="Ledgerful Change Evidence showing the selected revision, first-parent baseline and changed files for the sample invoice-service repo"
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
    <figure className="evidence-frame evidence-frame--panel">
      <WindowBar />
      <picture>
        <source srcSet="/product/dashboard-dependency-changes.avif" type="image/avif" />
        <source srcSet="/product/dashboard-dependency-changes.webp" type="image/webp" />
        <img
          loading="lazy"
          decoding="async"
          className="evidence-frame-media"
          src="/product/dashboard-dependency-changes.webp"
          alt="Ledgerful Change Evidence dependency changes showing the added call from src/invoice.ts to src/discount.ts and more calls from tests/invoice.test.ts to src/invoice.ts for the sample invoice-service repo"
          width={1880}
          height={1034}
        />
      </picture>
      <figcaption className="evidence-frame-meta">
        <span className="evidence-frame-caption">
          Dependency changes: added call from src/invoice.ts to src/discount.ts, one more call from tests/invoice.test.ts to src/invoice.ts · sample invoice-service repo · {captureDate}
        </span>
        <a href="/evidence/dashboard-dependency.png" className="inline-link">View raw screenshot</a>
      </figcaption>
    </figure>
  );
}

export default function Home() {
  const { release, repository } = launchTruth.facts;
  const passedSteps = codingAgentsCheck.verify.totals.passedSteps;
  const checkExitCode = codingAgentsCheck.check.exitCode;
  const ledgerCounts = getPublicLedgerVersionCounts();

  return (
    <PageShell>
      {/* Hero: headline and actions, example card, install command, release line */}
      <section
        className="hero-section hero-section--review"
        id="hero"
        aria-labelledby="hero-title"
      >
        <div className="hero-copy">
          <h1 id="hero-title">What else could this change affect?</h1>
          <p className="hero-subhead">
            Ledgerful is a command-line tool for reviewing Git changes. It runs on
            your machine, shows which code depends on what you changed, suggests
            checks and records their results. You can keep a signed record of the
            change and why you made it.
          </p>
          <div className="hero-actions hero-actions--primary">
            <Link className="button-primary" href="/docs/change-review">
              See an example change
            </Link>
            <Link className="button-secondary" href="/install">
              Install Ledgerful
            </Link>
          </div>
        </div>
        <div className="hero-example">
          <ChangeExampleSummary
            example={changeExample}
            headingLevel={2}
            heading="Adding an optional invoice discount"
            label="Sample invoice service, recorded run"
            linkHref="/docs/change-review"
            linkLabel="Open the full change review"
            showDiagram
          />
        </div>
        <div className="hero-install">
          <InstallCommand />
        </div>
        <div className="hero-release">
          <div className="hero-launch-line">
            <span className="hero-launch-line-dot" aria-hidden="true" />
            <span>
              <strong>{release.value}.</strong>{" "}
              <a
                href={repository.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                Public source on GitHub
              </a>
              . Read the{" "}
              <Link href="/docs/releases">release notes and verification</Link>.{" "}
              {wingetCatalogNote}
            </span>
          </div>
        </div>
      </section>

      <section className="content-band" id="demo">
        <div className="demo-strip">
          <div className="demo-strip-text">
            <h2>See it without installing</h2>
            <p>
              Follow one change in a small shop project, from setup to signed records. Every command
              shows its real output.
            </p>
          </div>
          <Link href="/demo" className="button-primary">
            Open the demo
          </Link>
        </div>
      </section>

      {/* What Ledgerful does */}
      <section className="content-band" id="pillars">
        <SectionHeading title="What Ledgerful does">
          Four questions to ask about a change. The{" "}
          <Link href="/docs/search" className="inline-link">code search guide</Link>{" "}
          shows how to find a definition, its uses, or a recorded decision.
        </SectionHeading>
        <div className="pillar-grid">
          {pillars.map((pillar) => (
            <div className="pillar-card" key={pillar.id}>
              <h3>{pillar.label}</h3>
              <p>{pillar.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Working with a coding agent */}
      <section className="content-band" id="coding-agents">
        <SectionHeading title="Working with a coding agent">
          Your coding agent can ask Ledgerful whether a proposed edit breaks a
          project rule.
        </SectionHeading>
        <div className="coding-agent-copy">
          <p>
            In the sample project, <code>{codingAgentsRule.from}</code> code cannot
            call <code>{codingAgentsRule.to}</code> code directly. Rule{" "}
            <code>{codingAgentsRule.id}</code> forbids it. Ledgerful flags the
            proposed call.
          </p>
          <p>
            After the edit, {passedSteps} commands passed, but the boundary check
            exited with code {checkExitCode}.
          </p>
          <p>
            <Link href="/docs/coding-agents" className="inline-link">
              See the coding agent example
            </Link>
          </p>
        </div>
      </section>

      {/* What Ledgerful produces */}
      <section className="content-band" id="produces">
        <div id="proof-points">
          <SectionHeading title="From change risk to evidence">
            The screenshots and check results come from one commit in a small
            sample invoice service.
          </SectionHeading>
        </div>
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
        <p className="doc-caption" id="sample-receipt">
          In the {captureTag} hosted capture of the sample invoice-service repo,
          the change modified <code>{invoiceChange.changedFiles.join(", ")}</code>.
          Change Evidence recorded one added resolved call from{" "}
          <code>{invoiceChange.addedEdge?.from ?? invoiceChange.callerPath}</code>{" "}
          to <code>{invoiceChange.addedEdge?.to ?? invoiceChange.calleePath}</code>{" "}
          and {invoiceChange.unchangedRelationships} unchanged resolved
          relationships.{" "}
          {invoiceChange.moreCallsEdge ? (
            <>
              It also recorded more resolved calls from{" "}
              <code>{invoiceChange.moreCallsEdge.from}</code> to{" "}
              <code>{invoiceChange.moreCallsEdge.to}</code>.{" "}
            </>
          ) : null}
          The{" "}
          <a href={captureReceiptUrl} className="inline-link">capture receipt</a>{" "}
          and the{" "}
          <a href={captureRunUrl} className="inline-link">hosted capture run</a>{" "}
          record the same revision. The{" "}
          <a
            href="/evidence/sample-soc2/ledgerful-soc2-evidence-sample.zip"
            className="inline-link"
          >
            July 2026 signed receipt
          </a>{" "}
          and the export manifest are from a separate July 2026 sample-soc2
          export, not this capture. See the{" "}
          <Link href="/docs/dashboard#change-evidence" className="inline-link">
            Change Evidence walkthrough
          </Link>{" "}
          or the{" "}
          <Link href="/docs/change-review" className="inline-link">
            change review worked example
          </Link>
          .
        </p>
      </section>

      {/* How far one line reaches, below the evidence grid */}
      <section className="content-band" id="reach">
        <SectionHeading title="One new line, and what it reaches">
          The effect of an edit seldom stops at the file you changed. Ledgerful follows
          the calls from the edited code to the functions, routes and tests that use it.
        </SectionHeading>
        <ChangeReach />
      </section>

      {/* Local by default */}
      <section className="content-band" id="stays-local">
        <SectionHeading title="Local by default">
          Ledgerful analyzes your repository and stores records on your machine.
          Model features can send relevant context to the endpoint you configure.
          Read{" "}
          <Link href="/architecture" className="inline-link">
            how a diff becomes an impact report
          </Link>{" "}
          and the{" "}
          <Link href="/trust" className="inline-link">
            trust page
          </Link>{" "}
          for details.
        </SectionHeading>
        <p className="home-detail-links">
          Security pages:{" "}
          <Link href="/docs/security#signing" className="inline-link">
            signing and key storage
          </Link>
          ,{" "}
          <Link href="/docs/security#telemetry" className="inline-link">
            telemetry
          </Link>{" "}
          and{" "}
          <Link href="/docs/security#data-flow" className="inline-link">
            outbound data
          </Link>
          . Read about{" "}
          <Link href="/docs/golden-path" className="inline-link">
            offline evidence verification
          </Link>{" "}
          and the{" "}
          <Link href="/docs/compliance" className="inline-link">
            SOC 2-style export
          </Link>
          . The engine is{" "}
          <Link href="/trust#license" className="inline-link">
            source-available
          </Link>{" "}
          on the{" "}
          <a
            href={repository.href}
            className="inline-link"
            target="_blank"
            rel="noopener noreferrer"
          >
            public repository
          </a>
          . See{" "}
          <Link href="/docs/releases" className="inline-link">
            release verification
          </Link>{" "}
          and{" "}
          <Link href="/editions#commercial-license" className="inline-link">
            commercial licensing
          </Link>
          .
        </p>
      </section>

      {/* Audience routing */}
      <section className="split-band" id="audience">
        <SectionHeading title="Where to start" />
        <AudienceRoutes />
      </section>

      {/* Public ledger */}
      <section className="content-band" id="public-ledger-proof">
        <SectionHeading title="See the public ledger">
          Ledgerful publishes its own development change ledger at{" "}
          <Link href="/ledger" className="inline-link">
            /ledger
          </Link>
          . The public copy has {ledgerCounts.total} entries:{" "}
          {ledgerCounts.version1} version 1 entries and {ledgerCounts.version2}{" "}
          version 2 entries. Entries are signed with Ed25519 by default. If
          signing fails and signing is not required, the entry is recorded
          without a signature. The browser can fully check all signed version 1
          entries. The {ledgerCounts.version2} version 2 entries cannot be fully
          checked from the public copy because some signed fields are removed. An
          entry without a signature is not verified.
        </SectionHeading>
      </section>

      {/* Waitlist / product updates */}
      <section className="content-band" id="waitlist">
        <SectionHeading title="Get product updates">
          You don&apos;t need to sign up to use Ledgerful.{" "}
          <Link href="/waitlist" className="inline-link">
            Open the full form
          </Link>
          .
        </SectionHeading>
        <WaitlistForm />
      </section>

      {/* Final install call */}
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
