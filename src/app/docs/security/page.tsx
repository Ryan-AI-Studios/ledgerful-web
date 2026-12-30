import type { Metadata } from "next";
import Link from "next/link";
import { Cloud, HardDrive, RadioTower, Shield } from "lucide-react";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { StatusPill } from "@/components/status-pill";
import { ScrollableTable } from "@/components/scrollable-table";
import { TrustSectionNav } from "@/components/trust-section-nav";
import { TrustSummary } from "@/components/trust-summary";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";
import { launchTruth } from "@/lib/content/launch-facts";
import {
  policyCheckBaseBranchConstraint,
  policyCheckHonestLimit,
} from "@/lib/content/policy-check";
import {
  boundaryRows,
  boundaryNote,
  dontProveClaims,
  networkOutbound,
  nonGoals,
  productSubprocessors,
  proveClaims,
  publicSiteInfra,
  releaseVerificationSteps,
  soc2ExportLayout,
  supplyChainComponents,
  supplyChainGaps,
  supplyChainVerifyCommands,
  telemetrySchema,
  threatModel,
  trustDataFlows,
} from "@/lib/content/trust";
import { withCode } from "@/components/inline-code";
import { WindowBar } from "@/components/window-bar";

function DataFlowDiagram() {
  return (
    <svg
      viewBox="0 0 760 370"
      role="img"
      aria-labelledby="trust-dataflow-title trust-dataflow-desc"
      className="trust-dataflow-diagram"
    >
      <title id="trust-dataflow-title">
        Ledgerful data flow: what stays on your machine and what leaves it
      </title>
      <desc id="trust-dataflow-desc">
        Two zones. Left zone &quot;Your machine&quot; contains the git repository,
        the .ledgerful/ project directory, the ~/.ledgerful/keys/ signing key
        directory, config.toml, the optional sync folder and the SOC 2-style
        zip that you export. Arrows show local reads and writes between
        the engine and these paths. Right zone &quot;External&quot; shows
        examples of model requests and opt-in aggregate telemetry to
        Supabase. Ask and semantic extraction are two examples of
        model-assisted features. The network inventory below also covers
        release checks, updates, and model network controls.
      </desc>

      {/* ── Your machine box ─────────────────────────────── */}
      <rect
        x="24"
        y="24"
        width="460"
        height="312"
        rx="10"
        ry="10"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.55"
        strokeWidth="1.2"
      />
      <text
        x="40"
        y="46"
        fontFamily="var(--font-jetbrains-mono), monospace"
        fontSize="11"
        fill="currentColor"
        opacity="0.7"
        letterSpacing="0.08em"
      >
        YOUR MACHINE
      </text>

      {/* ── Engine node (center) ─────────────────────────── */}
      <rect
        x="182"
        y="112"
        width="214"
        height="100"
        rx="8"
        ry="8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <text
        x="196"
        y="136"
        fontFamily="var(--font-jetbrains-mono), monospace"
        fontSize="11"
        fill="currentColor"
        opacity="0.7"
        letterSpacing="0.06em"
      >
        LEDGERFUL ENGINE
      </text>
      <text
        x="196"
        y="162"
        fontFamily="var(--font-archivo), sans-serif"
        fontSize="14"
        fontWeight="700"
        fill="currentColor"
      >
        CLI · daemon · dashboard
      </text>
      <text
        x="196"
        y="184"
        fontFamily="var(--font-jetbrains-mono), monospace"
        fontSize="10"
        fill="currentColor"
        opacity="0.65"
      >
        audit · verify · export
      </text>
      <text
        x="196"
        y="200"
        fontFamily="var(--font-jetbrains-mono), monospace"
        fontSize="10"
        fill="currentColor"
        opacity="0.65"
      >
        sync · opt-in shared folder
      </text>

      {/* ── Local resources (left of engine) ─────────────── */}
      <rect
        x="44"
        y="78"
        width="112"
        height="48"
        rx="6"
        ry="6"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.7"
        strokeWidth="1"
      />
      <text
        x="56"
        y="98"
        fontFamily="var(--font-jetbrains-mono), monospace"
        fontSize="11"
        fill="currentColor"
        opacity="0.7"
        letterSpacing="0.04em"
      >
        GIT REPO
      </text>
      <text
        x="56"
        y="116"
        fontFamily="var(--font-archivo), sans-serif"
        fontSize="12"
        fontWeight="600"
        fill="currentColor"
      >
        commits, diffs
      </text>

      <rect
        x="44"
        y="146"
        width="112"
        height="48"
        rx="6"
        ry="6"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.7"
        strokeWidth="1"
      />
      <text
        x="56"
        y="166"
        fontFamily="var(--font-jetbrains-mono), monospace"
        fontSize="11"
        fill="currentColor"
        opacity="0.7"
        letterSpacing="0.04em"
      >
        .LEDGERFUL/
      </text>
      <text
        x="56"
        y="184"
        fontFamily="var(--font-archivo), sans-serif"
        fontSize="12"
        fontWeight="600"
        fill="currentColor"
      >
        ledger, reports
      </text>

      <rect
        x="44"
        y="214"
        width="112"
        height="48"
        rx="6"
        ry="6"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.7"
        strokeWidth="1"
      />
      <text
        x="56"
        y="234"
        fontFamily="var(--font-jetbrains-mono), monospace"
        fontSize="11"
        fill="currentColor"
        opacity="0.7"
        letterSpacing="0.04em"
      >
        ~/KEYS/
      </text>
      <text
        x="56"
        y="252"
        fontFamily="var(--font-archivo), sans-serif"
        fontSize="12"
        fontWeight="600"
        fill="currentColor"
      >
        Ed25519 pair
      </text>

      <rect
        x="44"
        y="282"
        width="112"
        height="36"
        rx="6"
        ry="6"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.7"
        strokeWidth="1"
      />
      <text
        x="56"
        y="304"
        fontFamily="var(--font-archivo), sans-serif"
        fontSize="12"
        fontWeight="600"
        fill="currentColor"
      >
        config.toml
      </text>

      {/* ── Sync dir (right of engine, still local) ──────── */}
      <rect
        x="340"
        y="48"
        width="132"
        height="48"
        rx="6"
        ry="6"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.7"
        strokeWidth="1"
      />
      <text
        x="352"
        y="68"
        fontFamily="var(--font-jetbrains-mono), monospace"
        fontSize="11"
        fill="currentColor"
        opacity="0.7"
        letterSpacing="0.04em"
      >
        SYNC DIR
      </text>
      <text
        x="352"
        y="86"
        fontFamily="var(--font-archivo), sans-serif"
        fontSize="12"
        fontWeight="600"
        fill="currentColor"
      >
        dir:// (local)
      </text>

      <rect
        x="300"
        y="282"
        width="172"
        height="36"
        rx="6"
        ry="6"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.7"
        strokeWidth="1"
      />
      <text
        x="312"
        y="304"
        fontFamily="var(--font-archivo), sans-serif"
        fontSize="12"
        fontWeight="600"
        fill="currentColor"
      >
        SOC 2-style zip (local)
      </text>

      {/* ── Local arrows (read/write) ─────────────────────── */}
      <line
        x1="156"
        y1="102"
        x2="182"
        y2="140"
        stroke="currentColor"
        strokeOpacity="0.55"
        strokeWidth="1"
        markerEnd="url(#trust-df-arrow)"
      />
      <line
        x1="156"
        y1="170"
        x2="182"
        y2="170"
        stroke="currentColor"
        strokeOpacity="0.55"
        strokeWidth="1"
        markerEnd="url(#trust-df-arrow)"
        markerStart="url(#trust-df-arrow-start)"
      />
      <line
        x1="156"
        y1="238"
        x2="182"
        y2="192"
        stroke="currentColor"
        strokeOpacity="0.55"
        strokeWidth="1"
        markerEnd="url(#trust-df-arrow)"
      />
      <line
        x1="156"
        y1="300"
        x2="200"
        y2="212"
        stroke="currentColor"
        strokeOpacity="0.35"
        strokeWidth="1"
        strokeDasharray="3 3"
      />
      <line
        x1="360"
        y1="112"
        x2="380"
        y2="96"
        stroke="currentColor"
        strokeOpacity="0.55"
        strokeWidth="1"
        markerEnd="url(#trust-df-arrow)"
      />
      <line
        x1="364"
        y1="212"
        x2="384"
        y2="282"
        stroke="currentColor"
        strokeOpacity="0.55"
        strokeWidth="1"
        markerEnd="url(#trust-df-arrow)"
      />

      {/* ── External zone ─────────────────────────────────── */}
      <rect
        x="540"
        y="24"
        width="200"
        height="312"
        rx="10"
        ry="10"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.4"
        strokeWidth="1.2"
        strokeDasharray="6 4"
      />
      <text
        x="556"
        y="46"
        fontFamily="var(--font-jetbrains-mono), monospace"
        fontSize="11"
        fill="currentColor"
        opacity="0.7"
        letterSpacing="0.08em"
      >
        EXTERNAL
      </text>

      <rect
        x="556"
        y="96"
        width="168"
        height="96"
        rx="8"
        ry="8"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.7"
        strokeWidth="1"
      />
      <text
        x="568"
        y="122"
        fontFamily="var(--font-jetbrains-mono), monospace"
        fontSize="11"
        fill="currentColor"
        opacity="0.7"
        letterSpacing="0.04em"
      >
        CONFIGURED MODEL
      </text>
      <text
        x="568"
        y="146"
        fontFamily="var(--font-archivo), sans-serif"
        fontSize="12"
        fontWeight="600"
        fill="currentColor"
      >
        Gemini / cloud provider
      </text>
      <text
        x="568"
        y="166"
        fontFamily="var(--font-jetbrains-mono), monospace"
        fontSize="10"
        fill="currentColor"
        opacity="0.6"
      >
        ask + index --fast
      </text>

      <rect
        x="556"
        y="220"
        width="168"
        height="72"
        rx="8"
        ry="8"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.7"
        strokeWidth="1"
      />
      <text
        x="568"
        y="242"
        fontFamily="var(--font-jetbrains-mono), monospace"
        fontSize="11"
        fill="currentColor"
        opacity="0.7"
        letterSpacing="0.04em"
      >
        OPT-IN TELEMETRY
      </text>
      <text
        x="568"
        y="260"
        fontFamily="var(--font-archivo), sans-serif"
        fontSize="12"
        fontWeight="600"
        fill="currentColor"
      >
        Supabase ingest
      </text>
      <text
        x="568"
        y="276"
        fontFamily="var(--font-jetbrains-mono), monospace"
        fontSize="10"
        fill="currentColor"
        opacity="0.6"
      >
        disabled by default
      </text>

      {/* ── Boundary line between zones ───────────────────── */}
      <line
        x1="500"
        y1="42"
        x2="500"
        y2="318"
        stroke="currentColor"
        strokeOpacity="0.35"
        strokeWidth="1"
        strokeDasharray="4 4"
      />
      <text
        textAnchor="middle"
        x="500"
        y="356"
        fontFamily="var(--font-jetbrains-mono), monospace"
        fontSize="9"
        fill="currentColor"
        opacity="0.55"
        letterSpacing="0.06em"
      >
        LOCAL-FIRST BOUNDARY
      </text>

      {/* ── Outbound arrows (ask, index --fast, telemetry — all dashed) ── */}
      <line
        x1="396"
        y1="128"
        x2="556"
        y2="108"
        stroke="currentColor"
        strokeOpacity="0.7"
        strokeWidth="1.2"
        strokeDasharray="5 4"
        markerEnd="url(#trust-df-arrow)"
      />
      <text
        x="428"
        y="112"
        fontFamily="var(--font-jetbrains-mono), monospace"
        fontSize="10"
        fill="currentColor"
        opacity="0.7"
      >
        ask
      </text>
      <line
        x1="396"
        y1="172"
        x2="556"
        y2="172"
        stroke="currentColor"
        strokeOpacity="0.7"
        strokeWidth="1.2"
        strokeDasharray="5 4"
        markerEnd="url(#trust-df-arrow)"
      />
      <text
        x="408"
        y="165"
        fontFamily="var(--font-jetbrains-mono), monospace"
        fontSize="10"
        fill="currentColor"
        opacity="0.7"
      >
        index --fast
      </text>
      <line
        x1="396"
        y1="200"
        x2="556"
        y2="250"
        stroke="currentColor"
        strokeOpacity="0.7"
        strokeWidth="1.2"
        strokeDasharray="5 4"
        markerEnd="url(#trust-df-arrow)"
      />
      <text
        x="412"
        y="244"
        fontFamily="var(--font-jetbrains-mono), monospace"
        fontSize="10"
        fill="currentColor"
        opacity="0.7"
      >
        opt-in metrics
      </text>

      {/* ── Arrowhead marker ─────────────────────────────── */}
      <defs>
        <marker
          id="trust-df-arrow"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" opacity="0.7" />
        </marker>
        <marker
          id="trust-df-arrow-start"
          viewBox="0 0 10 10"
          refX="2"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 10 0 L 0 5 L 10 10 z" fill="currentColor" opacity="0.7" />
        </marker>
      </defs>
    </svg>
  );
}

