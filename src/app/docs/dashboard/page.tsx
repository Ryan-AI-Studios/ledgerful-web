import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { StatusPill } from "@/components/status-pill";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";
import { WindowBar } from "@/components/window-bar";

export const metadata: Metadata = {
  title: "Local dashboard",
  description: pageDescriptions.docsDashboard,
  alternates: { canonical: "/docs/dashboard" },
  openGraph: { url: "/docs/dashboard", images: [homeOgImage] },
  twitter: { images: [homeOgImage.url] },
};

export default function DocsDashboardPage() {
  return (
    <PageShell>
      {/* ── Hero ─────────────────────────────────────────────── */}
      <section className="page-hero compact">
        <Breadcrumbs name="Local dashboard" href="/docs/dashboard" />
        <h1>Inspect a change in the local dashboard.</h1>
        <StatusPill maturity="available" deployment="runs-locally" />
        <p>
          The dashboard is a web UI served from your machine by the Ledgerful
          CLI. The published program includes it, so there is nothing separate
          to install. A default source build leaves the dashboard out; see the{" "}
          <Link href="/install" className="inline-link">install page</Link>. You
          need a session token to open it.
        </p>
      </section>

      {/* ── Section 1: Start the daemon ──────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Start the dashboard server">
          From the root of a Git repository, run <code>ledgerful init</code> if
          you have not initialized Ledgerful there yet. Then start the dashboard:
        </SectionHeading>
        <div className="terminal-window">
          <div className="terminal-bar" aria-hidden="true"><span /><span /><span /></div>
          <pre><code>{`ledgerful web start --open`}</code></pre>
        </div>
        <p className="doc-caption">
          At <code>http://127.0.0.1:52001</code>, <code className="web-nowrap">--open</code> opens your
          browser and signs it in. The dashboard clears the one-use URL fragment
          as it signs in. The terminal prints the base URL, and the dashboard server writes
          the session token to a local file by default. Keep the foreground
          process running while you use the dashboard.
        </p>
      </section>

      <section className="content-band">
        <SectionHeading title="Sign in manually">
          To start without opening a browser, run <code>ledgerful web start</code>.
          Open the printed dashboard URL on the same machine. Read the token from
          the file path printed at startup and paste its value into the dashboard&apos;s{" "}
          <strong>Sign in</strong> prompt.
        </SectionHeading>
        <p className="u-space-top-16">
          For a background dashboard server, run <code>ledgerful web start --background</code>{" "}
          and use the printed URL and token file path to sign in the same way.
          Background startup does not perform the automatic handoff, even with{" "}
          <code className="web-nowrap">--open</code>.
        </p>
        <p className="u-space-top-16">
          If automatic sign-in fails, stop the foreground process with Ctrl+C,
          then run plain <code>ledgerful web start</code>. Use the file path it
          prints for the current token and sign in manually.
        </p>
        <div className="disclosure-notice u-space-top-24">
          <p>
            By default, the dashboard binds to <code>127.0.0.1:52001</code>.
            The browser keeps the bearer token in memory and attaches it to API
            requests in the <code>Authorization</code> header. The server&apos;s
            token file is separate from browser memory.
          </p>
        </div>
      </section>

      <section className="content-band">
        <SectionHeading title="Open Ledger">
          After signing in, close the welcome dialog if it opens. If the
          sidebar is hidden, use <strong>Toggle menu</strong> to open it.
          Select <strong>Ledger</strong> to see recorded changes.
        </SectionHeading>
      </section>

      {/* ── Section 3: Daemon management ─────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Managing the dashboard server">
          Check the server status or stop it with the following commands.
        </SectionHeading>
        <div className="terminal-window">
          <div className="terminal-bar">
            <span />
            <span />
            <span />
          </div>
          <pre>
            <code>
              {`# Check whether the dashboard server is running
ledgerful web status

# Stop the dashboard server
ledgerful web stop`}
            </code>
          </pre>
        </div>
      </section>

      {/* ── Section 4: Token security ─────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Token security">
          Treat the dashboard token like a password. Do not share it in bug
          reports, screenshots, recordings, or documentation.
        </SectionHeading>
        <div className="disclosure-notice">
          <p>
            By default, restarting the dashboard server generates a new token and writes
            it to a local file. For manual sign-in, you can run{" "}
            <code>ledgerful web start --print-token=true</code> to print the token
            in your terminal instead. Protect any file or terminal output that
            contains the token.
          </p>
          <p className="u-space-top-12">
            If a default-generated token is exposed, stop and restart the dashboard server.
            If you set <code>LEDGERFUL_WEB_TOKEN</code>, replace its value before
            restarting.
          </p>
        </div>
      </section>

      <section className="content-band" id="change-evidence">
        <SectionHeading title="Walk through revision-bound Change Evidence">
          For a short walkthrough of one commit from diff to signed record, read the{" "}
          <Link href="/docs/change-review" className="inline-link">
            change review worked example
          </Link>. The example on this page is a separate one. It uses three small Rust files
          and two commits. In
          a new PowerShell 7.4 or later session on Windows or Linux, start in a directory
          you own, using its real path. Put a published Ledgerful CLI on PATH.
          The fixture uses an isolated Git home and disables model network
          access. After you stop the dashboard with Ctrl+C, the script restores
          the original shell directory and environment.
        </SectionHeading>
        <div
          className="web-code-frame"
          role="region"
          aria-label="Change Evidence fixture commands"
          tabIndex={0}
        >
          <WindowBar />
          <pre className="web-code-surface"><code>{`& {
  $ErrorActionPreference = 'Stop'
  $PSNativeCommandUseErrorActionPreference = $true
  $originalDirectory = (Get-Location).Path
  $fixtureEnvironment = @(
    'HOME', 'USERPROFILE', 'XDG_CONFIG_HOME',
    'LEDGERFUL_CONFIG_HOME', 'LEDGERFUL_NO_NETWORK', 'LEDGERFUL_NON_INTERACTIVE',
    'GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL'
  )
  $fixtureEnvironment += Get-ChildItem Env: |
    Where-Object Name -Match '^(GIT_|LEDGERFUL_)' |
    Select-Object -ExpandProperty Name

  $savedEnvironment = [Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
  foreach ($name in $fixtureEnvironment) {
    $savedEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
  }
  try {
    foreach ($name in $savedEnvironment.Keys) {
      Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
    }
    $fixture = Join-Path $originalDirectory 'ledgerful-evidence-example'
    New-Item -ItemType Directory -Path "$fixture/repo", "$fixture/home", "$fixture/template" | Out-Null
    $env:HOME = "$fixture/home"
    $env:USERPROFILE = "$fixture/home"
    $env:LEDGERFUL_CONFIG_HOME = "$fixture/home/ledgerful-config"
    $env:LEDGERFUL_NO_NETWORK = '1'
    $env:LEDGERFUL_NON_INTERACTIVE = '1'
    $env:GIT_AUTHOR_NAME = 'Ledgerful Docs'
    $env:GIT_AUTHOR_EMAIL = 'docs@example.invalid'
    $env:GIT_COMMITTER_NAME = 'Ledgerful Docs'
    $env:GIT_COMMITTER_EMAIL = 'docs@example.invalid'
    Set-Location "$fixture/repo"
    git init --quiet -b main --object-format=sha1 "--template=$fixture/template"
    git config core.autocrlf false
    Set-Content .gitignore -Value '.ledgerful/', '.ignore'
    New-Item -ItemType Directory src | Out-Null
    Set-Content src/lib.rs 'mod rules; mod scan;'
    Set-Content src/rules.rs 'pub fn limit() -> u32 { 10 }'
    Set-Content src/scan.rs 'pub fn expected() -> u32 { crate::rules::limit() }'
    ledgerful init
    git add .gitignore src
    git -c gc.auto=0 -c maintenance.auto=false commit -qm 'Create the example'
    ledgerful index --full
    ledgerful baseline create parent --json
    ledgerful change-evidence attest-baseline parent --json

    Set-Content src/scan.rs 'pub fn expected() -> u32 { crate::rules::limit() + crate::rules::limit() }'
    git add src/scan.rs
    git -c gc.auto=0 -c maintenance.auto=false commit -qm 'Call the rule a second time'
    ledgerful index --full
    ledgerful change-evidence prepare parent --json
    ledgerful verify --scope fast --capture-change-evidence --dry-run --json
    ledgerful verify --scope full --capture-change-evidence --json 'git --version'
    ledgerful web start
  } finally {
    foreach ($name in $savedEnvironment.Keys) {
      if ($null -eq $savedEnvironment[$name]) {
        Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
      } else {
        Set-Item -LiteralPath "Env:$name" -Value $savedEnvironment[$name]
      }
    }
    Set-Location -LiteralPath $originalDirectory
  }
}`}</code></pre>
        </div>
        <p className="doc-caption">
          Open the URL printed by the dashboard server, read the token from the
          printed file path, and paste it into the <strong>Sign in</strong> prompt.
          In <strong>Change
          evidence</strong>, choose the child commit and the <code>parent</code>{" "}
          baseline. Look for <code>src/scan.rs</code> in the change, and the
          stronger observed dependency from that file to <code>src/rules.rs</code>{" "}
          in the comparison. The capture acknowledgements distinguish a{" "}
          <strong>dry-run</strong> attempt with suggested steps from an{" "}
          <strong>executed</strong> attempt with a run ID and the actual result
          of <code>git --version</code>. That command is a placeholder command.
          It does not verify the behavior of the Rust code.
        </p>
        <p className="doc-caption">
          Use a standalone repository with conventional project-local{" "}
          <code>.ledgerful</code> state and a clean checkout. The comparison
          binds full SHA-1 IDs for a child and its sole parent. Windows needs
          the native long path spelling. Linux needs a supported system Git
          configuration. A state override, linked worktree, checkout change,
          or unsupported index discovery can make evidence unavailable. An
          incomparable comparison cannot report a dependency regression
          verdict. A dry run establishes no command result. Reprepare after a
          relevant checkout or index change or after the observation expires.
        </p>
        <p>
          <Link href="/docs/dependency-baselines" className="inline-link">Review dependency checks</Link>
          {" · "}
          <Link href="/docs/golden-path" className="inline-link">Verify the separate signed export example</Link>
        </p>
      </section>

      {/* ── Doc nav ───────────────────────────────────────────── */}
      <section className="content-band">
        <div className="doc-nav">
          <Link href="/docs/cli">← CLI install</Link>
          <Link href="/docs/mcp">MCP setup →</Link>
        </div>
      </section>
    </PageShell>
  );
}
