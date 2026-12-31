import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { StatusPill } from "@/components/status-pill";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";
import { launchTruth, linuxGlibcMinimum } from "@/lib/content/launch-facts";

export const metadata: Metadata = {
  title: "Release verification",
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
        <Breadcrumbs name="Release verification" href="/docs/releases" />
        <h1>Release verification.</h1>
        <StatusPill maturity="available" deployment="runs-locally" />
        <p>
          Every binary archive ships with a SHA-256 checksum. Check your
          download before you run it.
        </p>
      </section>

      {/* ── Section 1: Release status ─────────────────────────── */}
      <section className="content-band">
        <SectionHeading title="What a release includes">
          Downloads are on the {release.tag} GitHub Release page.
        </SectionHeading>
        <div className="disclosure-notice">
          <p>{release.note}</p>
          <p className="u-space-top-12">
            <strong>Upgrading from a release before v0.2.27:</strong> The project
            database moves to schema 65. The first command of a newer release
            upgrades it. An older copy of Ledgerful can still read the database but
            cannot write to it, and Git commits and pushes are blocked while the
            hooks run an older copy.
            Update every copy on the computer, including any that an editor or MCP
            client starts. If you use team sync, update every device. To be able to
            go back, copy the <code>.ledgerful</code> folder first. What you record
            after the update is not in that copy.
          </p>
          <p className="u-space-top-12">
            <strong>Upgrading from a release before v0.2.28:</strong> After the
            update, run <code>
              ledgerful index <span className="web-nowrap">--analyze-graph</span>
            </code>{" "}
            once. In
            projects that use the Git hooks, also run{" "}
            <code>
              ledgerful doctor <span className="web-nowrap">--apply-hook-refresh</span>
            </code>
            . Ledgerful links more
            calls in Go, Java, C, C++, Python, TypeScript and JavaScript, and drops
            some wrong links, so a change can name other callers and{" "}
            <code>riskLevel</code> can differ.
          </p>
          <p className="u-space-top-12">
            <strong>Check your scripts:</strong>{" "}
            <code className="web-nowrap">verify --scope fast</code> now exits 1 on an
            uncommitted code change it cannot judge, for example in a Ruby or PHP project, and
            the pre-push hook then stops the push. The full plan of a Node project
            can now run its <code>test</code> script, and a full run that ran no
            test says so.{" "}
            <code>ledger.pendingCount</code> is <code>null</code> when the open
            transactions cannot be read. <code>ledger adr update-status</code>,{" "}
            <code>link</code> and <code>review</code> take only decisions, by transaction ID.{" "}
            <code className="web-nowrap">reset --include-ledger</code> also removes
            the graph store. Some risk reasons and status lines changed too. The{" "}
            <a
              href={`${launchTruth.facts.repository.href}/blob/main/docs/breaking.md`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-link"
            >
              list of breaking changes
            </a>{" "}
            has the details.
          </p>
          <p className="u-space-top-12">
            <strong>Linux:</strong> The prebuilt Linux download needs an x86_64
            computer and glibc {linuxGlibcMinimum} or newer.
          </p>
          <p className="u-space-top-12">
            <strong>Building instead?</strong> If you need to compile Ledgerful,
            follow the{" "}
            <Link href="/docs/cli#cargo-source" className="inline-link">
              Cargo source-build steps
            </Link>
            .
          </p>
          <p className="u-space-top-12">
            <strong>No OS code signing yet.</strong> Windows has no Authenticode
            signature and macOS binaries are not notarized, so you may see a
            security prompt on first launch. Signing is planned. Release archives
            are signed with cosign; see the{" "}
            <Link href="/docs/security#supply-chain-attestation" className="inline-link">
              supply chain section
            </Link>{" "}
            of the security page.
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
          Linux:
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
          macOS:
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
shasum -a 256 -c ledgerful-<platform>.tar.gz.sha256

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
          output from <code>sha256sum</code> or <code>shasum</code>, or a hash
          mismatch on Windows,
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
            Check the output before you share it. It warns when no signing key is
            pinned and about the minimum signature version. It does not check
            the dashboard server, the integrity of the ledger, or the
            signatures in it. <code>ledgerful verify --signatures</code> checks
            the signatures.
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
