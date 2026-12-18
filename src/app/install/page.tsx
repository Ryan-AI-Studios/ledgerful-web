import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { InstallCommand } from "@/components/install-command";
import { ChannelCommandCopy } from "@/components/channel-command-copy";
import { StatusPill } from "@/components/status-pill";
import {
  BINSTALL_COMMAND,
  BREW_COMMAND,
  QUARANTINE_BYPASS,
  SCOOP_COMMANDS,
  SOURCE_TOOLCHAIN_SETUP,
  SOURCE_TOOLCHAIN_URL,
  packageChannels,
  scriptChannels,
  type InstallChannel,
} from "@/lib/content/install";
import { capturedEvidence, captureDate, captureReceiptUrl, captureRunUrl, captureTag } from "@/components/captured-evidence";
import { launchTruth, wingetCatalogNote } from "@/lib/content/launch-facts";
import { pageDescriptions } from "@/lib/content/navigation";

export const metadata: Metadata = {
  title: { absolute: "Install the Ledgerful CLI" },
  description: pageDescriptions.install,
  alternates: { canonical: "/install" },
  openGraph: {
    url: "/install",
    images: [
      {
        url: "/og/install.png",
        width: 1200,
        height: 630,
        alt: "Install the Ledgerful CLI. Ledgerful v0.2.25 with a Hotspots dashboard risk table and a Ledgerful doctor command showing its first result line for a sample invoice-service repo.",
      },
    ],
  },
  twitter: {
    images: ["/og/install.png"],
  },
};

function CodeBlock({ children, caption }: { children: string; caption?: string }) {
  return (
    <div className="terminal-window annotated">
      <div className="terminal-bar" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <pre>
        <code>{children}</code>
      </pre>
      {caption ? (
        <div className="terminal-annotation">
          <span className="terminal-caption">{caption}</span>
        </div>
      ) : null}
    </div>
  );
}

function DoctorResultsPreview() {
  const panel = capturedEvidence.doctor;
  return (
    <div
      className="terminal-window annotated"
      aria-label={`${panel.description} — ${panel.command}`}
    >
      <div className="terminal-bar" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <pre>
        {panel.lines.map((line, i) => (
          <code key={`doctor-${i}`}>{line}</code>
        ))}
      </pre>
      <div className="terminal-annotation">
        <span className="terminal-caption">
          Selected health summary and Index Health block
        </span>
        <span className="terminal-meta">{panel.command}</span>
      </div>
    </div>
  );
}

function ExpectedOutput({
  caption,
  children,
}: {
  caption: string;
  children: React.ReactNode;
}) {
  return (
    <div className="expected-output">
      <span className="expected-output-caption">
        <CheckCircle2 size={14} aria-hidden="true" />
        {caption}
      </span>
      <div className="expected-output-body">{children}</div>
    </div>
  );
}

function ChannelCard({ channel }: { channel: InstallChannel }) {
  const maturity = channel.status === "available" ? "available" : "planned";
  const commandBlock =
    channel.status === "available" && channel.commands.length > 0
      ? channel.commands.join("\n")
      : null;

  return (
    <article
      className="install-channel-card"
      data-channel={channel.id}
      data-status={channel.status}
    >
      <header className="install-channel-head">
        <div>
          <h3>{channel.name}</h3>
          <p className="install-channel-scope">{channel.scope}</p>
        </div>
        <StatusPill maturity={maturity} />
      </header>
      <p className="install-channel-summary">{channel.summary}</p>
      {channel.prereq ? (
        <p className="install-channel-prereq">
          Prerequisite:{" "}
          {channel.prereqHref ? (
            <a className="inline-link" href={channel.prereqHref} target="_blank" rel="noopener noreferrer">
              {channel.prereq}<span className="sr-only"> (opens in new tab)</span>
            </a>
          ) : (
            channel.prereq
          )}
        </p>
      ) : null}
      {commandBlock ? (
        <>
          <CodeBlock caption={`${channel.name} · install`}>{commandBlock}</CodeBlock>
          <ChannelCommandCopy command={commandBlock} channelName={channel.name} />
        </>
      ) : (
        <p className="install-channel-coming" role="status">
          Install command ships when this channel is live — not yet installable
          via this package manager.
        </p>
      )}
      {channel.notes ? (
        <p className="install-channel-notes">{channel.notes}</p>
      ) : null}
    </article>
  );
}

