import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { mcpTools } from "@/lib/content/docs-pages";
import { StatusPill } from "@/components/status-pill";
import { ScrollableTable } from "@/components/scrollable-table";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";
import { launchTruth } from "@/lib/content/launch-facts";
import { WindowBar } from "@/components/window-bar";

export const metadata: Metadata = {
  title: "MCP setup",
  description: pageDescriptions.docsMcp,
  alternates: { canonical: "/docs/mcp" },
  openGraph: { url: "/docs/mcp", images: [homeOgImage] },
  twitter: { images: [homeOgImage.url] },
};

export default function DocsMcpPage() {
  const { mcpPackage } = launchTruth.facts;
  return (
    <PageShell>
      {/* ── Hero ─────────────────────────────────────────────── */}
      <section className="page-hero compact">
        <Breadcrumbs name="MCP setup" href="/docs/mcp" />
        <h1>MCP server setup.</h1>
        <StatusPill maturity="available" deployment="runs-locally" />
        <p>
          The Ledgerful MCP stdio server exposes {mcpTools.length} tools to AI assistants that
          support the Model Context Protocol.
        </p>
      </section>

      {/* ── Section 1: Package status ─────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Package status">
          The MCP server ships with the Ledgerful CLI. There is also a
          standalone npm package.
        </SectionHeading>
        <div className="disclosure-notice">
          <p>
            {mcpPackage.note}
          </p>
          <p className="u-space-top-12">
            On Windows x64, macOS (Apple Silicon or Intel), and Linux x64, run{" "}
            <code>npx {mcpPackage.name}</code> from the repository root. The
            wrapper installs the pinned Ledgerful CLI automatically.
          </p>
          <p className="u-space-top-12">
            You can also <Link href="/install#one-line-installers">install the CLI</Link> from the
            signed release archive and run <code>ledgerful mcp</code> from the repository root.
            See <Link href="/docs/releases">release verification</Link> for archive checksums and signatures.
          </p>
        </div>
      </section>

      {/* ── Section 2: Start the MCP server ──────────────────── */}
      <section className="content-band">
        <SectionHeading title="Start the MCP server">
          Run <code>ledgerful mcp</code> from inside the repository root you
          want to analyze. The server reads the repository root from the current
          working directory, so your MCP client must launch it there, not from
          your home directory or a parent directory. There is no{" "}
          <code className="web-nowrap">--root</code> flag.
        </SectionHeading>
        <div className="terminal-window">
          <div className="terminal-bar">
            <span />
            <span />
            <span />
          </div>
          <pre>
            <code>{`# From inside your target repository root:
ledgerful mcp`}</code>
          </pre>
        </div>
      </section>

      {/* ── Section 3: Client configuration ──────────────────── */}
      <section className="content-band">
        <SectionHeading title="Client configuration">
          Configure your AI client to start the Ledgerful MCP server as a stdio
          process. The <code>cwd</code> field must point to your repository root.
          The server supports newline-delimited JSON-RPC for clients such as
          Claude Code and Codex, as well as legacy Content-Length framing.
        </SectionHeading>
        <p
          className="doc-caption"
        >
          Example configuration for Claude Desktop or a compatible MCP client:
        </p>
        <div
          className="web-code-frame"
          role="region"
          aria-label="MCP client configuration example"
          tabIndex={0}
        >
          <WindowBar />
          <pre className="web-code-surface">
            <code>
              {`{
  "mcpServers": {
    "ledgerful": {
      "command": "ledgerful",
      "args": ["mcp"],
      "cwd": "/path/to/your/repo"
    }
  }
}`}
            </code>
          </pre>
        </div>
        <p
          className="doc-caption"
        >
          Replace <code>/path/to/your/repo</code> with the absolute path to the
          repository root you want to analyze. On Windows, double each
          backslash in JSON, as in{" "}
          <code>C:\\Users\\you\\projects\\myrepo</code>, or use forward slashes.
        </p>
      </section>

      {/* ── Section 4: MCP tools ─────────────────────────────── */}
      <section className="content-band" id="available-tools">
        <SectionHeading title="Available tools">
          The server operates on local data by default. Model-backed MCP calls
          forbid cloud egress unless the host process opts in with{" "}
          <code>LEDGERFUL_MCP_ALLOW_CLOUD_EGRESS=1</code>. A configured remote
          model can then receive relevant context. A repository cannot clear
          that restriction. Set <code>LEDGERFUL_NO_NETWORK=1</code> to disable
          model traffic, including loopback model requests.
        </SectionHeading>
        <ScrollableTable
          label="Ledgerful MCP tools, horizontally scrollable"
          variant="wrapper"
        >
          <table className="trust-table" aria-label="Ledgerful MCP tools">
            <thead>
              <tr>
                <th scope="col">Tool</th>
                <th scope="col">Description</th>
              </tr>
            </thead>
            <tbody>
              {mcpTools.map((tool) => (
                <tr key={tool.name}>
                  <th scope="row">
                    <code>{tool.name}</code>
                  </th>
                  <td>{tool.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollableTable>
        <p className="u-space-top-20">
          From a terminal, <code>ledgerful ask</code>, <code>ledgerful hotspots</code>{" "}
          and <code>ledgerful change-context</code> cover the same questions, and{" "}
          <code>ledgerful mcp install</code> adds this server to a supported client.
        </p>
        <p className="u-space-top-20">
          The <Link href="/docs/search" className="inline-link">code search guide</Link>{" "}
          explains code search and ledger search with examples. The{" "}
          <Link href="/docs/coding-agents" className="inline-link">coding agents guide</Link>{" "}
          shows how to connect Claude Code or Codex, and shows a recorded local run in which a
          script called the MCP tools directly: check a rule before an edit, then check the
          indexed code after it.
        </p>
      </section>

      {/* ── Doc nav ───────────────────────────────────────────── */}
      <section className="content-band">
        <div className="doc-nav">
          <Link href="/docs/dashboard">← Dashboard</Link>
          <Link href="/docs/github-action">GitHub Action →</Link>
        </div>
      </section>
    </PageShell>
  );
}