function TokenModelDiagram() {
  return (
    <svg
      viewBox="0 80 760 232"
      role="img"
      aria-labelledby="trust-token-title trust-token-desc"
      className="trust-token-diagram"
    >
      <title id="trust-token-title">
        Local dashboard token model: one-use handoff and Bearer requests
      </title>
      <desc id="trust-token-desc">
        Five steps for default foreground launch. The daemon generates a token
        and writes it to a local file by default. The browser opens with a
        one-use fragment, clears it before exchanging it, and holds the bearer
        token in memory for API requests. The default bind is loopback.
      </desc>

      {/* ── Five nodes ─────────────────────────────────────── */}
      {[
        {
          x: 20,
          kicker: "STEP 1",
          title: "Start daemon",
          body: ["web start", "--open"],
        },
        {
          x: 168,
          kicker: "STEP 2",
          title: "Generate token",
          body: ["default", "token file"],
        },
        {
          x: 316,
          kicker: "STEP 3",
          title: "Open URL",
          body: ["one-use", "fragment"],
        },
        {
          x: 464,
          kicker: "STEP 4",
          title: "Clear + exchange",
          body: ["bearer in", "memory"],
        },
        {
          x: 612,
          kicker: "STEP 5",
          title: "Bearer request",
          body: ["constant-time", "validate"],
        },
      ].map(({ x, kicker, title, body }) => (
        <g key={kicker}>
          <rect
            x={x}
            y="100"
            width="128"
            height="100"
            rx="8"
            ry="8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
          />
          <text
            x={x + 8}
            y="124"
            fontFamily="var(--font-jetbrains-mono), monospace"
            fontSize="10"
            fill="currentColor"
            opacity="0.7"
            letterSpacing="0.06em"
          >
            {kicker}
          </text>
          <text
            x={x + 8}
            y="150"
            fontFamily="var(--font-archivo), sans-serif"
            fontSize="13"
            fontWeight="700"
            fill="currentColor"
          >
            {title}
          </text>
          <text
            x={x + 8}
            y="172"
            fontFamily="var(--font-jetbrains-mono), monospace"
            fontSize="10"
            fill="currentColor"
            opacity="0.78"
          >
            {body.map((line, index) => (
              <tspan key={line} x={x + 8} dy={index === 0 ? 0 : 14}>
                {line}
              </tspan>
            ))}
          </text>
        </g>
      ))}

      {/* ── Arrows between nodes ─────────────────────────── */}
      {[148, 296, 444, 592].map((x) => (
        <line
          key={x}
          x1={x}
          y1="150"
          x2={x + 20}
          y2="150"
          stroke="currentColor"
          strokeOpacity="0.7"
          strokeWidth="1.2"
          markerEnd="url(#trust-tk-arrow)"
        />
      ))}

      {/* ── Boundary band: default loopback bind ─────────── */}
      <rect
        x="20"
        y="220"
        width="720"
        height="68"
        rx="8"
        ry="8"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.55"
        strokeWidth="1"
        strokeDasharray="4 3"
      />
      <text
        x="36"
        y="240"
        fontFamily="var(--font-jetbrains-mono), monospace"
        fontSize="10"
        fill="currentColor"
        opacity="0.7"
        letterSpacing="0.06em"
      >
        BOUNDARY
      </text>
      <text
        x="36"
        y="262"
        fontFamily="var(--font-archivo), sans-serif"
        fontSize="13"
        fontWeight="600"
        fill="currentColor"
      >
        Default bind: 127.0.0.1:52001 (loopback).
      </text>
      <text
        x="36"
        y="280"
        fontFamily="var(--font-archivo), sans-serif"
        fontSize="12"
        fill="currentColor"
        opacity="0.78"
      >
        Browser keeps the bearer in memory. Daemon writes a token file by default.
      </text>

      {/* ── Arrowhead marker ─────────────────────────────── */}
      <defs>
        <marker
          id="trust-tk-arrow"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" opacity="0.7" />
        </marker>
      </defs>
    </svg>
  );
}