const platformRows = [
  {
    platform: "Linux",
    shell: "bash / zsh",
    recommended: BREW_COMMAND,
    recommendedLabel: "Homebrew (Linuxbrew) or cargo binstall",
    altCommand: BINSTALL_COMMAND,
    installPath: "$HOME/.cargo/bin/ledgerful (cargo) or brew prefix",
    keyPath: "$HOME/.ledgerful/keys/",
    note: "Prefer brew or cargo binstall for a prebuilt binary; use the source cargo install when you need a custom feature build.",
  },
  {
    platform: "macOS",
    shell: "zsh (default)",
    recommended: BREW_COMMAND,
    recommendedLabel: "Homebrew",
    altCommand: BINSTALL_COMMAND,
    installPath: "brew prefix or $HOME/.cargo/bin/ledgerful",
    keyPath: "$HOME/.ledgerful/keys/",
    note: "Apple Silicon and Intel are both supported. If Gatekeeper blocks a downloaded binary, use the quarantine bypass in the Homebrew card notes.",
  },
  {
    platform: "Windows",
    shell: "PowerShell / Git Bash",
    recommended: SCOOP_COMMANDS.join("\n"),
    recommendedLabel: "Scoop (portable zip)",
    altCommand: BINSTALL_COMMAND,
    installPath: "Scoop shims or %USERPROFILE%\\.cargo\\bin\\ledgerful.exe",
    keyPath: "%USERPROFILE%\\.ledgerful\\keys\\",
    note: `Authenticode signing is unavailable. SmartScreen may prompt on first run. For a prebuilt Windows binary, use Scoop or winget. ${wingetCatalogNote}`,
  },
];

const osTabs = platformRows.map((row) => ({
  id: row.platform.toLowerCase(),
  label: row.platform,
  ...row,
}));

