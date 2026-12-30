import type { Metadata } from "next";
import Link from "next/link";
import {
  ChangeExampleCommands,
  ChangeExamplePaths,
  ChangeExampleSummary,
} from "@/components/change-example";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { StatusPill } from "@/components/status-pill";
import {
  captureDate,
  captureReceiptUrl,
  captureRunUrl,
} from "@/components/captured-evidence";
import {
  changeReviewChecks,
  changeReviewDependencies,
  changeReviewEdit,
  changeReviewHero,
  changeReviewImpact,
  changeReviewRecord,
  changeReviewSections,
  changeReviewTry,
  type ChangeReviewCapture,
} from "@/lib/content/change-review";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";
import { buildChangeExample } from "@/lib/change-example";
import { readVerifyExecutedSha256 } from "@/lib/change-example-file";
import invoiceCapture from "../../../../public/evidence/invoice-capture.json";
import verifyExecuted from "../../../../public/evidence/verify-executed.json";
import { WindowBar } from "@/components/window-bar";
import { withCode } from "@/components/inline-code";

const changeExample = buildChangeExample(
  invoiceCapture,
  verifyExecuted,
  readVerifyExecutedSha256(),
);

export const metadata: Metadata = {
  title: "Change review worked example",
  description: pageDescriptions.docsChangeReview,
  alternates: { canonical: "/docs/change-review" },
  openGraph: { url: "/docs/change-review", images: [homeOgImage] },
  twitter: { images: [homeOgImage.url] },
};

function Capture({ capture, command }: { capture: ChangeReviewCapture; command?: string }) {
  return (
    <>
      {command ? (
        <p className="web-section-heading-compact">
          <code>{command}</code>
        </p>
      ) : null}
      <div className="terminal-window">
        <div className="terminal-bar" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <pre className="terminal-output" role="region" aria-label={capture.label} tabIndex={0}>
          <code>{capture.output}</code>
        </pre>
      </div>
      <p className="doc-caption">{capture.caption}</p>
    </>
  );
}

