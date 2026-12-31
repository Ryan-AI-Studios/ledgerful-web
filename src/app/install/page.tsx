import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { InstallCommand } from "@/components/install-command";
import { ChannelCommandCopy } from "@/components/channel-command-copy";
import { StatusPill } from "@/components/status-pill";
import { WindowBar } from "@/components/window-bar";
import {
  BINSTALL_COMMAND,
  BREW_COMMAND,
  QUARANTINE_BYPASS,
  WINGET_COMMAND,
  SOURCE_TOOLCHAIN_SETUP,
  SOURCE_TOOLCHAIN_URL,
  packageChannels,
  scriptChannels,
  type InstallChannel,
} from "@/lib/content/install";
import { capturedEvidence, captureDate, captureReceiptUrl, captureRunUrl, captureTag } from "@/components/captured-evidence";
import { launchTruth, linuxGlibcMinimum, wingetCatalogNote } from "@/lib/content/launch-facts";
import { pageDescriptions } from "@/lib/content/navigation";

export const metadata: Metadata = {
  title: "Install on macOS, Linux and Windows",
  description: pageDescriptions.install,
  alternates: { canonical: "/install" },
  openGraph: {
    url: "/install",
    images: [
      {
        url: "/og/install.png",
        width: 1200,
        height: 630,
        alt: "Install on macOS, Linux and Windows. Ledgerful v0.2.28 with a Hotspots dashboard risk table and a Ledgerful doctor command showing its first result line for a sample invoice-service repo.",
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
      aria-label={`${panel.description}: ${panel.command}`}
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
          Not yet installable through this package manager. The command will
          appear when the channel is live.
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
    installPath: "$HOME/.cargo/bin/ledgerful (cargo) or $(brew --prefix)/bin/ledgerful",
    keyPath: "$HOME/.ledgerful/keys/",
    note: "",
  },
  {
    platform: "macOS",
    shell: "zsh (default)",
    recommended: BREW_COMMAND,
    recommendedLabel: "Homebrew",
    altCommand: BINSTALL_COMMAND,
    installPath: "$(brew --prefix)/bin/ledgerful or $HOME/.cargo/bin/ledgerful",
    keyPath: "$HOME/.ledgerful/keys/",
    note: "Apple Silicon and Intel are both supported.",
  },
  {
    platform: "Windows",
    shell: "PowerShell / Git Bash",
    recommended: WINGET_COMMAND,
    recommendedLabel: "winget",
    altCommand: BINSTALL_COMMAND,
    installPath: "winget package folder or %USERPROFILE%\\.cargo\\bin\\ledgerful.exe",
    keyPath: "%USERPROFILE%\\.ledgerful\\keys\\",
    note: wingetCatalogNote,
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
      <section className="page-hero compact install-hero">
        <p className="hero-kicker">Install</p>
        <h1>Install Ledgerful locally</h1>
        <p className="install-hero-lead">
          {launchTruth.facts.release.tag} for macOS, Linux and Windows, with no
          account needed. A package manager is the quickest way in. Build from
          source if you want to change the code. On Linux, the prebuilt program
          needs{" "}
          <a href="#package-managers" className="inline-link">
            x86_64 and glibc {linuxGlibcMinimum} or newer
          </a>
          .
        </p>
        <div className="install-hero-meta">
          <span className="status-pill status-available">Available</span>
          <span className="status-pill status-runs-locally">Runs locally</span>
        </div>
        <div className="install-hero-command">
          <InstallCommand />
        </div>
        <p className="install-hero-result">
          Either command puts <code>ledgerful</code> on your PATH.
        </p>
        <div className="hero-actions">
          <Link className="button-secondary" href="/demo">
            See it without installing
          </Link>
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
          Pick the one you already use.
        </SectionHeading>
        <p>
          On Linux, the prebuilt program needs an x86_64 computer and glibc{" "}
          {linuxGlibcMinimum} or newer, such as Ubuntu 22.04 or Debian 12. Run{" "}
          <code>ldd --version</code> to see your version. If your system is
          older, or does not use glibc (such as Alpine),{" "}
          <a href="#build-from-source" className="inline-link">
            build from source
          </a>
          .
        </p>
        <div className="install-channel-grid">
          {packageChannels.filter((channel) => channel.id !== "cargo-source").map((channel) => (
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
            and the GitHub Actions OIDC issuer. A missing archive or failed
            verification stops the install. To check an archive by hand, see the{" "}
            <Link href="/docs/releases" className="inline-link">
              release checksum instructions
            </Link>
            .
          </p>
          <div className="install-channel-grid install-channel-grid--scripts">
            {scriptChannels.map((channel) => (
              <ChannelCard key={channel.id} channel={channel} />
            ))}
          </div>
        </div>

        <div className="install-script-block">
          <h3 id="build-from-source">Build from source</h3>
          <p>
            Install{" "}
            <a
              href="https://rustup.rs"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-link"
            >
              rustup<span className="sr-only"> (opens in new tab)</span>
            </a>{" "}
            and run <code>{SOURCE_TOOLCHAIN_SETUP}</code>. Replace{" "}
            <code>VERSION</code> in both commands with the Rust version in{" "}
            <a
              href={SOURCE_TOOLCHAIN_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-link"
            >
              Ledgerful&apos;s toolchain file<span className="sr-only"> (opens in new tab)</span>
            </a>
            . More detail is in the{" "}
            <Link href="/docs/cli#cargo-source" className="inline-link">
              Cargo source-install instructions
            </Link>
            .
          </p>
          <div className="install-channel-grid install-channel-grid--scripts">
            {packageChannels.filter((channel) => channel.id === "cargo-source").map((channel) => (
              <ChannelCard key={channel.id} channel={channel} />
            ))}
          </div>
        </div>

        <div className="disclosure-notice u-space-top-20">
          <strong>No OS code signing yet.</strong> The Windows binary has no
          Authenticode signature, so SmartScreen may prompt on first run. The
          macOS binaries are not codesigned or notarized. Homebrew installs
          usually avoid browser quarantine, but if macOS says the developer
          cannot be verified, clear the flag:
          <CodeBlock caption="macOS · quarantine bypass">{QUARANTINE_BYPASS}</CodeBlock>
          Signing is planned.
        </div>
      </section>

      {/* ── OS tabs ─────────────────────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Choose your platform">
          The recommended installer, where the binary lands and the first
          commands to run.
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
                      <code>ledgerful scan</code>
                    </dd>
                  </div>
                </dl>
                {os.note ? <p className="os-panel-note">{os.note}</p> : null}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Numbered install procedure ──────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Install in five steps">
          From install to reading your first result.
        </SectionHeading>

        {/* Step 1: Install CLI */}
        <div className="step-block">
          <div className="step-head">
            <span className="step-index">01 · INSTALL CLI</span>
            <h2>Install the binary.</h2>
          </div>
          <div className="step-body">
            <p>
              Use any of the options above. Open a new shell if{" "}
              <code>ledgerful</code> is not found.
            </p>
          </div>
        </div>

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
              <div className="terminal-window">
                <WindowBar />
                <pre className="terminal-output" role="region" aria-label={`Output of ${capturedEvidence.version.command}`} tabIndex={0}>
                  <code>{capturedEvidence.version.lines.join("\n")}</code>
                </pre>
              </div>
            </div>
            <div className="expected-output-sample">
              <p className="expected-output-command">{capturedEvidence.verifyHealth.command}</p>
              <div className="terminal-window">
                <WindowBar />
                <pre className="terminal-output" role="region" aria-label={`Output of ${capturedEvidence.verifyHealth.command}`} tabIndex={0}>
                  <code>{capturedEvidence.verifyHealth.lines.join("\n")}</code>
                </pre>
              </div>
            </div>
          </div>
          <p className="expected-output-extra">
            <code>ledgerful doctor</code> reports the environment and index
            health. Captured on {captureDate}:{" "}
            <a href={captureReceiptUrl} className="inline-link">capture receipt</a>,{" "}
            <a href={captureRunUrl} className="inline-link">hosted capture run</a>.
          </p>
          <DoctorResultsPreview />
        </ExpectedOutput>

        {/* Step 3: Scan a repo */}
        <div className="step-block">
          <div className="step-head">
            <span className="step-index">03 · SCAN A REPO</span>
            <h2>Run your first scan on a Git repository.</h2>
          </div>
          <div className="step-body">
            <p>
              From a Git repository root, run <code>ledgerful init</code> once,
              then scan. <code>ledgerful scan</code> lists the files you changed.
              With <code className="web-nowrap">--impact</code> it also reports the risk and the code
              that calls what you changed. Add <code className="web-nowrap">--json</code> for output a
              script can read. No source is uploaded by default.
            </p>
          </div>
        </div>
        <CodeBlock caption="scan · first pass">
          {`ledgerful init
ledgerful scan --impact`}
        </CodeBlock>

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
            The browser opens, signs in and shows Project Health and Recent
            Changes for the scanned repo. For manual sign-in,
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
        <h2>Next steps</h2>
        <div className="hero-actions">
          <Link href="/docs/golden-path" className="button-primary">
            Run the demo and check the evidence <ArrowRight size={18} aria-hidden="true" />
          </Link>
          <Link href="/docs/cli" className="button-secondary">
            CLI docs
          </Link>
          <Link href="/docs/dashboard" className="button-secondary">
            Dashboard guide
          </Link>
        </div>
      </section>
    </PageShell>
  );
}