export default function InstallPage() {
  const { repository } = launchTruth.facts;

  return (
    <PageShell>
      {/* ── Compact install-guide hero ─────────────────────── */}
      <section className="page-hero install-hero">
        <p className="hero-kicker">Install</p>
        <h1>Install Ledgerful locally</h1>
        <p className="install-hero-lead">
          {launchTruth.facts.release.tag} · macOS, Linux, Windows · package managers and prebuilt binaries
          · no hosted account required.
        </p>
        <div className="install-hero-meta">
          <span className="status-pill status-available">Available</span>
          <span className="status-pill status-runs-locally">Runs locally</span>
          <span className="install-hero-prereq">
            To build from source, use{" "}
            <a
              href="https://rustup.rs"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-link"
            >
              rustup<span className="sr-only"> (opens in new tab)</span>
            </a>
            . Run <code>{SOURCE_TOOLCHAIN_SETUP}</code> first. Replace{" "}
            <code>VERSION</code> in each command with the Rust version in{" "}
            <a
              href={SOURCE_TOOLCHAIN_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-link"
            >
              Ledgerful&apos;s toolchain file<span className="sr-only"> (opens in new tab)</span>
            </a>
            .
          </span>
        </div>
        <div className="install-hero-command">
          <InstallCommand />
        </div>
        <p className="install-hero-result">
          Expected result: a <code>ledgerful</code> binary on your PATH, ready to
          scan repos and start the local dashboard.
        </p>
        <div className="hero-actions">
          <Link className="button-secondary" href="/architecture">
            See the architecture
          </Link>
          {repository.anonymousAccess ? (
            <a
              className="button-secondary"
              href={repository.href}
              rel="noopener noreferrer"
              target="_blank"
            >
              View source repository{" "}
              <ArrowRight size={18} aria-hidden="true" />
            </a>
          ) : (
            <span className="button-secondary" aria-disabled="true">
              Repository access required
            </span>
          )}
        </div>
      </section>

      {/* ── Package managers (0051 DoD-5) ───────────────────── */}
      <section
        className="content-band"
        id="package-managers"
        aria-label="Package managers and prebuilt installs"
      >
        <SectionHeading title="Package managers and prebuilt installs">
          These package managers install a real release binary, or you can use
          a source build. Only verified public packages show install commands,
          so every listed command points to a real package.
        </SectionHeading>
        <div className="install-channel-grid">
          {packageChannels.map((channel) => (
            <ChannelCard key={channel.id} channel={channel} />
          ))}
        </div>

        <div className="install-script-block">
          <h3 id="one-line-installers">One-line release installers</h3>
          <p>
            Get Cosign through a trusted package manager or follow the{" "}
            <a
              href="https://docs.sigstore.dev/cosign/system_config/installation/"
              className="inline-link"
            >
              Sigstore installation guide
            </a>
            . Before extraction, both scripts verify the archive’s Sigstore
            bundle against the Ledgerful release workflow for the selected tag
            and the GitHub Actions OIDC issuer. See the{" "}
            <Link href="/docs/releases" className="inline-link">
              release checksum instructions
            </Link>{" "}
            for a manual SHA-256 check. A missing archive or failed verification
            stops the direct install. To build from source, follow the{" "}
            <Link href="/docs/cli#cargo-source" className="inline-link">
              Cargo source-install instructions
            </Link>
            .
          </p>
          <div className="install-channel-grid install-channel-grid--scripts">
            {scriptChannels.map((channel) => (
              <ChannelCard key={channel.id} channel={channel} />
            ))}
          </div>
        </div>

        <div className="disclosure-notice u-space-top-20">
          <strong>macOS Gatekeeper (interim):</strong> release macOS binaries are
          not yet Apple-codesigned or notarized. If a downloaded binary reports
          “developer cannot be verified”:
          <CodeBlock caption="macOS · quarantine bypass (interim)">{QUARANTINE_BYPASS}</CodeBlock>
          The durable fix is codesign + notarize in the engine release pipeline.
        </div>
      </section>

      {/* ── OS tabs ─────────────────────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Choose your platform">
          Pick a tab for the recommended prebuilt path, binary location, and first
          scan. Source install still works on every OS when you need a custom build.
        </SectionHeading>
        <div
          className="os-tabs"
          role="radiogroup"
          aria-label="Install instructions by operating system"
        >
          {osTabs.map((os, i) => (
            <span key={os.id} className="os-tab">
              <input
                type="radio"
                name="os-tab"
                id={`os-tab-${os.id}`}
                className="os-tab-input"
                defaultChecked={i === 0}
                aria-labelledby={`os-tab-label-${os.id}`}
              />
              <label
                className="os-tab-label"
                htmlFor={`os-tab-${os.id}`}
                id={`os-tab-label-${os.id}`}
              >
                {os.label}
              </label>
            </span>
          ))}
          <div className="os-panels">
            {osTabs.map((os) => (
              <div
                key={os.id}
                className="os-panel"
                id={`os-panel-${os.id}`}
                aria-labelledby={`os-tab-label-${os.id}`}
              >
                <dl className="os-panel-grid">
                  <div>
                    <dt>Recommended installer</dt>
                    <dd>
                      <p className="os-panel-rec-label">{os.recommendedLabel}</p>
                      <CodeBlock caption={`${os.label} · recommended`}>
                        {os.recommended}
                      </CodeBlock>
                      <p className="os-panel-alt">
                        Alternative: <code>{os.altCommand}</code>
                      </p>
                    </dd>
                  </div>
                  <div>
                    <dt>Binary path</dt>
                    <dd>
                      <code>{os.installPath}</code>
                    </dd>
                  </div>
                  <div>
                    <dt>Verify command</dt>
                    <dd>
                      <code>ledgerful --version</code>
                    </dd>
                  </div>
                  <div>
                    <dt>First scan command</dt>
                    <dd>
                      <code>ledgerful scan --summary</code>
                    </dd>
                  </div>
                </dl>
                <p className="os-panel-note">{os.note}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Numbered install procedure ──────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Install in five steps">
          From a package manager or source build to your first repo review.
        </SectionHeading>

        {/* Step 1: Install CLI */}
        <div className="step-block">
          <div className="step-head">
            <span className="step-index">01 · INSTALL CLI</span>
            <h2>Pick a package manager or installer and install the binary.</h2>
          </div>
          <div className="step-body">
            <p>
              Prefer a package manager or prebuilt path when you want a release
              binary without a full workspace compile. For a source build, use
              the{" "}
              <Link href="/docs/cli#cargo-source" className="inline-link">
                Cargo instructions for the pinned Rust toolchain
              </Link>
              .
            </p>
          </div>
        </div>
        <CodeBlock caption="install · Homebrew (prebuilt) · recommended on macOS/Linux">
          {BREW_COMMAND}
        </CodeBlock>
        <CodeBlock caption="install · Scoop (prebuilt) · Windows">
          {SCOOP_COMMANDS.join("\n")}
        </CodeBlock>
        <CodeBlock caption="install · cargo binstall · any platform with cargo-binstall">
          {BINSTALL_COMMAND}
        </CodeBlock>
        <ExpectedOutput caption="Expected result">
          <p>
            The installer places a <code>ledgerful</code> binary on your{" "}
            <code>PATH</code> (Homebrew prefix, cargo bin dir, or the one-line
            installer&apos;s install location). Open a new shell if the command
            is not found immediately.
          </p>
        </ExpectedOutput>

        {/* Step 2: Verify binary */}
        <div className="step-block">
          <div className="step-head">
            <span className="step-index">02 · VERIFY BINARY</span>
            <h2>Confirm the binary is reachable and healthy.</h2>
          </div>
          <div className="step-body">
            <p>
              Print the version to confirm the CLI is on your path. The health
              check reports the verification environment and ledger status.
            </p>
          </div>
        </div>
        <CodeBlock caption="verify · version string and dependency health">
          {`ledgerful --version
ledgerful verify --health --json`}
        </CodeBlock>
        <ExpectedOutput caption={`Sample output from ${captureTag} on Linux · sample invoice-service repo`}>
          <div className="expected-output-grid">
            <div className="expected-output-sample">
              <p className="expected-output-command">{capturedEvidence.version.command}</p>
              <pre>
                <code>{capturedEvidence.version.lines.join("\n")}</code>
              </pre>
            </div>
            <div className="expected-output-sample">
              <p className="expected-output-command">{capturedEvidence.verifyHealth.command}</p>
              <pre>
                <code>{capturedEvidence.verifyHealth.lines.join("\n")}</code>
              </pre>
            </div>
          </div>
          <p className="expected-output-extra">
            <code>ledgerful doctor</code> reports the environment and index
            health. These results are from the sample invoice-service
            repo captured on {captureDate}. Read the{" "}
            <a href={captureReceiptUrl} className="inline-link">capture receipt</a>{" "}
            or open the{" "}
            <a href={captureRunUrl} className="inline-link">hosted capture run</a>.
          </p>
          <DoctorResultsPreview />
        </ExpectedOutput>

        {/* Step 3: Scan a repo */}
        <div className="step-block">
          <div className="step-head">
            <span className="step-index">03 · SCAN A REPO</span>
            <h2>Run a one-line summary on a git repository.</h2>
          </div>
          <div className="step-body">
            <p>
              From a Git repository root, run <code>ledgerful init</code> if
              you have not initialized Ledgerful there yet. The scan reads the
              working tree and produces a compact per-file risk summary. No
              source is uploaded by default.
            </p>
          </div>
        </div>
        <CodeBlock caption="scan · first pass">
          {`ledgerful init
ledgerful scan --summary`}
        </CodeBlock>
        <ExpectedOutput caption="Expected result">
          <p>
            A one-line-per-file summary showing change category, risk state, and
            impacted paths for the working tree. For a deeper report, add{" "}
            <code>--impact</code> or <code>--json</code>.
          </p>
        </ExpectedOutput>

        {/* Step 4: Launch dashboard */}
        <div className="step-block">
          <div className="step-head">
            <span className="step-index">04 · LAUNCH DASHBOARD</span>
            <h2>Start the local dashboard.</h2>
          </div>
          <div className="step-body">
            <p>
              By default, the dashboard listens at <code>127.0.0.1:52001</code>{" "}
              and uses a session token.
            </p>
          </div>
        </div>
        <CodeBlock caption="dashboard · local loopback">
          {`ledgerful web start --open`}
        </CodeBlock>
        <ExpectedOutput caption="Expected result">
          <p>
            The browser opens and signs in to the default local dashboard at{" "}
            <code>http://127.0.0.1:52001</code>. The dashboard shows Project
            Health and Recent Changes for the scanned repo. For manual sign-in,
            background startup, or recovery, see the{" "}
            <Link href="/docs/dashboard" className="inline-link">dashboard guide</Link>.
          </p>
        </ExpectedOutput>

        {/* Step 5: Review result */}
        <div className="step-block">
          <div className="step-head">
            <span className="step-index">05 · REVIEW RESULT</span>
            <h2>Read the dashboard or export evidence.</h2>
          </div>
          <div className="step-body">
            <p>
              Review per-file risk state, recent changes, and impact reports. For
              compliance workflows, export a signed SOC 2-style evidence ZIP from
              the dashboard or run{" "}
              <code>ledgerful export evidence --profile soc2</code>. See the{" "}
              <Link href="/docs/compliance" className="inline-link">
                compliance export docs
              </Link>{" "}
              for the full walkthrough.
            </p>
          </div>
        </div>
      </section>

      {/* ── End CTA ─────────────────────────────────────────── */}
      <section className="content-band install-end-cta">
        <h2>
          Run your first scan: <code>ledgerful scan</code>
        </h2>
        <p>
          Once the binary is installed, pick a repo and run a summary scan. The
          local dashboard and evidence export are one command away.
        </p>
        <div className="hero-actions">
          <Link href="/docs/golden-path" className="button-primary">
            Golden path proof <ArrowRight size={18} aria-hidden="true" />
          </Link>
          <Link href="/docs/cli" className="button-secondary">
            CLI docs
          </Link>
          <Link href="/docs/dashboard" className="button-secondary">
            Dashboard guide
          </Link>
        </div>
        <div className="disclosure-notice u-space-top-20">
          <strong>OS code signing status:</strong> Windows Authenticode and
          macOS Developer ID / Gatekeeper notarization are not yet implemented.
          Source-built or downloaded binaries may trigger OS security prompts on
          first launch. OS code signing is a planned enhancement for a future
          release.
        </div>
      </section>
    </PageShell>
  );
}