export default function DocsChangeReviewPage() {
  const dependencies = changeReviewDependencies;
  const checks = changeReviewChecks;
  const unknowns = checks.unknowns;
  const record = changeReviewRecord;
  const tryIt = changeReviewTry;

  return (
    <PageShell>
      <section className="page-hero compact">
        <Breadcrumbs name="Change review worked example" href="/docs/change-review" />
        <h1>{changeReviewHero.title}</h1>
        <StatusPill maturity="available" deployment="runs-locally" />
        <p>{changeReviewHero.summary}</p>
        <nav className="product-jump-nav" aria-label="Change review sections">
          <ul className="product-jump">
            {changeReviewSections.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`}>{section.label}</a>
              </li>
            ))}
          </ul>
        </nav>
      </section>

      <div className="content-band">
        <ChangeExampleSummary
          example={changeExample}
          headingLevel={2}
          linkHref="#impact"
          linkLabel="Inspect each path"
        />
      </div>

      <section className="content-band" id="edit">
        <SectionHeading title={changeReviewEdit.heading}>{changeReviewEdit.intro}</SectionHeading>
        <p>
          Parent commit <code>{changeReviewEdit.parentShort}</code>. Child commit{" "}
          <code>{changeReviewEdit.childShort}</code>.
        </p>
        <h3 className="doc-subhead">
          <code>{changeReviewEdit.file}</code>
        </h3>
        <div
          className="web-code-frame"
          role="region"
          aria-label="Unified diff of src/invoice.ts"
          tabIndex={0}
        >
          <WindowBar />
          <pre className="web-code-surface">
            <code>{changeReviewEdit.diff}</code>
          </pre>
        </div>
        <p className="doc-caption">
          Lines beginning with + were added; lines beginning with - were removed. The commit
          also adds a discount test in <code>tests/invoice.test.ts</code> and removes placeholder
          comment lines from the end of both files. Those parts are not shown here.
        </p>
      </section>

      <section className="content-band" id="impact">
        <SectionHeading title={changeReviewImpact.heading}>{changeReviewImpact.intro}</SectionHeading>
        <ChangeExamplePaths example={changeExample} />
        <p className="web-section-heading-compact">
          <code>{changeReviewImpact.command}</code>
        </p>
        <div
          className="terminal-window annotated"
          role="region"
          aria-label="Impact scan summary and excerpt"
          tabIndex={0}
        >
          <div className="terminal-bar" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <section className="terminal-derived" aria-label={changeReviewImpact.derivedLabel}>
            <p className="terminal-section-label">{changeReviewImpact.derivedLabel}</p>
            <ul className="terminal-derived-list">
              <li>
                <code>{`Overall risk: ${changeReviewImpact.overallRisk}`}</code>
              </li>
            </ul>
          </section>
          <section className="terminal-excerpt" aria-label={changeReviewImpact.excerptLabel}>
            <p className="terminal-section-label">{changeReviewImpact.excerptLabel}</p>
            <pre
              className="terminal-output"
              role="region"
              aria-label="Output of the impact scan"
              tabIndex={0}
            >
              <code>{changeReviewImpact.capture.output}</code>
            </pre>
          </section>
          <div className="terminal-annotation">
            <span className="terminal-caption">{changeReviewImpact.capture.caption}</span>
            <span className="terminal-meta">{changeReviewImpact.capture.file}</span>
          </div>
        </div>
        <div className="disclosure-notice u-space-top-24">
          <p>
            <strong>{changeReviewImpact.reading.label}:</strong>{" "}
            {changeReviewImpact.reading.before}
            <code>{changeReviewImpact.reading.functionName}</code>
            {changeReviewImpact.reading.after}
          </p>
        </div>
        {changeReviewImpact.reading.calls.map((call) => (
          <div key={call.path}>
            <h3 className="doc-subhead">
              <code>{call.path}</code>
            </h3>
            <div
              className="web-code-frame"
              role="region"
              aria-label={`Caller line in ${call.path}`}
              tabIndex={0}
            >
              <WindowBar />
              <pre className="web-code-surface">
                <code>{call.line}</code>
              </pre>
            </div>
          </div>
        ))}
      </section>

      <section className="content-band" id="dependencies">
        <SectionHeading title={dependencies.heading}>{dependencies.intro}</SectionHeading>
        <div className="disclosure-notice">
          <p>{withCode(dependencies.note)}</p>
        </div>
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
              alt={dependencies.imageAlt}
              width={1880}
              height={1034}
            />
          </picture>
          <figcaption className="evidence-frame-meta">
            <span className="evidence-frame-caption">
              Dependency changes: added call from src/invoice.ts to src/discount.ts, and one more call from tests/invoice.test.ts to src/invoice.ts. Sample
              invoice-service repo, {captureDate}
            </span>
            <a href="/evidence/dashboard-dependency.png" className="inline-link">
              View raw screenshot
            </a>
          </figcaption>
        </figure>
      </section>

      <section className="content-band" id="checks">
        <SectionHeading title={checks.heading}>{checks.intro}</SectionHeading>
        <ChangeExampleCommands example={changeExample} />
        <p className="doc-caption">{checks.scope}</p>
        <h3 className="doc-subhead">{unknowns.label}</h3>
        <div className="disclosure-notice">
          <p>
            <strong>The number of test cases that ran is unknown.</strong>{" "}
            <code>verify-executed.json</code> records{" "}
            <code>testCasesRun: {String(unknowns.testCasesRun)}</code> and{" "}
            <code>testCaseCountStatus: &quot;{unknowns.testCaseCountStatus}&quot;</code>.
          </p>
          <p className="u-space-top-12">
            <strong>Whether every affected test was included is unknown.</strong>{" "}
            <code>selectionCompleteness</code> is{" "}
            <code>&quot;{unknowns.selectionCompleteness}&quot;</code> and{" "}
            <code>exclusionsStatus</code> is{" "}
            <code>&quot;{unknowns.exclusionsStatus}&quot;</code>.
          </p>
          <p className="u-space-top-12">
            <code>testCommandEvidence</code> is{" "}
            <code>&quot;{unknowns.testCommandEvidence}&quot;</code>. The capture classifies{" "}
            {unknowns.unknownKindCommands.map((command, index) => (
              <span key={command}>
                {index > 0 ? " and " : null}
                <code>{command}</code>
              </span>
            ))}{" "}
            as <code>kind: &quot;unknown&quot;</code>.
          </p>
        </div>
        <Capture capture={unknowns.capture} />
      </section>

      <section className="content-band" id="record">
        <SectionHeading title={record.heading}>{record.intro}</SectionHeading>
        <Capture capture={record.signaturesCapture} command={record.signaturesCommand} />
        <Capture capture={record.chainCapture} command={record.chainCommand} />
        <div className="disclosure-notice u-space-top-24">
          <p>{record.meaning}</p>
        </div>
        <p>
          <Link href="/docs/golden-path" className="inline-link">
            {record.linkLabel}
          </Link>
          .
        </p>
      </section>

      <section className="content-band" id="try">
        <SectionHeading title={tryIt.heading}>{tryIt.intro}</SectionHeading>
        <ol className="doc-step-list">
          {tryIt.commands.map((entry) => (
            <li key={`${entry.command} ${entry.explanation}`}>
              <code>{entry.command}</code>: {entry.explanation}
            </li>
          ))}
        </ol>
        <h3 className="doc-subhead">Prerequisites and limits</h3>
        <p>
          <Link href="/install" className="inline-link">
            Install Ledgerful
          </Link>{" "}
          for platform packages, prebuilt binaries and verification steps.
        </p>
        <ul className="web-doc-bullet-list">
          {tryIt.limits.map((limit, index) => (
            <li key={index}>{limit}</li>
          ))}
        </ul>
        <p>
          Read the{" "}
          <Link href="/docs/dashboard#change-evidence" className="inline-link">
            Change Evidence walkthrough
          </Link>
          , the{" "}
          <Link href="/docs/dependency-baselines" className="inline-link">
            dependency baseline guide
          </Link>
          , and the{" "}
          <Link href="/docs/search" className="inline-link">
            code search guide
          </Link>
          . The{" "}
          <a href={captureRunUrl} className="inline-link">
            hosted capture run
          </a>{" "}
          and the{" "}
          <a href={captureReceiptUrl} className="inline-link">
            capture receipt
          </a>{" "}
          record the sample run. For how to connect a coding agent to the same sample repository
          and see a separate local run made by a script, read the{" "}
          <Link href="/docs/coding-agents" className="inline-link">
            coding agents guide
          </Link>
          .
        </p>
      </section>

      <section className="content-band">
        <div className="doc-nav">
          <Link href="/docs/dashboard#change-evidence">← Change Evidence walkthrough</Link>
          <Link href="/docs/golden-path">Run the demo and check the evidence →</Link>
        </div>
      </section>
    </PageShell>
  );
}
