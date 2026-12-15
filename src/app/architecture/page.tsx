import type { Metadata } from "next";
import Link from "next/link";
import { Cloud, Globe, MonitorSmartphone } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { StatusPill } from "@/components/status-pill";
import { ArtifactPreview } from "@/components/artifact-preview";
import { captureReceiptUrl, captureRunUrl, captureTag } from "@/components/captured-evidence";
import { ArchitectureDiagram } from "@/components/architecture-diagram";
import { pageDescriptions } from "@/lib/content/navigation";
import { boundaryNote } from "@/lib/content/trust";

export const metadata: Metadata = {
  title: { absolute: "How Ledgerful works locally" },
  description: pageDescriptions.architecture,
  alternates: { canonical: "/architecture" },
  openGraph: {
    url: "/architecture",
    images: [
      {
        url: "/og/architecture.png",
        width: 1200,
        height: 630,
        alt: "How Ledgerful works locally. Ledgerful v0.2.24 with a Hotspots dashboard risk table and a Ledgerful scan command for a synthetic invoice-service example.",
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
  deployment: "runs-locally" | "hosted";
};

const surfaces: Surface[] = [
  {
    index: "01",
    role: "Engine",
    title: "Local CLI and engine",
    icon: "monitor",
    body: "The Ledgerful binary runs entirely on your machine. The default build owns the ledger, scan, audit, verify, web (daemon), and MCP command surfaces. The standard CLI includes local sync, which stays disabled until you configure it and opt in. No remote service is required for normal operation.",
    meta: "Runs on host · local analysis and storage",
    maturity: "available",
    deployment: "runs-locally",
  },
  {
    index: "02",
    role: "Dashboard",
    title: "Embedded loopback dashboard",
    icon: "globe",
    body: "The dashboard is a local web UI served by the Ledgerful daemon, which binds to 127.0.0.1:52001 by default and uses a session bearer token.",
    meta: "Default bind 127.0.0.1:52001 · one-use handoff → Bearer auth",
    maturity: "available",
    deployment: "runs-locally",
  },
  {
    index: "03",
    role: "Public web",
    title: "Public marketing and docs",
    icon: "cloud",
    body: "This site. Static, deployable on Vercel, no hosted backend. Public docs describe the local product; they do not run a hosted control plane.",
    meta: "Static · Vercel deployable · no authenticated state",
    maturity: "available",
    deployment: "runs-locally",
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
    body: "After you opt in, sync writes signed, encrypted bundles to a directory you choose. You control the transport (a shared drive, a USB stick, or any other dir://-compatible path). Nothing broadcasts.",
    maturity: "beta",
    deployment: "runs-locally",
  },
  {
    scope: "Telemetry (opt-in)",
    body: "Disabled by default. When enabled, structured usage events are sent to a Supabase ingest endpoint. Source code, file content, diffs, and commit messages are never transmitted.",
    maturity: "available",
    deployment: "runs-locally",
  },
  {
    scope: "Configured cloud model",
    body: "Model-assisted retrieval and generation can contact configured model origins. Ask may send relevant context to a selected cloud provider. Semantic extraction, embedding and reranking depend on their own configured endpoints.",
    maturity: "available",
    deployment: "runs-locally",
  },
  {
    scope: "Hosted control plane",
    body: "A future hosted mode will add tenancy, hosted audit log, GitHub App callbacks, billing, and SSO/SCIM/RBAC. None of this is shipped today — see /editions for explicit state labels.",
    maturity: "planned",
    deployment: "hosted",
  },
];

export default function ArchitecturePage() {
  return (
    <PageShell>
      <div className="architecture-page">
      {/* ── Hero — reframed around the workflow, not the topology
          (WEB-0023). Route and canonical are unchanged. ────────────────── */}
      <section className="page-hero compact">
        <h1>How Ledgerful works locally.</h1>
        <p>
          Ledgerful analyzes your repo locally by default and writes evidence
          to disk. The local engine, the loopback
          dashboard, and this public site are three distinct surfaces — a
          future hosted control plane is planned and always marked as such,
          never shown as already live.
        </p>
      </section>

      {/* ── Workflow: input → local analysis → outputs, BEFORE the
          component topology diagram (spec: lead with workflow). ───────── */}
      <section className="content-band" id="workflow">
        <SectionHeading
          className="section-heading--full"
          title="What goes in, what runs locally, what comes out."
        >
          The workflow starts with your Git repository. The examples below
          show change impact and verification from a synthetic invoice-service
          example and signed artifacts from a dated July 2026 export.
        </SectionHeading>

        <div className="surface-strip surface-strip--3">
          <article className="surface-card">
            <div className="surface-head">
              <span className="surface-role">READS</span>
            </div>
            <h3>Repository inputs and local state.</h3>
            <p>
              Ledgerful reads your local git repository: the working tree,
              diffs against a base ref, commit history, and its own local
              config and state under <code>.ledgerful/</code>. Signing keys
              and user defaults can be stored outside the repo.
            </p>
          </article>
          <article className="surface-card">
            <div className="surface-head">
              <span className="surface-role">ANALYZES</span>
            </div>
            <h3>Risk and verification.</h3>
            <p>
              <code>scan</code> reports structural impact and risk. Use{" "}
              <code>verify</code> for a dry-run plan of suggested steps or
              to record the outcomes of commands you execute. Use{" "}
              <Link href="/docs/dependency-baselines" className="inline-link">
                a dependency baseline
              </Link>{" "}
              to assess observed boundary and cycle changes before merging.
            </p>
          </article>
          <article className="surface-card">
            <div className="surface-head">
              <span className="surface-role">PRODUCES</span>
            </div>
            <h3>Provenance and export.</h3>
            <p>
              The commit flow writes a signed provenance record to the
              ledger. The dashboard can package ledger history as a
              SOC 2-style evidence export. The signed record and manifest
              below come from the July 2026 sample export.
            </p>
          </article>
        </div>

        <div className="produces-grid u-space-top-8">
          <article>
            <p className="artifact-why">Change impact for one commit under review.</p>
            <h3>Change impact scan</h3>
            <ArtifactPreview id="scanImpact" />
          </article>
          <article>
            <p className="artifact-why">
              Four commands planned by Ledgerful&apos;s verification policy, all recorded as passed.
            </p>
            <h3>Verification results</h3>
            <ArtifactPreview id="verificationPlan" />
          </article>
          <article>
            <p className="artifact-why">A signed receipt you can verify offline (July 2026 sample).</p>
            <h3>Signed provenance record</h3>
            <ArtifactPreview id="provenanceRecord" />
          </article>
          <article>
            <p className="artifact-why">Hand to an auditor; no dashboard required (July 2026 sample).</p>
            <h3>Evidence export manifest</h3>
            <ArtifactPreview id="evidenceExport" />
          </article>
        </div>
        <p className="doc-caption">
          The {captureTag} <a href={captureReceiptUrl} className="inline-link">capture receipt</a>{" "}
          and the <a href={captureRunUrl} className="inline-link">hosted capture run</a>{" "}
          record the change impact scan and the verification commands for the same revision of
          the synthetic invoice-service example. The signed provenance record and evidence export
          manifest are from the July 2026 sample-soc2 export, not this capture. Follow the{" "}
          <Link href="/docs/dashboard#change-evidence" className="inline-link">Change Evidence walkthrough</Link>{" "}
          to inspect a revision, or use the{" "}
          <Link href="/docs/golden-path" className="inline-link">golden path</Link>{" "}
          to check the signed export.
        </p>
      </section>

      {/* ── Diagram + Surfaces — consolidated ──────────────────── */}
      <section className="content-band" id="diagram">
        <SectionHeading
          className="section-heading--full"
          title="Architecture at a glance"
        >
          The host runs the engine and dashboard. The public web is static and
          does not host a control plane. The hosted mode is planned and is
          shown dashed.
        </SectionHeading>
        <figure className="arch-diagram" aria-label="Three Ledgerful surfaces diagram">
          <ArchitectureDiagram />
          <figcaption className="arch-diagram-caption">
            Your machine hosts the engine (CLI) and the embedded dashboard,
            grouped inside the &ldquo;YOUR MACHINE&rdquo; boundary. The
            dashboard binds by default to <code>127.0.0.1</code> and uses a session
            bearer token. Model calls, opt-in telemetry, and release
            checks have separate network behavior. Outside the
            boundary, the public web is a static site with no hosted backend.
            The hosted control plane, shown with a dashed border and labeled
            &ldquo;planned · not live,&rdquo; does not exist yet.
          </figcaption>
        </figure>
      </section>

      {/* ── Surfaces strip ─────────────────────────────────── */}
      <section className="split-band" id="surfaces">
        <SectionHeading className="section-heading--full" title="The three surfaces">
          Each surface has an explicit state. The hosted control plane is
          planned and not shown here — see{" "}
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

      {/* ── Mode state table ───────────────────────────────── */}
      <section className="content-band" id="modes">
        <SectionHeading
          className="section-heading--full"
          title="Operating modes and their data flow"
        >
          Five modes describe what crosses the local-first boundary. Scan,
          ledger, audit, verify, dashboard, and export stay local. Sync is
          off by default. Once you opt in, it writes to the <code>dir://</code>{" "}
          folder you configure. Cloud model context and aggregate telemetry use
          separate configured paths.
        </SectionHeading>
        <div className="table-scroll-wrapper">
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
        </div>
        <p
          className="doc-caption u-space-top-16"
        >
          Telemetry, when enabled, sends the aggregate schema documented on the
          security architecture page. Separately, configured cloud-model ask workflows can send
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

      {/* ── Bind address / token ───────────────────────────── */}
      <section className="content-band" id="bindings">
        <div className="surface-strip surface-strip--2">
          <article className="surface-card">
            <div className="surface-head">
              <span className="surface-role">DETAIL · DAEMON BIND</span>
            </div>
            <h3>The dashboard binds to loopback by default.</h3>
            <p>
              The daemon defaults to <code>http://127.0.0.1:52001</code>.
              Foreground <code>--open</code> uses a one-use fragment that the
              browser clears before exchange. The browser keeps the bearer token
              in memory and sends it in the <code>Authorization</code> header.
              The daemon writes a token file by default. See the{" "}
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
              The signing key and verifying key are stored as hex-encoded
              files at <code>~/.ledgerful/keys/private.key</code> and{" "}
              <code>~/.ledgerful/keys/public.pem</code> (Windows:{" "}
              <code>%USERPROFILE%\.ledgerful\keys\</code>). The SOC 2-style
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
              implemented in the local daemon.
            </p>
          </article>
        </div>
      </section>

      {/* ── Where next ────────────────────────────────────── */}
      <section className="content-band">
        <SectionHeading className="section-heading--full" title="Read next">
          Pair the architecture page with the install path, the trust posture,
          and the release evidence.
        </SectionHeading>
        <ul className="architecture-read-next">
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
