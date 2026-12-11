import type { Metadata } from "next";
import Link from "next/link";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { StatusPill } from "@/components/status-pill";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";

export const metadata: Metadata = {
  title: { absolute: "Dashboard — Ledgerful Docs" },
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
        <p className="hero-kicker">Docs · Dashboard</p>
        <h1>Inspect a change in the local dashboard.</h1>
        <StatusPill maturity="available" deployment="runs-locally" />
        <p>
          The Ledgerful dashboard is a local web UI that runs on your machine. It ships with the
          Ledgerful CLI — there is nothing separate to install. It runs as a
          loopback daemon and requires an ephemeral session token to access.
        </p>
      </section>

      {/* ── Section 1: Start the daemon ──────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Start the daemon">
          Run <code>ledgerful web start</code> from inside a git repository root.
          The daemon binds exclusively to <code>127.0.0.1</code> and is not
          accessible from any other machine or network interface.
        </SectionHeading>
        <div className="terminal-window">
          <div className="terminal-bar">
            <span />
            <span />
            <span />
          </div>
          <pre>
            <code>
              {`# Start the dashboard and open it in your browser (recommended)
ledgerful web start --open

# Start without opening a browser (prints the tokenized URL to copy)
ledgerful web start

# Custom port, running in the background
ledgerful web start --port 3001 --background`}
            </code>
          </pre>
        </div>
        <p
          className="doc-caption"
        >
          With <code>--open</code>, the daemon launches your browser at the
          tokenized URL automatically. Without it, the daemon prints the
          dashboard URL including a session token — copy the full URL, including
          the <code>?token=</code> query parameter, and open it in your browser.
          Either way, the dashboard immediately captures the token in memory and
          strips it from the address bar.
        </p>
      </section>

      {/* ── Section 2: Access URL ─────────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Opening the dashboard">
          The URL printed at startup includes the session token. Open this URL
          in a browser on the same machine. The dashboard captures the token in
          memory, strips the query string with <code>history.replaceState</code>,
          and sends daemon API requests with an{" "}
          <code>Authorization: Bearer &lt;token&gt;</code> header. The dashboard
          will not load without a valid token.
        </SectionHeading>
        <div className="terminal-window">
          <div className="terminal-bar">
            <span />
            <span />
            <span />
          </div>
          <pre>
            <code>
              {`# Example output from ledgerful web start:
Ledgerful dashboard listening on http://127.0.0.1:52001
Open: http://127.0.0.1:52001/?token=<your-64-char-hex-token>`}
            </code>
          </pre>
        </div>
        <div className="disclosure-notice u-space-top-24">
          <p>
            <strong>Loopback only:</strong> The daemon binds exclusively to{" "}
            <code>http://127.0.0.1:52001</code>. CORS is restricted to{" "}
            <code>localhost</code> and <code>127.0.0.1</code> on any port.
            Cross-origin requests from remote or hosted domains are rejected.
            The dashboard is not a hosted service and is not accessible from
            other machines on your network.
          </p>
        </div>
      </section>

      {/* ── Section 3: Daemon management ─────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Daemon management">
          Check daemon status or stop it with the following commands.
        </SectionHeading>
        <div className="terminal-window">
          <div className="terminal-bar">
            <span />
            <span />
            <span />
          </div>
          <pre>
            <code>
              {`# Check whether the daemon is running and get its port
ledgerful web status

# Stop the daemon
ledgerful web stop`}
            </code>
          </pre>
        </div>
      </section>

      {/* ── Section 4: Token security ─────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Token security">
          Each daemon session uses a 256-bit cryptographically random token.
          Treat the token like a temporary password for the duration of the
          session.
        </SectionHeading>
        <div className="disclosure-notice">
          <p>
            <strong>Token entropy:</strong> Tokens are 256-bit values (32 bytes
            from OS entropy via <code>rand::thread_rng().fill_bytes</code>),
            hex-encoded to 64 characters. This makes loopback brute-force
            attacks infeasible.
          </p>
          <p className="u-space-top-12">
            <strong>Token lifetime:</strong> Tokens are per-session and are
            never persisted to disk by the daemon. Restarting the daemon
            generates a new token.
          </p>
          <p className="u-space-top-12">
            <strong>Token safety rules:</strong>
          </p>
          <ol className="doc-step-list u-space-top-10">
            <li>
              Do not paste the full dashboard URL — including the{" "}
              <code>?token=</code> parameter — into bug reports, screenshots,
              screencasts, or documentation examples.
            </li>
            <li>
              Do not store the token in environment variables, shell history, or
              scripts.
            </li>
            <li>
              If a token is accidentally exposed, stop and restart the daemon
              immediately to generate a new one.
            </li>
            <li>
              The token is validated with constant-time comparison on every
              request to prevent timing attacks.
            </li>
          </ol>
        </div>
      </section>

      <section className="content-band" id="change-evidence">
        <SectionHeading title="Walk through revision-bound Change Evidence">
          This public example uses three small Rust files and two commits. In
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
          Open the URL printed by the dashboard daemon. In <strong>Change
          evidence</strong>, choose the child commit and the <code>parent</code>{" "}
          baseline. Look for <code>src/scan.rs</code> in the change, and the
          stronger observed dependency from that file to <code>src/rules.rs</code>{" "}
          in the comparison. The capture acknowledgements distinguish a{" "}
          <strong>dry-run</strong> attempt with suggested steps from an{" "}
          <strong>executed</strong> attempt with a run ID and the actual result
          of <code>git --version</code>. That command is an example witness.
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
