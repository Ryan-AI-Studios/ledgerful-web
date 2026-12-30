import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { StatusPill } from "@/components/status-pill";
import { ScrollableTable } from "@/components/scrollable-table";
import {
  codingAgentsAnswers,
  codingAgentsAsk,
  codingAgentsCheck,
  codingAgentsConnect,
  codingAgentsData,
  codingAgentsHero,
  codingAgentsSections,
  codingAgentsWhy,
  type CodingAgentsCapture,
} from "@/lib/content/coding-agents";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";
import { WindowBar } from "@/components/window-bar";

export const metadata: Metadata = {
  title: "Use Ledgerful with coding agents",
  description: pageDescriptions.docsCodingAgents,
  alternates: { canonical: "/docs/coding-agents" },
  openGraph: { url: "/docs/coding-agents", images: [homeOgImage] },
  twitter: { images: [homeOgImage.url] },
};

function Capture({
  capture,
  command,
}: {
  capture: CodingAgentsCapture;
  command?: string;
}) {
  return (
    <>
      {command ? (
        <p className="web-section-heading-compact">
          <code>{command}</code>
        </p>
      ) : null}
      <div className="terminal-window" role="region" aria-label={capture.label} tabIndex={0}>
        <div className="terminal-bar" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <pre>
          <code>{capture.output}</code>
        </pre>
      </div>
      <p className="doc-caption">{capture.caption}</p>
    </>
  );
}

function RequestFrame({ label, request }: { label: string; request: unknown }) {
  return (
    <div className="web-code-frame" role="region" aria-label={label} tabIndex={0}>
      <WindowBar />
      <pre className="web-code-surface">
        <code>{JSON.stringify(request, null, 2)}</code>
      </pre>
    </div>
  );
}

