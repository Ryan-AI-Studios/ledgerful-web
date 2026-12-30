import type { Metadata } from "next";
import Link from "next/link";
import { StatusPill } from "@/components/status-pill";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { ScrollableTable } from "@/components/scrollable-table";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";
import { launchTruth, wingetCatalogNote } from "@/lib/content/launch-facts";
import {
  BINSTALL_COMMAND,
  BREW_COMMAND,
  SCOOP_COMMANDS,
  SOURCE_INSTALL_COMMAND,
  SOURCE_TOOLCHAIN_SETUP,
  SOURCE_TOOLCHAIN_URL,
  WINGET_COMMAND,
} from "@/lib/content/install";

export const metadata: Metadata = {
  title: "Install the CLI and run a first scan",
  description: pageDescriptions.docsCli,
  alternates: { canonical: "/docs/cli" },
  openGraph: { url: "/docs/cli", images: [homeOgImage] },
  twitter: { images: [homeOgImage.url] },
};

export default function DocsCliPage() {
  const { release, repository } = launchTruth.facts;

  return (
    <PageShell>
      {/* ── Hero ─────────────────────────────────────────────── */}
      <section className="page-hero compact">
        <Breadcrumbs name="Install the CLI and run a first scan" href="/docs/cli" />
        <h1>Install and run Ledgerful.</h1>
        <StatusPill maturity="available" deployment="runs-locally" />
        <p>
          Install the <code>ledgerful</code> CLI with a package manager, from a{" "}
          {release.tag} release binary, or from source with Cargo.
        </p>
      </section>

      {/* ── Section 1: Prerequisites ─────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Prerequisites">
          Only a source build needs the Rust toolchain.
        </SectionHeading>
        <div className="disclosure-notice">
          <p>
            To build from source, install{" "}
            <a
              href="https://rustup.rs"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-link"
            >
              rustup<span className="sr-only"> (opens in new tab)</span>
            </a>{" "}
            and follow the{" "}
            <Link href="#cargo-source" className="inline-link">Cargo source-build steps</Link>
            .
          </p>
          <p className="u-space-top-12">
            <strong>Release binaries:</strong> {release.note} The{" "}
            <Link href="/docs/releases" className="inline-link">
              release verification page
            </Link>{" "}
            has checksums and provenance details.
          </p>
        </div>
      </section>

      {/* ── Section 2: Install ───────────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Install">
          A package manager is the quickest way in. Build from source if you
          want to change the code. More options are on the{" "}
          <Link href="/install" className="inline-link">
            install guide
          </Link>
          . {repository.note}
        </SectionHeading>
        <h3 className="doc-subhead">Homebrew (prebuilt)</h3>
        <div className="terminal-window">
          <div className="terminal-bar">
            <span />
            <span />
            <span />
          </div>
          <pre>
            <code>{BREW_COMMAND}</code>
          </pre>
        </div>
        <p className="doc-caption">
          Official tap formula for macOS (Apple Silicon and Intel) and
          Linuxbrew. Installs the prebuilt release binary.
        </p>
        <h3 className="doc-subhead">cargo binstall (prebuilt)</h3>
        <div className="terminal-window">
          <div className="terminal-bar">
            <span />
            <span />
            <span />
          </div>
          <pre>
            <code>{BINSTALL_COMMAND}</code>
          </pre>
        </div>
        <p className="doc-caption">
          Uses <code>[package.metadata.binstall]</code> to resolve the matching
          GitHub release archive when one exists. Requires{" "}
          <code>cargo-binstall</code>. May fall back to compiling from source if
          no prebuilt asset matches. No crates.io publish is used for
          distribution.
        </p>
        <h3 className="doc-subhead">Scoop (Windows, prebuilt)</h3>
        <div className="terminal-window">
          <div className="terminal-bar">
            <span />
            <span />
            <span />
          </div>
          <pre>
            <code>{SCOOP_COMMANDS.join("\n")}</code>
          </pre>
        </div>
        <p className="doc-caption">
          Official Scoop bucket for the portable Windows x86_64 zip. It takes
          its version and hash from the release&apos;s <code>.sha256</code> files.
        </p>
        <h3 className="doc-subhead">winget (Windows, community)</h3>
        <div className="terminal-window">
          <div className="terminal-bar">
            <span />
            <span />
            <span />
          </div>
          <pre>
            <code>{WINGET_COMMAND}</code>
          </pre>
        </div>
        <p className="doc-caption">
          {wingetCatalogNote}
        </p>
        <h3 className="doc-subhead" id="cargo-source">Cargo (source)</h3>
        <p className="doc-caption">
          Replace <code>VERSION</code> on both lines with the Rust version in{" "}
          <a
            href={SOURCE_TOOLCHAIN_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-link"
          >
            Ledgerful&apos;s toolchain file<span className="sr-only"> (opens in new tab)</span>
          </a>
          .
        </p>
        <div className="terminal-window">
          <div className="terminal-bar">
            <span />
            <span />
            <span />
          </div>
          <pre>
            <code>{SOURCE_TOOLCHAIN_SETUP}{"\n"}{SOURCE_INSTALL_COMMAND}</code>
          </pre>
        </div>
        <p className="doc-caption">
          The first build takes several minutes. With the default Cargo
          configuration, the binary goes in <code>~/.cargo/bin</code>. Make sure{" "}
          <code>~/.cargo/bin</code> is on your <code>PATH</code>.
        </p>
      </section>

      {/* ── Section 3: Verify install ─────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Verify the install">
          Confirm the binary is reachable and print the version string.
        </SectionHeading>
        <div className="terminal-window">
          <div className="terminal-bar">
            <span />
            <span />
            <span />
          </div>
          <pre>
            <code>{`ledgerful --version`}</code>
          </pre>
        </div>
        <p
          className="doc-caption"
        >
          If the command is not found, check that <code>~/.cargo/bin</code> is
          on your <code>PATH</code> and that the Cargo install completed without
          errors.
        </p>
      </section>

      {/* ── Section 4: First commands ─────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="First commands">
          Run these commands from inside a git repository root to confirm the
          engine is working.
        </SectionHeading>
        <div className="terminal-window">
          <div className="terminal-bar">
            <span />
            <span />
            <span />
          </div>
          <pre>
            <code>
              {`# Set up Ledgerful in this repository (once)
ledgerful init

# Health report: environment, tools, paths, model backend, native graph, index health, optional accelerators
ledgerful doctor

# List the files changed compared with main
ledgerful scan --base-ref main

# Report the risk of those changes as JSON
ledgerful scan --base-ref main --impact --json

# Risk, callers and suggested tests for your current change, for a reviewer or an agent
ledgerful change-context

# See how often changes are recorded and which files change most
ledgerful audit

# List the files that change most
ledgerful hotspots

# Start the local dashboard daemon
ledgerful web start

# Search the indexed repository for a name
ledgerful search <name>`}
            </code>
          </pre>
        </div>
        <p className="doc-caption">
          <code>ledgerful doctor</code> prints a local environment and dependency
          health report. It covers the environment, tools, paths, model backend,
          native graph, index health, and optional accelerators. It prints local
          paths such as the current path, work root, and state directory, so
          check the output before you share it. It warns when no signing key is
          pinned and about the minimum signature version. It does not check the
          dashboard server, the integrity of the ledger, or the signatures in
          it. <code>ledgerful verify --signatures</code> checks the signatures.
        </p>
        <p className="doc-caption">
          The <Link href="/docs/search" className="inline-link">code search guide</Link>{" "}
          covers patterns, word search, and recorded decisions.
        </p>
      </section>

      {/* ── Section 5: Platform notes ─────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Platform notes">
          Ledgerful runs on Linux, macOS, and Windows. A few things differ by
          platform.
        </SectionHeading>
        <ScrollableTable
          label="Platform-specific behavior, horizontally scrollable"
          variant="wrapper"
        >
          <table className="trust-table" aria-label="Platform-specific behavior">
            <thead>
              <tr>
                <th scope="col">Platform</th>
                <th scope="col">Notes</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Linux / macOS</th>
                <td>
                  <code>~/.cargo/bin</code> on PATH. Key storage at{" "}
                  <code className="web-nowrap">~/.ledgerful/keys/</code>. Shell: bash or zsh.
                </td>
              </tr>
              <tr>
                <th scope="row">Windows</th>
                <td>
                  <code>%USERPROFILE%\.cargo\bin</code> on PATH. Key storage at{" "}
                  <code>%USERPROFILE%\.ledgerful\keys\</code>. Use PowerShell
                  or Git Bash.
                </td>
              </tr>
            </tbody>
          </table>
        </ScrollableTable>
        <div className="disclosure-notice u-space-top-24">
          <strong>No OS code signing yet.</strong> Windows has no Authenticode
          signature (SmartScreen may prompt on first run) and macOS binaries are
          not notarized (Gatekeeper may block them). This applies to downloaded
          release binaries and source builds. Signing is planned.
        </div>
      </section>

      {/* ── Doc nav ───────────────────────────────────────────── */}
      <section className="content-band">
        <p>
          Before merging a change,{" "}
          <Link href="/docs/dependency-baselines" className="inline-link">
            compare an indexed dependency baseline and check architecture boundaries
          </Link>.
        </p>
        <div className="doc-nav">
          <Link href="/docs">← All docs</Link>
          <Link href="/docs/dashboard">Dashboard →</Link>
        </div>
      </section>
    </PageShell>
  );
}
