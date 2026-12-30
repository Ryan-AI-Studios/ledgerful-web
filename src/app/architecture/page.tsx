import type { Metadata } from "next";
import Link from "next/link";
import { Cloud, Globe, MonitorSmartphone } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { StatusPill } from "@/components/status-pill";
import { ScrollableTable } from "@/components/scrollable-table";
import { ArchitectureDiagram } from "@/components/architecture-diagram";
import { pageDescriptions } from "@/lib/content/navigation";
import { boundaryNote } from "@/lib/content/trust";

export const metadata: Metadata = {
  title: "How a diff becomes an impact report",
  description: pageDescriptions.architecture,
  alternates: { canonical: "/architecture" },
  openGraph: {
    url: "/architecture",
    images: [
      {
        url: "/og/architecture.png",
        width: 1200,
        height: 630,
        alt: "How Ledgerful turns a diff and a local index into an impact report for the sample invoice-service repo.",
      },
    ],
  },
  twitter: {
    images: ["/og/architecture.png"],
  },
};

type Surface = {
  index: "01" | "02" | "03";
  role: string;
  title: string;
  icon: "monitor" | "globe" | "cloud";
  body: string;
  meta: string;
  maturity?: "available" | "beta" | "planned";
  deployment?: "runs-locally" | "hosted";
};

type StateRow = {
  scope: string;
  body: string;
  maturity: "available" | "beta" | "planned";
  deployment: "runs-locally" | "opt-in-network" | "hosted";
};

const surfaces: Surface[] = [
  {
    index: "01",
    role: "Engine",
    title: "Local CLI and engine",
    icon: "monitor",
    body: "Use the CLI to scan changes, run checks and record decisions locally. The standard download includes MCP and team sync. Sync stays off until you configure it and opt in.",
    meta: "Runs on host · local analysis and storage",
    maturity: "available",
    deployment: "runs-locally",
  },
  {
    index: "02",
    role: "Dashboard",
    title: "Embedded loopback dashboard",
    icon: "globe",
    body: "The release download includes the dashboard. Run ledgerful web start to serve it locally. Source builds need the web feature for the server and embed-spa to include the interface.",
    meta: "Default bind 127.0.0.1:52001 · one-use handoff → Bearer auth",
    maturity: "available",
    deployment: "runs-locally",
  },
  {
    index: "03",
    role: "Public web",
    title: "Public marketing and docs",
    icon: "cloud",
    body: "Vercel hosts the public guides and the waitlist form. If you sign up, a server on this site sends your email and optional design-partner preference to Kit.",
    meta: "Public website · No hosted product control plane",
    maturity: "available",
    deployment: "hosted",
  },
];

const iconMap = {
  monitor: MonitorSmartphone,
  globe: Globe,
  cloud: Cloud,
};

const stateRows: StateRow[] = [
  {
    scope: "Local default",
    body: "Ledgerful runs analysis and stores evidence locally. Project state lives under .ledgerful/, with signing keys and optional configuration at the user level.",
    maturity: "available",
    deployment: "runs-locally",
  },
  {
    scope: "Local team sync",
    body: "After you opt in, Ledgerful writes signed, encrypted bundles to the dir:// shared folder you choose. Each device uses its own sync key.",
    maturity: "beta",
    deployment: "runs-locally",
  },
  {
    scope: "Telemetry (opt-in)",
    body: "Disabled by default. When enabled, structured usage events are sent to a Supabase ingest endpoint. Source code, file content, diffs, and commit messages are never transmitted.",
    maturity: "available",
    deployment: "opt-in-network",
  },
  {
    scope: "Configured cloud model",
    body: "Model-assisted retrieval and generation can contact configured model origins. Ask may send relevant context to a selected cloud provider. Semantic extraction, embedding and reranking depend on their own configured endpoints.",
    maturity: "available",
    deployment: "opt-in-network",
  },
  {
    scope: "Hosted control plane",
    body: "A future hosted mode will add tenancy, hosted audit log, GitHub App callbacks, billing, and SSO/SCIM/RBAC. None of this is shipped today. See /editions for explicit state labels.",
    maturity: "planned",
    deployment: "hosted",
  },
];