export default function DocsCodingAgentsPage() {
  const connect = codingAgentsConnect;
  const ask = codingAgentsAsk;
  const why = codingAgentsWhy;
  const check = codingAgentsCheck;
  const answers = codingAgentsAnswers;
  const data = codingAgentsData;
  const hero = codingAgentsHero;

  return (
    <PageShell>
      <section className="page-hero compact">
        <Breadcrumbs name="Use Ledgerful with coding agents" href="/docs/coding-agents" />
        <h1>{hero.title}</h1>
        <StatusPill maturity="available" deployment="runs-locally" />
        <p>{hero.summary}</p>
        <div className="disclosure-notice u-space-top-20">
          <p>
            {hero.separateRun.before}
            <Link href={hero.separateRun.href} className="inline-link">
              {hero.separateRun.linkLabel}
            </Link>
            {hero.separateRun.after}
          </p>
        </div>
        <nav className="product-jump-nav" aria-label="Coding agent sections">
          <ul className="product-jump">
            {codingAgentsSections.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`}>{section.label}</a>
              </li>
            ))}
          </ul>
        </nav>
      </section>

      <section className="content-band" id="connect">
        <SectionHeading title={connect.heading}>{connect.intro}</SectionHeading>
        <p>{connect.repoRootNote}</p>
        <h3 className="doc-subhead">{connect.versions.label}</h3>
        <ScrollableTable
          label={`${connect.versions.tableLabel}, horizontally scrollable`}
          variant="wrapper"
        >
          <table className="trust-table" aria-label={connect.versions.tableLabel}>
            <thead>
              <tr>
                {connect.versions.columns.map((column) => (
                  <th key={column} scope="col">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {connect.versions.rows.map((row) => (
                <tr key={row.client}>
                  <th scope="row">{row.client}</th>
                  <td>
                    <code>{row.command}</code>
                  </td>
                  <td>
                    <code>{row.output}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollableTable>
        <h3 className="doc-subhead">{connect.claude.label}</h3>
        <p>{connect.claude.addLead}</p>
        <div
          className="web-code-frame"
          role="region"
          aria-label="Claude Code MCP add command"
          tabIndex={0}
        >
          <WindowBar />
          <pre className="web-code-surface">
            <code>{connect.claude.addCommand}</code>
          </pre>
        </div>
        <Capture capture={connect.claude.listCapture} command={connect.claude.listCapture.command} />
        <h3 className="doc-subhead">{connect.codex.label}</h3>
        <p>{connect.codex.addLead}</p>
        <div
          className="web-code-frame"
          role="region"
          aria-label="Codex MCP add command"
          tabIndex={0}
        >
          <WindowBar />
          <pre className="web-code-surface">
            <code>{connect.codex.addCommand}</code>
          </pre>
        </div>
        <Capture capture={connect.codex.listCapture} command={connect.codex.listCapture.command} />
        <p>
          {connect.mcpLink.before}
          <Link href={connect.mcpLink.href} className="inline-link">
            {connect.mcpLink.label}
          </Link>
          {connect.mcpLink.after}
        </p>
      </section>

      <section className="content-band" id="ask">
        <SectionHeading title={ask.heading}>{ask.intro}</SectionHeading>
        <p>
          <strong>{ask.promptLabel}</strong> {ask.prompt}
        </p>
        <p className="doc-caption">{ask.promptNote}</p>
        <h3 className="doc-subhead">
          <code>{ask.ruleFile}</code>
        </h3>
        <div
          className="web-code-frame"
          role="region"
          aria-label="architecture.toml rule configuration"
          tabIndex={0}
        >
          <WindowBar />
          <pre className="web-code-surface">
            <code>{ask.architectureToml}</code>
          </pre>
        </div>
        <p className="doc-caption">{ask.ruleCapture.caption}</p>
        <p>{ask.ruleNote}</p>
        <h3 className="doc-subhead">{ask.firstCall.label}</h3>
        <p>{ask.firstCall.lead}</p>
        <RequestFrame
          label="First architecture_propose request arguments"
          request={ask.firstCall.request}
        />
        <Capture capture={ask.firstCall.capture} />
        <h3 className="doc-subhead">{ask.secondCall.label}</h3>
        <p>{ask.secondCall.lead}</p>
        <RequestFrame
          label="Second architecture_propose request arguments"
          request={ask.secondCall.request}
        />
        <Capture capture={ask.secondCall.capture} />
        <div className="disclosure-notice u-space-top-24">
          <p>{ask.advice}</p>
        </div>
      </section>

      <section className="content-band" id="why">
        <SectionHeading title={why.heading}>{why.intro}</SectionHeading>
        <h3 className="doc-subhead">
          <code>{why.ledgerSearch.toolName}</code>
        </h3>
        <RequestFrame label="ledger_search request arguments" request={why.ledgerSearch.request} />
        <Capture capture={why.ledgerSearch.capture} />
        <p>{why.decisionNote}</p>
        <h3 className="doc-subhead">
          <code>{why.changeContext.toolName}</code>
        </h3>
        <RequestFrame
          label="change_context request arguments"
          request={why.changeContext.request}
        />
        <Capture capture={why.changeContext.capture} />
        <div className="disclosure-notice u-space-top-24">
          <p>{why.missingNote}</p>
        </div>
      </section>

      <section className="content-band" id="check">
        <SectionHeading title={check.heading}>{check.intro}</SectionHeading>
        <h3 className="doc-subhead">
          <code>{check.edit.file}</code>
        </h3>
        <p className="web-section-heading-compact">
          <code>{check.edit.command}</code>
        </p>
        <div
          className="web-code-frame"
          role="region"
          aria-label="Unified diff of src/report.ts"
          tabIndex={0}
        >
          <WindowBar />
          <pre className="web-code-surface">
            <code>{check.edit.capture.output}</code>
          </pre>
        </div>
        <p className="doc-caption">{check.edit.capture.caption}</p>
        <h3 className="doc-subhead">Commit and re-index</h3>
        <div
          className="web-code-frame"
          role="region"
          aria-label="Commit and re-index commands"
          tabIndex={0}
        >
          <WindowBar />
          <pre className="web-code-surface">
            <code>{`${check.commitCommand}\n${check.reindexCommand}`}</code>
          </pre>
        </div>
        <p className="doc-caption">{check.commitNote}</p>
        <h3 className="doc-subhead">{check.check.label}</h3>
        <Capture capture={check.check.capture} command={check.check.command} />
        <h3 className="doc-subhead">{check.verify.label}</h3>
        <p className="web-section-heading-compact">
          <code>{check.verify.command}</code>
        </p>
        <ScrollableTable
          label="Recorded verification commands, horizontally scrollable"
          variant="wrapper"
        >
          <table className="trust-table" aria-label="Recorded verification commands">
            <thead>
              <tr>
                <th scope="col">Command</th>
                <th scope="col">Exit code</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {check.verify.steps.map((step) => (
                <tr key={step.command}>
                  <td>
                    <code>{step.command}</code>
                  </td>
                  <td>
                    <code>{step.exitCode}</code>
                  </td>
                  <td>{step.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollableTable>
        <p className="doc-caption">{check.verify.caption}</p>
        <p>
          <strong>{check.conclusion}</strong>
        </p>
      </section>

      <section className="content-band" id="answers">
        <SectionHeading title={answers.heading}>{answers.intro}</SectionHeading>
        <ScrollableTable
          label={`${answers.tableLabel}, horizontally scrollable`}
          variant="wrapper"
        >
          <table className="trust-table" aria-label={answers.tableLabel}>
            <thead>
              <tr>
                {answers.columns.map((column) => (
                  <th key={column} scope="col">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {answers.rows.map((row) => (
                <tr key={row.kind}>
                  <th scope="row">{row.kind}</th>
                  <td>
                    <code>{row.source}</code>
                  </td>
                  <td>{row.meaning}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollableTable>
        <h3 className="doc-subhead">{answers.verifyPlanHeading}</h3>
        <Capture capture={answers.verifyPlan.capture} />
        <div className="disclosure-notice u-space-top-24">
          <p>
            <strong>{answers.noTestsLead}</strong> {answers.noTestsNote}
          </p>
        </div>
      </section>

      <section className="content-band" id="data">
        <SectionHeading title={data.heading}>{data.intro}</SectionHeading>
        <p>
          {data.modelNote.before}
          <code>{data.modelNote.allowSetting}</code>
          {data.modelNote.middle}
          <code>{data.modelNote.offSetting}</code>
          {data.modelNote.after}
        </p>
        <div className="disclosure-notice">
          <p>{data.agentNote}</p>
          <p className="u-space-top-12">{data.attributionNote}</p>
        </div>
        <p>
          {data.link.before}
          <Link href={data.link.href} className="inline-link">
            {data.link.label}
          </Link>
          {data.link.after}
        </p>
      </section>

      <section className="content-band">
        <div className="doc-nav">
          <Link href="/docs/mcp">← MCP setup</Link>
          <Link href="/docs/change-review">Change review example →</Link>
        </div>
      </section>
    </PageShell>
  );
}
