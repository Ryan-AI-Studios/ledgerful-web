import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { StatusPill } from "@/components/status-pill";
import { ScrollableTable } from "@/components/scrollable-table";
import { githubActionInputs } from "@/lib/content/docs-pages";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";
import { launchTruth } from "@/lib/content/launch-facts";
import { WindowBar } from "@/components/window-bar";

export const metadata: Metadata = {
  title: "GitHub Action setup",
  description: pageDescriptions.docsGithubAction,
  alternates: { canonical: "/docs/github-action" },
  openGraph: { url: "/docs/github-action", images: [homeOgImage] },
  twitter: { images: [homeOgImage.url] },
};

/** Public action pin example: 40-char SHA (no Action GitHub Release tags). */
const ACTION_USES_PIN =
  "Ryan-AI-Studios/ledgerful-action@7f58755c2f71527fd8f53c8af955c0f16d4da3c4";

export default function DocsGithubActionPage() {
  const { release } = launchTruth.facts;

  return (
    <PageShell>
      {/* ── Hero ─────────────────────────────────────────────── */}
      <section className="page-hero compact">
        <Breadcrumbs name="GitHub Action setup" href="/docs/github-action" />
        <h1>Add risk comments to pull requests.</h1>
        <StatusPill maturity="available" deployment="runs-locally" />
        <p>
          The public Action runs the real Ledgerful engine binary in your own
          runner over a PR diff and posts a change-risk summary.
        </p>
      </section>

      {/* ── Section 1: Action vs GitHub App ──────────────────── */}
      <section className="content-band">
        <SectionHeading title="GitHub Action vs GitHub App (planned)">
          The Action is a workflow step you add to your own repository, so you
          control the YAML, the permissions and the token.
        </SectionHeading>
        <div className="disclosure-notice">
          <p>
            <strong>GitHub Action (this page):</strong> Install it from the
            public repository{" "}
            <a
              href="https://github.com/Ryan-AI-Studios/ledgerful-action"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-link"
            >
              Ryan-AI-Studios/ledgerful-action
              <span className="sr-only"> (opens in new tab)</span>
            </a>{" "}
            with a pinned ref. It is not listed on the GitHub Marketplace.
          </p>
          <p className="u-space-top-12">
            <strong>Hosted GitHub App:</strong>{" "}
            <StatusPill maturity="planned" deployment="hosted" /> Planned: an
            app you could install without managing workflow YAML. It does not
            exist yet.
          </p>
        </div>
      </section>

      {/* ── Section 2: Pin both versions ───────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Pin both versions">
          Pin both the Action ref and the engine binary version you trust.
        </SectionHeading>
        <div className="disclosure-notice">
          <p>
            <strong>Action package:</strong> Use{" "}
            <code>uses: {ACTION_USES_PIN}</code>. Review the commit before you
            pin it, and do not use a floating <code>@latest</code>.
          </p>
          <p className="u-space-top-12">
            <strong>Engine binary:</strong> Set{" "}
            <code>ledgerful-version</code> to a published engine tag (current
            Latest is {release.tag}). The pinned Action commit defaults to{" "}
            <code>{githubActionInputs[0].defaultValue}</code>. The example sets
            the engine tag explicitly. Workflow A requires{" "}
            <code>ledgerful-checksum</code> for the matching platform archive.
            Workflow B uses the scan report and has no archive to download.
          </p>
        </div>
      </section>

      {/* ── Section 3: Workflow YAML ──────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Workflow YAML">
          Workflow A runs the scan on <code>pull_request</code> with{" "}
          <code>contents: read</code>. In the separate{" "}
          <code>workflow_run</code> workflow, Workflow B downloads the scan
          report with <code>actions: read</code> and posts the result with{" "}
          <code>pull-requests: write</code> and <code>checks: write</code>.
        </SectionHeading>
        <div
          className="web-code-frame"
          role="region"
          aria-label="GitHub Action workflow YAML"
          tabIndex={0}
        >
          <WindowBar />
          <pre className="web-code-surface">
            <code>
              {`name: Ledgerful PR Scan

on:
  pull_request:
    branches: [main]

permissions:
  contents: read

jobs:
  risk-scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@9c091bb21b7c1c1d1991bb908d89e4e9dddfe3e0 # v7.0.0
        with:
          fetch-depth: 0

      - uses: ${ACTION_USES_PIN}
        # note: pin Action ref (40-char SHA) + ledgerful-version; not Marketplace
        with:
          github-token: `}
              {"${{ secrets.GITHUB_TOKEN }}"}
              {`
          ledgerful-version: ${release.tag}
          ledgerful-checksum: ${release.linuxX64Sha256}
          report-path: ledgerful-pr-report.json

      - uses: actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a # v7.0.1
        with:
          name: ledgerful-pr-report
          path: ledgerful-pr-report.json`}
            </code>
          </pre>
        </div>
        <div className="disclosure-notice">
          <strong>Token value:</strong> Always use{" "}
          <code>{"${{ secrets.GITHUB_TOKEN }}"}</code>, the token GitHub
          Actions provides. Do not create a personal
          access token for this. Follow the{" "}
          <a
            href="https://github.com/Ryan-AI-Studios/ledgerful-action/tree/7f58755c2f71527fd8f53c8af955c0f16d4da3c4#usage--workflow-b-downloads-the-artifact-posts-the-commentcheck-run"
            className="inline-link"
          >
            pinned Action guide
          </a>{" "}
          to add the posting workflow.
        </div>
      </section>

      {/* ── Section 4: Inputs reference ──────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Inputs reference">
          These come from the Action&apos;s <code>action.yml</code>. Defaults are
          shown where it declares them.
        </SectionHeading>
        <ScrollableTable
          label="GitHub Action inputs, horizontally scrollable"
          variant="wrapper"
        >
          <table className="trust-table" aria-label="GitHub Action inputs">
            <thead>
              <tr>
                <th scope="col">Input</th>
                <th scope="col">Required</th>
                <th scope="col">Default</th>
                <th scope="col">Description</th>
              </tr>
            </thead>
            <tbody>
              {githubActionInputs.map((input) => (
                <tr key={input.name}>
                  <th scope="row">
                    <code>{input.name}</code>
                  </th>
                  <td>{input.required ? "Yes" : "No"}</td>
                  <td>
                    {input.defaultValue ? (
                      <code>{input.defaultValue}</code>
                    ) : (
                      <span className="web-text-muted">none</span>
                    )}
                  </td>
                  <td>{input.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollableTable>
      </section>

      {/* ── Doc nav ───────────────────────────────────────────── */}
      <section className="content-band">
        <div className="doc-nav">
          <Link href="/docs/mcp">← MCP setup</Link>
          <Link href="/docs/compliance">Compliance export →</Link>
        </div>
      </section>
    </PageShell>
  );
}