export default function ArchitecturePage() {
  return (
    <PageShell>
      <div className="architecture-page">
      {/* Hero: the page's one job */}
      <section className="page-hero compact">
        <h1>How a diff becomes an impact report.</h1>
        <p>
          Ledgerful compares a Git diff with a local code index and a base
          revision, then writes an impact report to disk. This page shows what
          it reads, what it saves and where, and which optional settings send
          data. A hosted product control plane is planned.
        </p>
      </section>

      {/* Input, analysis, storage */}
      <section className="content-band" id="workflow">
        <SectionHeading
          className="section-heading--full"
          title="Input, analysis and storage"
        >
          Ledgerful reads Git state and a local index, analyzes the change
          against a base revision, and saves the report under .ledgerful/. For
          one complete change from edit to signed record, read the{" "}
          <Link href="/docs/change-review" className="inline-link">
            change review example
          </Link>
          .
        </SectionHeading>

        <div className="surface-strip surface-strip--3">
          <article className="surface-card">
            <div className="surface-head">
              <span className="surface-role">READS</span>
            </div>
            <h3>Git state and the local index.</h3>
            <p>
              Ledgerful reads the working tree, the diff against a base ref or
              parent commit, and the local index under{" "}
              <code>.ledgerful/search_index/</code>. It also reads ledger state and
              configuration under <code className="web-nowrap">.ledgerful/</code> and user-level keys
              or settings outside the repository.
            </p>
          </article>
          <article className="surface-card">
            <div className="surface-head">
              <span className="surface-role">ANALYZES</span>
            </div>
            <h3>Builds the impact report.</h3>
            <p>
              <code>scan</code> and <code>scan --impact</code> combine the
              changed files with the indexed call graph and a parent baseline.
              The impact report names callers, affected routes, dependency
              changes and risk. Use{" "}
              <Link href="/docs/dependency-baselines" className="inline-link">
                a dependency baseline
              </Link>{" "}
              to compare boundary and cycle changes before merging.
            </p>
          </article>
          <article className="surface-card">
            <div className="surface-head">
              <span className="surface-role">SAVES</span>
            </div>
            <h3>Reports and records stay on disk.</h3>
            <p>
              Impact and verify reports are JSON files under{" "}
              <code>.ledgerful/reports/</code>. Ledger entries and verification
              history stay in <code>.ledgerful/state/ledger.db</code>. Signing keys
              are stored at <code className="web-nowrap">~/.ledgerful/keys/</code>. The commit flow
              writes a signed provenance record to the ledger, and the SOC
              2-style evidence export is a ZIP generated from local data.
            </p>
          </article>
        </div>

        <p className="doc-caption u-space-top-8">
          Follow the{" "}
          <Link href="/docs/change-review" className="inline-link">
            change review example
          </Link>{" "}
          for one commit in the sample invoice-service repo: the edit, the
          impact scan, the dependency comparison, the commands that ran and the
          signed record.
        </p>
      </section>

      {/* Diagram + Surfaces */}
      <section className="content-band" id="diagram">
        <SectionHeading
          className="section-heading--full"
          title="Architecture at a glance"
        >
          The engine and dashboard run on your machine. The public website
          serves the guides and sends waitlist signups to Kit. The dashed
          outline shows the planned hosted service.
        </SectionHeading>
        <figure className="arch-diagram" aria-label="Three Ledgerful surfaces diagram">
          <ArchitectureDiagram />
          <figcaption className="arch-diagram-caption">
            Your machine hosts the engine (CLI) and the embedded dashboard,
            grouped inside the &ldquo;YOUR MACHINE&rdquo; boundary. The
            dashboard binds by default to <code>127.0.0.1</code> and uses a session
            bearer token. Model calls, opt-in telemetry, and release
            checks have separate network behavior. Outside the
            boundary, the public website runs a waitlist relay for Kit.
            The hosted control plane, shown with a dashed border and labeled
            &ldquo;planned · not live,&rdquo; does not exist yet.
          </figcaption>
        </figure>
      </section>

      {/* Surfaces strip */}
      <section className="split-band" id="surfaces">
        <SectionHeading className="section-heading--full" title="The three surfaces">
          The CLI and dashboard run on your machine. The public website
          runs separately. See{" "}
          <Link href="/editions" className="inline-link">editions</Link> for
          what is coming.
        </SectionHeading>
        <div className="surface-strip">
          {surfaces.map((surface) => {
            const Icon = iconMap[surface.icon];
            const isPlanned = surface.maturity === "planned";
            return (
              <article
                key={surface.index}
                className={`surface-card${
                  isPlanned ? " surface-card--planned" : ""
                }`}
              >
                <div className="surface-head">
                  <span className="surface-role">
                    SURFACE {surface.index}
                  </span>
                  <Icon className="surface-icon" size={22} aria-hidden="true" />
                </div>
                <h3>{surface.title}</h3>
                <p>{surface.body}</p>
                <div className="surface-meta">
                  <span>{surface.meta}</span>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Mode state table */}
      <section className="content-band" id="modes">
        <SectionHeading
          className="section-heading--full"
          title="Operating modes and their data flow"
        >
          Five modes describe what crosses the local-first boundary. Scan,
          ledger, audit, verify, dashboard, and export stay local. Sync is
          off by default. Once you opt in, it writes to the <code>dir://</code>{" "}
          folder you configure. Cloud model context and aggregate telemetry use
          separate configured paths. The optional settings that can send data
          are the sync opt-in, <code>ledgerful usage enable</code>, and a
          configured model endpoint.
        </SectionHeading>
        <ScrollableTable
          label="Operating modes and data flow, horizontally scrollable"
          variant="wrapper"
        >
          <table
            className="arch-state-table"
            aria-label="Operating modes and data flow"
          >
            <thead>
              <tr>
                <th scope="col">Mode</th>
                <th scope="col">What crosses the boundary</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {stateRows.map((row) => (
                <tr key={row.scope}>
                  <th scope="row" className="arch-state-scope">
                    {row.scope}
                  </th>
                  <td>{row.body}</td>
                  <td>
                    <StatusPill maturity={row.maturity} deployment={row.deployment} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollableTable>
        <p
          className="doc-caption u-space-top-16"
        >
          Telemetry, when enabled, sends aggregate usage data. Separately, configured cloud-model ask workflows can send
          sanitized, truncated context to the selected provider. See{" "}
          <Link
            href="/docs/security#telemetry"
            className="web-text-accent"
          >
            the security architecture page
          </Link>{" "}
          for the full telemetry schema.
        </p>
        <p className="doc-caption u-space-top-16">
          {boundaryNote}
        </p>
      </section>

      {/* Bind address / token */}
      <section className="content-band" id="bindings">
        <div className="surface-strip surface-strip--2">
          <article className="surface-card">
            <div className="surface-head">
              <span className="surface-role">DETAIL · DASHBOARD SERVER</span>
            </div>
            <h3>The dashboard binds to loopback by default.</h3>
            <p>
              The web server defaults to <code>http://127.0.0.1:52001</code>.
              Foreground <code className="web-nowrap">--open</code> uses a one-use fragment that the
              browser clears before exchange. The browser keeps the bearer token
              in memory and sends it in the <code>Authorization</code> header.
              The dashboard daemon writes a token file by default. See the{" "}
              <Link href="/docs/dashboard">dashboard guide</Link> for sign-in.
            </p>
          </article>
          <article className="surface-card">
            <div className="surface-head">
              <span className="surface-role">DETAIL · KEYS &amp; EXPORT</span>
            </div>
            <h3>Keys and evidence export stay on disk.</h3>
            <p>
              An Ed25519 key pair is generated on first use via OS entropy.
              The ledger signing and verifying keys are stored as hex-encoded
              files at <code>~/.ledgerful/keys/private.key</code> and{" "}
              <code>~/.ledgerful/keys/public.pem</code> (Windows:{" "}
              <code>%USERPROFILE%\.ledgerful\keys\</code>). Team sync uses
              separate device keys in <code>.ledgerful/sync/</code>.
              The SOC 2-style
              evidence ZIP is generated entirely from local data; the
              manifest, signature, hashes, ledger CSV, verification history,
              and ADR files never leave the host during export.
            </p>
            <p>
              Hardware-backed key storage, hosted KMS, SSO/SCIM, and RBAC are{" "}
              <em className="web-emphasis-ink">
                planned for enterprise
              </em>
              . They require the future hosted control plane and are not
              implemented in the local dashboard.
            </p>
          </article>
        </div>
      </section>

      {/* Where next */}
      <section className="content-band">
        <SectionHeading className="section-heading--full" title="Read next">
          Pair the architecture page with the change review example, the install
          path, the trust posture, and the release evidence.
        </SectionHeading>
        <ul className="architecture-read-next">
          <li>
            <Link href="/docs/change-review" className="inline-link">
              Change review example →
            </Link>{" "}
            one commit from edit to impact report, checks and signed record.
          </li>
          <li>
            <Link href="/install" className="inline-link">
              Install →
            </Link>{" "}
            source install, verification steps, and first commands.
          </li>
          <li>
            <Link href="/trust" className="inline-link">
              Trust & security →
            </Link>{" "}
            outbound network inventory, signing model, SOC 2-style export layout,
            release verification.
          </li>
          <li>
            <Link href="/editions" className="inline-link">
              Editions →
            </Link>{" "}
            editions with explicit maturity and deployment states.
          </li>
        </ul>
      </section>
      </div>
    </PageShell>
  );
}
