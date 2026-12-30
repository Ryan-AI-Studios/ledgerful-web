import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { StatusPill } from "@/components/status-pill";
import { ScrollableTable } from "@/components/scrollable-table";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";
import {
  searchAssistantCopy,
  searchDecisionsCopy,
  searchGuideHero,
  searchHowCopy,
  searchIndexCopy,
  searchLimitsCopy,
  searchPickCopy,
  searchPickRows,
  searchTryItCopy,
  type Copy,
  type SearchGuideCapture,
} from "@/lib/content/search";
import { WindowBar } from "@/components/window-bar";

export const metadata: Metadata = {
  title: "Code search",
  description: pageDescriptions.docsSearch,
  alternates: { canonical: "/docs/search" },
  openGraph: { url: "/docs/search", images: [homeOgImage] },
  twitter: { images: [homeOgImage.url] },
};

function CopyText({ parts }: { parts: Copy }) {
  return (
    <>
      {parts.map((part, index) =>
        typeof part === "string" ? (
          <span key={index}>{part}</span>
        ) : (
          <code key={index}>{part.code}</code>
        ),
      )}
    </>
  );
}

function Capture({ capture }: { capture: SearchGuideCapture }) {
  return (
    <>
      <p className="web-section-heading-compact">
        <code>{capture.command}</code>
      </p>
      <div className="terminal-window">
        <div className="terminal-bar">
          <span />
          <span />
          <span />
        </div>
        <pre className="terminal-output" role="region" aria-label={`Output of ${capture.command}`} tabIndex={0}>
          <code>{capture.output}</code>
        </pre>
      </div>
      <p className="doc-caption">{capture.caption}</p>
    </>
  );
}

export default function DocsSearchPage() {
  return (
    <PageShell>
      <section className="page-hero compact">
        <Breadcrumbs name="Code search" href="/docs/search" />
        <h1>{searchGuideHero.title}</h1>
        <StatusPill maturity="available" deployment="runs-locally" />
        <p>{searchGuideHero.summary}</p>
      </section>

      <section className="content-band" id="pick">
        <SectionHeading title={searchPickCopy.heading}>
          {searchPickCopy.intro}
        </SectionHeading>
        <ScrollableTable
          label="Choosing a Ledgerful search command, horizontally scrollable"
          variant="wrapper"
        >
          <table className="trust-table trust-table--commands" aria-label="Choosing a Ledgerful search command">
            <thead>
              <tr>
                <th scope="col">Task</th>
                <th scope="col">Command</th>
                <th scope="col">What it covers</th>
              </tr>
            </thead>
            <tbody>
              {searchPickRows.map((row) => (
                <tr key={row.task}>
                  <th scope="row">{row.task}</th>
                  <td>
                    <code>{row.command}</code>
                  </td>
                  <td>{row.covers}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollableTable>
        <p className="doc-caption">
          <CopyText parts={searchPickCopy.forms} />
        </p>
      </section>

      <section className="content-band" id="try-it">
        <SectionHeading title={searchTryItCopy.heading}>
          {searchTryItCopy.intro}
        </SectionHeading>
        {searchTryItCopy.files.map((file) => (
          <div key={file.path}>
            <h3 className="doc-subhead">
              <code>{file.path}</code>
            </h3>
            <div
              className="web-code-frame"
              role="region"
              aria-label={`Fixture source ${file.path}`}
              tabIndex={0}
            >
              <WindowBar />
              <pre className="web-code-surface">
                <code>{file.content}</code>
              </pre>
            </div>
          </div>
        ))}
        <p>{searchTryItCopy.commandLead}</p>
        <Capture capture={searchTryItCopy.capture} />
        <p className="doc-caption">{searchTryItCopy.after}</p>
      </section>

      <section className="content-band" id="decisions">
        <SectionHeading title={searchDecisionsCopy.heading}>
          {searchDecisionsCopy.intro}
        </SectionHeading>
        <p>
          {searchDecisionsCopy.ledgerCommandLead}
          <code>{searchDecisionsCopy.ledgerCommand}</code>
          {searchDecisionsCopy.ledgerCommandEnd}
        </p>
        <h3 className="doc-subhead">{searchDecisionsCopy.codeLabel}</h3>
        <Capture capture={searchDecisionsCopy.codeCapture} />
        <h3 className="doc-subhead">{searchDecisionsCopy.ledgerLabel}</h3>
        <Capture capture={searchDecisionsCopy.ledgerCapture} />
      </section>

      <section className="content-band" id="how-results-are-found">
        <SectionHeading title={searchHowCopy.heading}>
          {searchHowCopy.intro}
        </SectionHeading>
        <ul className="web-doc-bullet-list">
          {searchHowCopy.points.map((point, index) => (
            <li key={index}>
              <CopyText parts={point} />
            </li>
          ))}
        </ul>
      </section>

      <section className="content-band" id="keep-index-current">
        <SectionHeading title={searchIndexCopy.heading} />
        {searchIndexCopy.paragraphs.map((paragraph, index) => (
          <p key={index}>
            <CopyText parts={paragraph} />
          </p>
        ))}
        <Capture capture={searchIndexCopy.bootstrapCapture} />
        <h3 className="doc-subhead">{searchIndexCopy.staleLabel}</h3>
        <Capture capture={searchIndexCopy.staleCapture} />
        <h3 className="doc-subhead">{searchIndexCopy.autoLabel}</h3>
        <Capture capture={searchIndexCopy.autoCapture} />
      </section>

      <section className="content-band" id="limits">
        <SectionHeading title={searchLimitsCopy.heading}>
          {searchLimitsCopy.intro}
        </SectionHeading>
        <ul className="web-doc-bullet-list">
          {searchLimitsCopy.items.map((item, index) => (
            <li key={index}>
              <CopyText parts={item} />
            </li>
          ))}
        </ul>
        <p className="u-space-top-20">
          <CopyText parts={searchLimitsCopy.fallback} />
        </p>
      </section>

      <section className="content-band" id="assistant">
        <SectionHeading title={searchAssistantCopy.heading} />
        <p>
          {searchAssistantCopy.beforeSearch}
          <code>{searchAssistantCopy.searchTool}</code>
          {searchAssistantCopy.betweenTools}
          <code>{searchAssistantCopy.ledgerTool}</code>
          {searchAssistantCopy.afterLedger}
          <Link href="/docs/mcp" className="inline-link">
            {searchAssistantCopy.linkLabel}
          </Link>
          {searchAssistantCopy.afterLink}
        </p>
        <div className="doc-nav">
          <Link href="/docs/cli">← CLI guide</Link>
          <Link href="/docs/change-review">Change review example →</Link>
        </div>
      </section>
    </PageShell>
  );
}
