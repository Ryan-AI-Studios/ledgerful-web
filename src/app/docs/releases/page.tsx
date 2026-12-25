import type { Metadata } from "next";
import Link from "next/link";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { StatusPill } from "@/components/status-pill";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";
import { launchTruth } from "@/lib/content/launch-facts";

export const metadata: Metadata = {
  title: { absolute: "Release Verification — Ledgerful Docs" },
  description: pageDescriptions.docsReleases,
  alternates: { canonical: "/docs/releases" },
  openGraph: { url: "/docs/releases", images: [homeOgImage] },
  twitter: { images: [homeOgImage.url] },
};

export default function DocsReleasesPage() {
  const { release } = launchTruth.facts;
  return (
    <PageShell>
      {/* ── Hero ─────────────────────────────────────────────── */}
      <section className="page-hero compact">
        <p className="hero-kicker">Docs · Releases</p>
        <h1>Release verification.</h1>
        <StatusPill maturity="available" deployment="runs-locally" />
        <p>
          The release workflow requires SHA-256 checksums alongside every binary
          archive. {release.value}.
        </p>
      </section>

      {/* ── Section 1: Release status ─────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Release artifact status">
          {release.value}. Download URLs are live on the {release.tag} GitHub
          Release page.
        </SectionHeading>
        <div className="disclosure-notice">
          <p>
            <strong>Release artifacts available:</strong> {release.note} The
            verification process documented below is actionable for the{" "}
            {release.tag} release.
          </p>
          <p className="u-space-top-12">
            <strong>Upgrading from a release before v0.2.26:</strong> The project
            database moved to schema 64. The first command of the newer release
            upgrades it. An older copy of Ledgerful can still read the database but
            cannot write to it, and Git commits and pushes are blocked while the hooks
            run an older copy. Update every copy on the computer, including any that an
            editor or MCP client starts. To be able to go back, copy the{" "}
            <code>.ledgerful</code> folder first. After the update, run{" "}
            <code>ledgerful index --incremental --analyze-graph</code> once. In
            projects that already use the Git hooks, also run{" "}
            <code>ledgerful doctor --apply-hook-refresh</code>.
          </p>
          <p className="u-space-top-12">
            <strong>Install from a known release:</strong> Download and verify
            the tagged prebuilt archive below. If you need to compile Ledgerful,
            follow the{" "}
            <Link href="/docs/cli#cargo-source" className="inline-link">
              Cargo source-build steps
            </Link>
            .
          </p>
          <p className="u-space-top-12">
            <strong>OS code signing status:</strong> Windows Authenticode and
            macOS Developer ID / Gatekeeper notarization are not yet
            implemented. Binaries may trigger OS security prompts on first
            launch. Code signing for both platforms is a separate planned
            enhancement. Supply chain attestation (SBOM, cosign signing, SLSA
            provenance) shipped since v0.1.8 and continue in {release.tag} — see the{" "}
            <Link href="/docs/security#supply-chain-attestation" className="inline-link">
              trust page supply chain section
            </Link>
            .
          </p>
        </div>
      </section>

      {/* ── Section 2: Checksum verification ─────────────────── */}
      <section className="content-band">
        <SectionHeading title="SHA-256 verification process">
          Each release download is accompanied
          by a <code>.sha256</code> checksum file. Verify the checksum before
          running any binary.
        </SectionHeading>
        <p
          className="doc-caption"
        >
          Linux and macOS:
        </p>
        <div className="terminal-window">
          <div className="terminal-bar">
            <span />
            <span />
            <span />
          </div>
          <pre>
            <code>
              {`# Verify the downloaded archive against its companion .sha256 file
sha256sum -c ledgerful-<platform>.tar.gz.sha256

# A passing verification prints:
# ledgerful-<platform>.tar.gz: OK`}
            </code>
          </pre>
        </div>
        <p
          className="doc-caption u-space-top-24-bottom-16"
        >
          Windows (PowerShell):
        </p>
        <div className="terminal-window">
          <div className="terminal-bar">
            <span />
            <span />
            <span />
          </div>
          <pre>
            <code>
              {`# Compute the SHA-256 hash of the downloaded Windows archive
(Get-FileHash ledgerful-x86_64-pc-windows-msvc.zip -Algorithm SHA256).Hash

# Compare the output to ledgerful-x86_64-pc-windows-msvc.zip.sha256.
# They must match exactly (case-insensitive).`}
            </code>
          </pre>
        </div>
        <div className="disclosure-notice u-space-top-24">
          <strong>Failure means do not use:</strong> Any <code>FAILED</code>{" "}
          output from <code>sha256sum</code>, or a hash mismatch on Windows,
          means the download is corrupt or has been tampered with. Delete the
          file and re-download from the official release page.
        </div>
      </section>

      {/* ── Section 3: Health report ───────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="Health report">
          If you encounter an issue with Ledgerful, run{" "}
          <code>ledgerful doctor</code> to print a local environment and
          dependency health report. It does not create a bundle or archive.
        </SectionHeading>
        <div className="terminal-window">
          <div className="terminal-bar">
            <span />
            <span />
            <span />
          </div>
          <pre>
            <code>
              {`# Print the environment and dependency health report
ledgerful doctor`}
            </code>
          </pre>
        </div>
        <div className="disclosure-notice u-space-top-24">
          <p>
            <strong>What doctor reports:</strong> The environment and active
            shell, the tools it finds such as git, the current path, work root
            and state directory, the active Ask model backend, the native graph
            status, index health (gate mode, search index, graph state and
            impact report), and optional accelerators such as embedding and
            completion models.
          </p>
          <p className="u-space-top-12">
            <strong>Check before sharing:</strong> The report prints local
            paths, including the current path, work root and state directory.
            Check the output before you share it. It does not check the daemon,
            ledger integrity, or signing keys.
          </p>
          <p className="u-space-top-12">
            <strong>Reporting issues:</strong> General (non-security) bugs
            can be reported via GitHub Issues on the public repository. For
            security vulnerabilities, see the{" "}
            <Link href="/trust" className="inline-link">
              trust and security page
            </Link>{" "}
            for the responsible disclosure channel.
          </p>
        </div>
      </section>

      {/* ── Doc nav ───────────────────────────────────────────── */}
      <section className="content-band">
        <div className="doc-nav">
          <Link href="/docs/sync">← Local sync</Link>
          <Link href="/docs">All docs</Link>
        </div>
      </section>
    </PageShell>
  );
}