export const metadata: Metadata = {
  title: "Security architecture",
  description: pageDescriptions.docsSecurity,
  alternates: {
    canonical: "/docs/security",
  },
  openGraph: {
    url: "/docs/security",
    images: [homeOgImage],
  },
  twitter: {
    images: [homeOgImage.url],
  },
};

const iconMap = {
  Shield,
  HardDrive,
  RadioTower,
  Cloud,
} as const;

export default function SecurityPage() {
  const {
    release,
    supplyChainAttestation,
    telemetry,
  } = launchTruth.facts;

  return (
    <PageShell>
      {/* ── Hero ─────────────────────────────────────────────── */}
      <section className="page-hero compact">
        <Breadcrumbs name="Security architecture" href="/docs/security" />
        <h1>Security architecture</h1>
        <p>
          Deep-dive treatment of the local-first boundary, data flow, signing,
          release verification, and subprocessors. For the concise view, see{" "}
          <Link href="/trust" className="inline-link">
            Trust and security
          </Link>
          .
        </p>
      </section>

      <div className="trust-layout">
        <TrustSectionNav />

        <div className="trust-content">
          {/* ── Section 1: Executive summary ──────────────────── */}
          <section id="summary" className="content-band trust-section">
            <TrustSummary />
          </section>

          {/* ── Section 2: Reads / writes / uploads boundary ── */}
          <section id="boundary-table" className="content-band trust-section">
            <SectionHeading title="Reads / writes / uploads">
              Boundary answer in one table: what each surface reads, what it
              writes, what can leave the machine, and what stays local. Every
              row traces back to the sections below.
            </SectionHeading>
            <ScrollableTable
              label="Reads, writes, uploads, and what stays local, horizontally scrollable"
              variant="scroll"
            >
              <table
                className="trust-table boundary-table"
                aria-label="Reads, writes, uploads, and what stays local for each Ledgerful surface"
              >
                <thead>
                  <tr>
                    <th scope="col">Surface</th>
                    <th scope="col">Reads</th>
                    <th scope="col">Writes</th>
                    <th scope="col">Uploads / sends externally</th>
                    <th scope="col">Stays local</th>
                  </tr>
                </thead>
                <tbody>
                  {boundaryRows.map((row) => (
                    <tr key={row.surface}>
                      <th scope="row">
                        <strong>{row.surface}</strong>
                      </th>
                      <td>{row.reads}</td>
                      <td>{row.writes}</td>
                      <td>{row.uploads}</td>
                      <td>{row.staysLocal}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableTable>
            <p
              className="item-caveat web-note-muted-top-12"
            >
              The{" "}
              <Link href="#data-flow" className="inline-link">data flow</Link>,{" "}
              <Link href="#signing" className="inline-link">signing</Link> and{" "}
              <Link href="#telemetry" className="inline-link">telemetry</Link>{" "}
              sections below give the detail. Outbound paths and what turns them
              on are in the data flow and release verification sections.
            </p>
            <p
              className="item-caveat web-note-muted-top-12"
            >
              {boundaryNote}
            </p>
          </section>

          {/* ── Section 3: Data flow diagram ────────────────── */}
          <section id="data-flow" className="content-band trust-section">
            <SectionHeading title="Data flow">
              Core evidence collection and storage run locally. The outbound
              behavior depends on the command, configured model origins and
              opt-in features.
            </SectionHeading>
            <div className="trust-grid">
              {trustDataFlows.map((flow) => {
                const Icon = iconMap[flow.iconName];
                return (
                  <article key={flow.title}>
                    <Icon size={24} aria-hidden="true" />
                    <div className="trust-card-head">
                      <h3>{flow.title}</h3>
                      <StatusPill maturity={flow.maturity} deployment={flow.deployment} />
                    </div>
                    <p>{flow.body}</p>
                  </article>
                );
              })}
            </div>
            <figure
              aria-label="Data flow diagram: local reads and writes, opt-in telemetry, and configured cloud-model egress"
              className="u-space-block-20-0"
            >
              <ScrollableTable label="The data flow diagram, horizontally scrollable" variant="diagram">
                <DataFlowDiagram />
              </ScrollableTable>
              <div className="trust-dataflow-print" aria-hidden="true">
                <div className="print-flow-zone">
                  <p className="print-flow-kicker">Local inputs</p>
                  <p className="print-flow-title">Your machine</p>
                  <ul className="print-flow-list">
                    <li>Git repository</li>
                    <li><code className="web-nowrap">.ledgerful/</code> project directory</li>
                    <li><code className="web-nowrap">~/.ledgerful/keys/</code> signing key directory</li>
                    <li><code>config.toml</code></li>
                  </ul>
                </div>
                <p className="print-flow-arrow" aria-hidden="true">▼</p>
                <p className="print-flow-arrow print-flow-arrow--label" aria-hidden="true">reads · writes</p>
                <div className="print-flow-zone">
                  <p className="print-flow-kicker">Ledgerful engine</p>
                  <p className="print-flow-title">Local surfaces</p>
                  <ul className="print-flow-list">
                    <li>CLI · daemon · dashboard</li>
                    <li>audit · verify · export</li>
                    <li>shared-folder sync only after opt-in</li>
                  </ul>
                </div>
                <p className="print-flow-arrow" aria-hidden="true">▼</p>
                <p className="print-flow-arrow print-flow-arrow--label" aria-hidden="true">local outputs</p>
                <div className="print-flow-zone">
                  <p className="print-flow-kicker">Local outputs</p>
                  <ul className="print-flow-list">
                    <li>Sync dir (<code>dir://</code>)</li>
                    <li>SOC 2-style evidence ZIP (local)</li>
                  </ul>
                </div>
                <div className="print-flow-zone print-flow-zone--optional u-space-top-12">
                  <p className="print-flow-kicker">Optional outbound paths</p>
                  <ol className="print-flow-optional-list">
                    <li>
                      Model-assisted features → configured model origins
                    </li>
                    <li>
                      Release checks and updates → GitHub release information
                      and assets
                    </li>
                    <li>
                      opt-in telemetry → Supabase (aggregate metrics)
                    </li>
                  </ol>
                </div>
              </div>
              <figcaption className="diagram-caption">
                The diagram shows local evidence storage and examples of
                configured or opted-in traffic. The inventory below also
                covers release requests and model network controls.
              </figcaption>
            </figure>
            <div className="network-inventory u-space-top-32">
              <article>
                <h3>Update checks</h3>
                <p>{networkOutbound.updateChecks}</p>
              </article>
              <article>
                <h3>Crash reporting</h3>
                <p>{networkOutbound.crashReporting}</p>
              </article>
              <article>
                <h3>Configured cloud models</h3>
                <p>{networkOutbound.cloudModels}</p>
              </article>
            </div>
          </section>

          {/* ── Section 4: Three-surface boundary ───────────── */}
          <section id="three-surface" className="content-band trust-section">
            <SectionHeading title="Three-surface boundary">
              Ledgerful is shipped as three local surfaces (CLI, daemon and
              dashboard) plus an optional configured cloud model. The
              dashboard binds to 127.0.0.1:52001 by default. The browser holds
              the bearer token in memory. The daemon writes a token file by default.
            </SectionHeading>
            <div className="trust-dl-grid">
              <div>
                <h3>CLI</h3>
                <p>
                  The <code>ledgerful</code> binary. It runs commands, reads
                  project state, writes ledger entries and reports, and
                  can launch the local dashboard. No network is required for
                  scan, audit, ledger, verify, or the local evidence export.
                </p>
              </div>
              <div>
                <h3>Daemon</h3>
                <p>
                  The HTTP server backing the dashboard binds to loopback by
                  default. Foreground <code className="web-nowrap">--open</code> uses a one-use fragment
                  for sign-in. The browser clears it before exchange and keeps
                  the bearer token in memory. The daemon writes a token file by
                  default and validates bearer requests in constant time.
                </p>
              </div>
              <div>
                <h3>Dashboard</h3>
                <p>
                  A static SPA that runs in your browser and connects to the
                  daemon. The default bind address is loopback.
                </p>
              </div>
            </div>
          </section>

          {/* ── Section 5: Daemon access / token model ──────── */}
          <section
            id="dashboard-security"
            className="content-band trust-section"
          >
            <SectionHeading title="Dashboard and token model">
              The local dashboard binds to loopback by default.
            </SectionHeading>
            <figure
              aria-label="Token model diagram: one-use handoff becomes in-memory Bearer authentication"
              className="u-space-block-8-24"
            >
              <ScrollableTable label="The token model diagram, horizontally scrollable" variant="diagram">
                <TokenModelDiagram />
              </ScrollableTable>
              <div className="trust-token-print" aria-hidden="true">
                <div className="print-token-step">
                  <p className="print-token-kicker">Step 1</p>
                  <p className="print-token-title">Start daemon</p>
                  <p className="print-token-body">web start --open</p>
                </div>
                <p className="print-token-arrow" aria-hidden="true">▼</p>
                <div className="print-token-step">
                  <p className="print-token-kicker">Step 2</p>
                  <p className="print-token-title">Generate token</p>
                  <p className="print-token-body">default token file</p>
                </div>
                <p className="print-token-arrow" aria-hidden="true">▼</p>
                <div className="print-token-step">
                  <p className="print-token-kicker">Step 3</p>
                  <p className="print-token-title">Open URL</p>
                  <p className="print-token-body">one-use fragment</p>
                </div>
                <p className="print-token-arrow" aria-hidden="true">▼</p>
                <div className="print-token-step">
                  <p className="print-token-kicker">Step 4</p>
                  <p className="print-token-title">Clear + exchange</p>
                  <p className="print-token-body">bearer in memory</p>
                </div>
                <p className="print-token-arrow" aria-hidden="true">▼</p>
                <div className="print-token-step">
                  <p className="print-token-kicker">Step 5</p>
                  <p className="print-token-title">Bearer request</p>
                  <p className="print-token-body">constant-time validate</p>
                </div>
                <div className="print-token-boundary">
                  <strong>Default bind:</strong> 127.0.0.1:52001 (loopback).
                  Browser keeps the bearer in memory. Daemon writes a token file by default.
                </div>
              </div>
              <figcaption className="diagram-caption">
                Foreground <code className="web-nowrap">--open</code> uses a one-use fragment, cleared
                before exchange. The browser keeps the bearer in memory. The
                daemon writes a token file by default. See the <Link href="/docs/dashboard">dashboard guide</Link>
                {" "}for manual sign-in and recovery.
              </figcaption>
            </figure>
            <div className="disclosure-notice">
              <p>
                <strong>Bind address:</strong> The daemon binds by default
                to <code>http://127.0.0.1:52001</code>. For cross-origin browser
                requests, the server grants CORS access only to loopback hosts
                such as <code>localhost</code>, <code>127.0.0.1</code>, and{" "}
                <code>[::1]</code>.
              </p>
              <p className="u-space-top-12">
                <strong>Token authentication:</strong> Foreground <code className="web-nowrap">--open</code>
                {" "}uses a one-use fragment that the browser clears before
                exchanging it for a bearer token. The browser holds the bearer
                in memory and sends it in the <code>Authorization</code> header.
                The daemon validates
                tokens using constant-time comparison.
              </p>
              <p className="u-space-top-12">
                <strong>Token entropy:</strong> By default, the daemon
                generates 32 random bytes and encodes them as 64 hexadecimal
                characters.
              </p>
              <p className="u-space-top-12">
                <strong>Token safety rules:</strong> The daemon writes the
                generated token to a file by default. On Unix the file uses
                mode 0600. On Windows, Ledgerful attempts a restricted ACL when
                it can identify the user account and warns if that attempt fails.
                Keep tokens out of logs, screenshots and documentation.
                Restarting generates a fresh default token. If you set{" "}
                <code>LEDGERFUL_WEB_TOKEN</code>, replace its value before
                restarting.
              </p>
            </div>
          </section>

          {/* ── Section 6: Cryptographic signing ─────────────── */}
          <section id="signing" className="content-band trust-section">
            <SectionHeading title="Signing and key management">
              Ledgerful uses Ed25519 signing to provide tamper-evident ledger
              provenance and offline-verifiable SOC 2-style evidence.
            </SectionHeading>
            <div className="disclosure-notice">
              <p>
                <strong>Key generation:</strong> An Ed25519 key pair is
                generated on first use via <code>OsRng</code> (OS-level
                entropy). The signing key and verifying key are stored as
                hex-encoded files at{" "}
                <code>~/.ledgerful/keys/private.key</code> and{" "}
                <code>~/.ledgerful/keys/public.pem</code> (Windows:{" "}
                <code>%USERPROFILE%\.ledgerful\keys\</code>). No remote key
                management is required by default.
              </p>
              <p className="u-space-top-12">
                <strong>Key storage at rest:</strong> Private keys are stored
                as plain hex files protected only by filesystem permissions.
                A local machine compromise (such as malware or a stolen
                laptop without Full Disk Encryption) could allow an attacker
                to extract the private key and forge signed ledger entries.{" "}
                <strong>
                  Full Disk Encryption (FDE) is the primary recommended
                  mitigation for local key security.
                </strong>{" "}
                Hardware-backed key storage (TPM, Secure Enclave) and hosted
                KMS are planned for enterprise features for a future control
                plane.
              </p>
              <p className="u-space-top-12">
                <strong>Sync bundles:</strong> When local sync is enabled,
                Ledgerful signs and encrypts bundles before writing them to
                the sync directory. Bundle contents are not readable without
                the encryption key.
              </p>
              <p className="u-space-top-12">
                <strong>SOC 2-style export signing:</strong> Each SOC 2-style evidence ZIP
                includes <code>manifest.sig</code> (64-byte Ed25519 signature
                over <code>manifest.json</code>) and{" "}
                <code>manifest.pub</code> (32-byte verifying key). This allows
                offline tamper verification without trusting a remote key
                server.
              </p>
              <p className="u-space-top-12">
                <strong>Key rotation and enterprise features:</strong> Key
                rotation is local and manual. Hardware-backed key storage,
                hosted KMS, and device trust management are
                planned for enterprise and require a future control plane. SSO /
                SAML / OIDC, SCIM, and RBAC are also planned for enterprise;
                none of these are implemented in the local daemon.
              </p>
            </div>
          </section>

          {/* ── Section 7: Release verification ──────────────── */}
          <section
            id="release-verification"
            className="content-band trust-section"
          >
            <SectionHeading title="Release verification">
              {release.value}. The release workflow requires SHA-256
              companion files for every binary archive.
            </SectionHeading>
            <div
              className="disclosure-notice u-space-bottom-24"
            >
              <strong>Current baseline:</strong> {release.note} The steps
              below describe the verification process for the published
              release.
            </div>
            <ol className="doc-step-list">
              {releaseVerificationSteps.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
            <div
              className="disclosure-notice u-space-top-24"
            >
              <strong>OS code signing status:</strong> Windows Authenticode
              signing and macOS Developer ID / Gatekeeper notarization are
              not yet implemented. Binaries may trigger OS security prompts
              on first launch. Code signing for both platforms is a
              separate planned enhancement. Releases do carry supply chain
              attestation, covered in{" "}
              <a
                href="#supply-chain-attestation"
                className="inline-link"
              >
                the next section
              </a>
              .
            </div>
          </section>

          {/* ── Section 8: Supply chain attestation ──────────── */}
          <section
            id="supply-chain-attestation"
            className="content-band trust-section"
          >
            <SectionHeading title="Supply chain attestation">
              {supplyChainAttestation.value}. This is Ledgerful&apos;s own
              release-integrity posture. It is not a product feature that
              generates SBOMs or attestations for your repository.
            </SectionHeading>
            <div
              className="disclosure-notice u-space-bottom-24"
            >
              {supplyChainAttestation.note} The commands below check the{" "}
              {release.tag} release.
            </div>

            <h3
              className="web-section-heading u-space-top-32"
            >
              What each release carries
            </h3>
            <ScrollableTable
              label="Supply chain attestation components, horizontally scrollable"
              variant="scroll"
            >
              <table
                className="trust-table web-table-min-width"

                aria-label="Supply chain attestation components shipped with each release"
              >
                <thead>
                  <tr>
                    <th scope="col">Component</th>
                    <th scope="col">Tool</th>
                    <th scope="col">What it proves</th>
                  </tr>
                </thead>
                <tbody>
                  {supplyChainComponents.map((comp) => (
                    <tr key={comp.name}>
                      <th scope="row">
                        <strong>{comp.name}</strong>
                      </th>
                      <td>
                        <code>{comp.tool}</code>
                      </td>
                      <td>{comp.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableTable>

            <h3
              className="web-section-heading u-space-top-32"
            >
              How to verify
            </h3>
            {supplyChainVerifyCommands.map((cmd) => (
              <div key={cmd.label} className="u-space-bottom-24">
                <p className="doc-caption">{cmd.label}</p>
                <div className="terminal-window">
                  <div className="terminal-bar">
                    <span />
                    <span />
                    <span />
                  </div>
                  <pre>
                    <code>{cmd.command}</code>
                  </pre>
                </div>
                <p
                  className="item-caveat u-space-top-8"
                >
                  {cmd.note}
                </p>
              </div>
            ))}

            <h3
              className="web-section-heading u-space-top-32"
            >
              Known gaps
            </h3>
            <div className="disclosure-notice">
              {supplyChainGaps.map((gap) => (
                <div key={gap.heading} className="u-space-bottom-16">
                  <p>
                    <strong>{gap.heading}:</strong> {gap.body}
                  </p>
                </div>
              ))}
            </div>

            <div
              className="disclosure-notice u-space-top-24"
            >
              <strong>Boundary:</strong> Artifact signing and build
              provenance are release-pipeline metadata. They are
              distinct from the product&apos;s Ed25519 ledger signing basis
              (v2 provenance: sig_version:2 binds entity, author, risk,
              origin, and related fields in addition to the legacy five
              fields; historical v1 rows dual-verify).
            </div>
          </section>

          {/* ── Section 9: Telemetry ─────────────────────────── */}
          <section id="telemetry" className="content-band trust-section">
            <SectionHeading title="Telemetry">
              {telemetry.value}. It must be explicitly enabled.
            </SectionHeading>
            <div
              className="disclosure-notice u-space-bottom-24"
            >
              <strong>Opt-in only:</strong> Cargo default features exclude{" "}
              <code>{telemetry.feature}</code>. Prebuilt releases include it
              and leave collection disabled until you run{" "}
              <code>{telemetry.enableCommand}</code>; its state is stored in{" "}
              <code>{telemetry.configPath}</code>. Telemetry is never
              activated without explicit user action. The payload contains
              the documented aggregate fields below; it does not include
              command arguments, source code, file paths, diff text, or
              query text.
            </div>
            <p
              className="web-note-muted-bottom-16"
            >
              Ingest endpoint:{" "}
              <code className="technical-token">{telemetry.endpoint}</code>
            </p>
            <ScrollableTable
              label="Telemetry fields sent when opt-in is enabled, horizontally scrollable"
              variant="scroll"
            >
              <table
                className="trust-table telemetry-table"
                aria-label="Telemetry fields sent when opt-in is enabled"
              >
                <thead>
                  <tr>
                    <th scope="col">Field</th>
                    <th scope="col">Description</th>
                  </tr>
                </thead>
                <tbody>
                  {telemetrySchema.map((field) => (
                    <tr key={field.name}>
                      <th scope="row">
                        <strong>{field.name}</strong>
                      </th>
                      <td>{field.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableTable>
            <p className="item-caveat u-space-top-12">
              Command arguments, source code, file paths, diff text, query
              text, commit messages, and author identities are not part of
              this payload.
            </p>
            <details className="sample-export">
              <summary>View example telemetry payload (JSON)</summary>
              <p>
                <span className="sample-label">EXAMPLE</span> The payload
                below shows the complete payload shape documented above. The
                endpoint is the Supabase Edge Function documented on this
                page and is only contacted after{" "}
                <code>{telemetry.enableCommand}</code>.
              </p>
              <div className="web-code-frame" role="region" aria-label="Example telemetry payload" tabIndex={0}>
                <WindowBar />
                <pre className="web-code-surface">
                <code>{`{
  "schema_version": 1,
  "anonymous_id": "00000000-0000-4000-8000-000000000000",
  "client_version": "${release.localSourceVersion}",
  "platform": "windows",
  "sent_at": "2026-07-02T14:00:00Z",
  "window_start": "2026-06-25T14:00:00Z",
  "window_end": "2026-07-02T14:00:00Z",
  "command_counts": {
    "verify": 4,
    "scan": 2
  },
  "features_enabled": ["web", "mcp", "sync"],
  "active_days_in_window": 3
}`}</code>
                </pre>
              </div>
            </details>
          </section>

          {/* ── Section 10: Redacted evidence export ─────────── */}
          <section id="soc2-export" className="content-band trust-section">
            <SectionHeading title="Redacted evidence export">
              The SOC 2-style evidence export is a ZIP file generated entirely from
              local data. This is not a hosted SOC 2 portal. No data leaves
              your machine during export.
            </SectionHeading>
            <div
              className="disclosure-notice u-space-bottom-24"
            >
              <strong>Scope:</strong> This is a local ZIP export only. A
              hosted SOC 2 portal (with continuous monitoring, auditor access
              controls, and live attestation) is planned for enterprise and
              requires a future hosted control plane.
            </div>
            <h3
              className="web-section-heading"
            >
              ZIP layout
            </h3>
            <ScrollableTable
              label="SOC 2-style export ZIP file layout, horizontally scrollable"
              variant="scroll"
              spacing="u-space-bottom-28"
            >
              <table
                className="trust-table"
                aria-label="SOC 2-style export ZIP file layout"
              >
                <thead>
                  <tr>
                    <th scope="col">File</th>
                    <th scope="col">Description</th>
                  </tr>
                </thead>
                <tbody>
                  {soc2ExportLayout.map((file) => (
                    <tr key={file.filename}>
                      <th scope="row">
                        <code>{file.filename}</code>
                      </th>
                      <td>{withCode(file.description)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableTable>
            <h3
              className="web-section-heading"
            >
              Offline tamper verification
            </h3>
            <ol className="doc-step-list">
              <li>
                For each entry in <code>manifest.json</code>&apos;s{" "}
                <code>files</code> array, re-compute SHA-256 over the
                corresponding file&apos;s bytes from the ZIP and compare to
                the stored hash. A mismatch means the file was altered after
                the manifest was generated.
              </li>
              <li>
                Read <code>manifest.sig</code> (64 raw bytes) and{" "}
                <code>manifest.pub</code> (32 raw bytes). Verify the Ed25519
                signature over <code>manifest.json</code> bytes. A mismatch
                means the manifest itself was replaced.
              </li>
              <li>
                Both checks must pass for the export to be considered
                unmodified. A failure in step 1 indicates file tampering; a
                failure in step 2 indicates manifest replacement.
              </li>
            </ol>
            <details className="sample-export">
              <summary>
                View sample export manifest (illustrative, not real
                evidence)
              </summary>
              <p>
                The sample below shows the <code>manifest.json</code>{" "}
                structure and a few rows of <code>ledger.csv</code> exactly
                as a local export would render them. All values
                (timestamps, hashes, transaction ids and signatures) are
                fabricated for illustration. A real export is regenerated
                on demand from your local ledger.
              </p>
              <h4>manifest.json (SAMPLE, not real evidence)</h4>
              <div className="web-code-frame" role="region" aria-label="manifest.json sample" tabIndex={0}>
                <WindowBar />
                <pre className="web-code-surface">
                <code>{`{
  "generatedAt": "2026-06-30T14:22:08.114Z",
  "toolVersion": "${release.localSourceVersion}",
  "entryCount": 3,
  "files": [
    {
      "name": "ledger.csv",
      "sha256": "5f4dcc3b5aa765d61d8327deb882cf99…a1b2",
      "bytes": 1820
    },
    {
      "name": "manifest.pub",
      "sha256": "3a7bd3e2360a3d29eea436fcfb7e44c7…d09e",
      "bytes": 32
    },
    {
      "name": "verification_history.csv",
      "sha256": "e8c1b09a3f2a47d6bc5c1f4a0b8e9d72…7c4f",
      "bytes": 412
    }
  ]
}`}</code>
                </pre>
              </div>
              <h4>manifest.sig (SAMPLE)</h4>
              <div className="web-code-frame" role="region" aria-label="manifest.sig sample" tabIndex={0}>
                <WindowBar />
                <pre className="web-code-surface">
                <code>{`64-byte Ed25519 signature over manifest.json bytes
(raw binary; not human-readable; placeholder shown)`}</code>
                </pre>
              </div>
              <h4>manifest.pub (SAMPLE)</h4>
              <div className="web-code-frame" role="region" aria-label="manifest.pub sample" tabIndex={0}>
                <WindowBar />
                <pre className="web-code-surface">
                <code>{`32-byte Ed25519 verifying key
(raw binary; not human-readable; placeholder shown)`}</code>
                </pre>
              </div>
              <h4>ledger.csv (SAMPLE: first 3 rows)</h4>
              <ScrollableTable
                label="Sample ledger CSV rows, horizontally scrollable"
                variant="scroll"
              >
                <table
                  className="sample-csv-table"
                  aria-label="Sample ledger CSV rows"
                >
                  <thead>
                    <tr>
                      <th scope="col">tx_id</th>
                      <th scope="col">category</th>
                      <th scope="col">entity</th>
                      <th scope="col">change_type</th>
                      <th scope="col">summary</th>
                      <th scope="col">committed_at</th>
                      <th scope="col">signed</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row">0001</th>
                      <td>adr</td>
                      <td>docs/adr/0001-record-ledger-entries.md</td>
                      <td>create</td>
                      <td>
                        Record ledger entries as MADR-format files
                      </td>
                      <td>2026-06-12T09:14:02Z</td>
                      <td>true</td>
                    </tr>
                    <tr>
                      <th scope="row">0002</th>
                      <td>config</td>
                      <td>config.toml</td>
                      <td>update</td>
                      <td>
                        Enable coverage report and signing requirements
                      </td>
                      <td>2026-06-18T17:02:51Z</td>
                      <td>true</td>
                    </tr>
                    <tr>
                      <th scope="row">0003</th>
                      <td>refactor</td>
                      <td>src/verify/manifest.rs</td>
                      <td>update</td>
                      <td>
                        Sort manifest files array by name for determinism
                      </td>
                      <td>2026-06-25T11:38:44Z</td>
                      <td>true</td>
                    </tr>
                  </tbody>
                </table>
              </ScrollableTable>
            </details>
          </section>

          {/* ── Section 11: What we prove / what we don't ───── */}
          <section id="prove-dont" className="content-band trust-section">
            <SectionHeading title="What we prove and what we don't">
              The chain-hash feature adds a concrete claim ceiling.
              This section restates what the signatures and chain verify, and
              the known gaps that require an out-of-band check.
            </SectionHeading>

            <div className="prove-dont-grid">
              <div className="prove-dont-column">
                <h3
                  className="web-section-heading"
                >
                  What we prove
                </h3>
                <ul className="prove-dont-list">
                  {proveClaims.map((claim) => (
                    <li key={claim.heading}>
                      <strong>{claim.heading}.</strong>{" "}
                      <span>{claim.body}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="prove-dont-column">
                <h3
                  className="web-section-heading"
                >
                  What we don&rsquo;t prove
                </h3>
                <ul className="prove-dont-list">
                  {dontProveClaims.map((claim) => (
                    <li key={claim.heading}>
                      <strong>{claim.heading}.</strong>{" "}
                      <span>{claim.body}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="disclosure-notice u-space-top-24">
              <strong>Why this matters:</strong> the chain makes tampering{" "}
              <em>evident</em>, not impossible. We do not use the words
              &ldquo;never altered&rdquo; or &ldquo;unchangeable&rdquo; as a
              guarantee anywhere on this page, and the listed gaps are
              intentional limits, not temporary shortcomings.
            </div>
          </section>

          {/* ── Section 12: Policy as code (0049) ───────────── */}
          <section id="policy-as-code" className="content-band trust-section">
            <SectionHeading title="Policy as code">
              Offline CI merge gates over declared named rules: evaluation
              only, not a compliance certificate.
            </SectionHeading>
            <p>
              <code>ledgerful policy check</code> evaluates a flat{" "}
              <code>.ledgerful/policy.toml</code> (or a trusted{" "}
              <code className="web-nowrap">--policy</code> path) against PR/diff/ledger state. In
              enforce mode it exits nonzero on a violation. Built-in rule ids:{" "}
              <code>require_signed_entries</code>, <code>no_pending_tx</code>,{" "}
              <code>verification_must_pass</code>,{" "}
              <code>max_risk_without_adr</code>, <code>fail_on</code>. No
              expression-language DSL.
            </p>
            <div className="disclosure-notice u-space-top-24">
              <p>
                <strong>What it does not prove:</strong> {policyCheckHonestLimit}
              </p>
              <p className="u-space-top-12">
                <strong>Base-branch policy:</strong>{" "}
                {policyCheckBaseBranchConstraint}
              </p>
              <p className="u-space-top-12">
                <strong>Permissions model:</strong> typical workflow needs{" "}
                <code>contents: read</code> (checkout + base policy), optional{" "}
                <code>pull-requests: read</code> / <code>checks: write</code>{" "}
                for the Action wrapper. The engine only evaluates and exits;
                posting stays outside the engine. Full rules, CI YAML, and
                machine JSON contract:{" "}
                <Link href="/docs/policy-check" className="inline-link">
                  /docs/policy-check
                </Link>
                .
              </p>
            </div>
          </section>

          {/* ── Section 13: Threat model + non-goals ────────── */}
          <section id="threat-model" className="content-band trust-section">
            <SectionHeading title="Threat model and non-goals">
              Where Ledgerful provides protection today, and the categories of
              guarantee it does not attempt to make.
            </SectionHeading>
            <div className="threat-grid">
              {threatModel.map((item) => (
                <article key={item.heading}>
                  <h3>{item.heading}</h3>
                  <p>{item.body}</p>
                </article>
              ))}
            </div>
            <h3
              className="web-section-heading u-space-top-32"
            >
              What Ledgerful does not claim
            </h3>
            <ul className="non-goals">
              {nonGoals.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
            <div
              className="disclosure-notice u-space-top-24"
            >
              <strong>Reading this section:</strong> The threat model and
              non-goals are restated, not introduced. Each bullet traces back
              to the data flow, signing, telemetry, or evidence-export
              content above. If a future release changes the boundary (for
              example, by shipping a hosted control plane), this section
              will be updated in the same change.
            </div>
          </section>

          {/* ── Section 14: Subprocessors (TWO lists) ────────── */}
          <section id="subprocessors" className="content-band trust-section">
            <SectionHeading title="Subprocessors">
              Default local analysis uses no subprocessors for project data.
              The two lists below are kept clearly separated: public-site
              hosting / docs infrastructure (which never touches user code)
              and the product / future-hosted-control-plane subprocessors.
            </SectionHeading>

            <div className="subprocessor-list">
              <h3
                id="subprocessor-public-heading"
                className="web-section-heading"
              >
                Public-site hosting &amp; docs infrastructure
              </h3>
              <p
                className="web-note-muted-inset"
              >
                Vercel serves <code>www.ledgerful.dev</code> and processes
                visitor requests. Submitting the waitlist form sends your
                details through our server to Kit. These website services
                operate separately from local project analysis.
              </p>
              <ScrollableTable
                label="Public-site subprocessors, horizontally scrollable"
                variant="scroll"
              >
                <table
                  className="trust-table"
                  aria-labelledby="subprocessor-public-heading"
                >
                  <thead>
                    <tr>
                      <th scope="col">Subprocessor</th>
                      <th scope="col">Purpose</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {publicSiteInfra.map((sp) => (
                      <tr key={sp.name}>
                        <th scope="row">
                          <strong>{sp.name}</strong>
                        </th>
                        <td>{sp.purpose}</td>
                        <td>
                          <StatusPill maturity={sp.maturity} deployment={sp.deployment} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollableTable>
            </div>

            <div
              className="subprocessor-list u-space-top-32"
            >
              <h3
                id="subprocessor-product-heading"
                className="web-section-heading"
              >
                Product &amp; future-hosted control plane
              </h3>
              <p
                className="web-note-muted-inset"
              >
                Subprocessors scoped to the Ledgerful product runtime.
                &ldquo;Current&rdquo; rows handle data the user has explicitly chosen to
                send today; &ldquo;planned&rdquo; rows are reserved for a future hosted
                control plane and do not receive any data yet.
              </p>
              <ScrollableTable
                label="Product and future-hosted subprocessors, horizontally scrollable"
                variant="scroll"
              >
                <table
                  className="trust-table"
                  aria-labelledby="subprocessor-product-heading"
                >
                  <thead>
                    <tr>
                      <th scope="col">Subprocessor</th>
                      <th scope="col">Purpose</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {productSubprocessors.map((sp) => (
                      <tr key={sp.name}>
                        <th scope="row">
                          <strong>{sp.name}</strong>
                        </th>
                        <td>{sp.purpose}</td>
                        <td>
                          <StatusPill maturity={sp.maturity} deployment={sp.deployment} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollableTable>
            </div>

            <p
              className="web-note-muted-small-top-16"
            >
              Data deletion policies and data processing agreements will be
              defined when hosted mode launches. No subprocessor contract
              applies to local installs. Vercel is intentionally listed
              only under public-site infra; it does not process project data
              and is not part of the product / future-hosted subprocessor
              list.
            </p>
            <p
              className="web-note-muted-small-top-12"
            >
              <strong>Email capture is separate from telemetry.</strong> The /waitlist
              form sends your email address to Kit (listed above under public-site
              infrastructure) only to deliver product updates and changelog
              announcements. It is not the same as the opt-in usage telemetry documented in
              the telemetry section above, which sends aggregate command counts and
              platform metadata, never email addresses. Email capture requires its own
              double opt-in; telemetry requires its own explicit enable command.
            </p>
          </section>

          <section className="content-band">
            <SectionHeading title="Evaluate Ledgerful locally">
              The trust posture above is verifiable on your own machine.
              Install the CLI, run a scan, and inspect the local-first
              boundary.
            </SectionHeading>
            <div className="hero-actions">
              <Link className="button-primary" href="/install">
                Try Ledgerful locally
              </Link>
              <Link className="button-secondary" href="/editions">
                See editions and feature states
              </Link>
            </div>
          </section>
        </div>
      </div>
    </PageShell>
  );
}
