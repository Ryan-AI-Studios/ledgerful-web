export type LaunchFactStatus = "resolved" | "unresolved" | "planned";

export type LaunchFact = {
  id: keyof typeof launchTruth.facts;
  label: string;
  status: LaunchFactStatus;
  value: string;
  note: string;
  href?: string;
};

const wingetCatalog = {
  version: "0.2.21",
  observedAt: "2026-12-12",
} as const;

export const wingetCatalogNote =
  `The community winget catalog showed Ledgerful.Ledgerful ${wingetCatalog.version} on ${wingetCatalog.observedAt} (UTC). The catalog can lag behind GitHub Releases.`;

const repositoryUrl = "https://github.com/Ryan-AI-Studios/Ledgerful";

/**
 * Reviewed launch facts for every public surface.
 *
 * This is intentionally checked-in data. scripts/check-launch-truth.mjs detects
 * publication drift, but a human must review and update the copy before a new
 * release, package, or repository state becomes a public claim.
 */
export const launchTruth = {
  schemaVersion: 1,
  verifiedAt: "2026-12-12",
  sources: {
    // Portable relative path from this web checkout; not a host-absolute Windows path.
    engine: "../ledgerful",
    anonymousGitHub: "https://api.github.com/repos/Ryan-AI-Studios/Ledgerful",
    anonymousNpm:
      "https://registry.npmjs.org/@ledgerful%2fmcp-server/latest",
  },
  facts: {
    disclosure: {
      label: "Responsible disclosure channel",
      status: "resolved",
      value: "security@ledgerful.dev is active",
      note: "The security@ledgerful.dev mailbox is provisioned and the engine repository is public with a SECURITY.md policy. GitHub private vulnerability reporting is available on the public repository. No PGP key is published yet; reports are accepted via email or GitHub's private vulnerability reporting.",
      email: "security@ledgerful.dev",
      emailVerified: true,
      pgpPublished: false,
    },
    repository: {
      label: "Canonical GitHub repository",
      status: "resolved",
      value: "Public",
      note: "The canonical repository is publicly accessible at github.com/Ryan-AI-Studios/Ledgerful. Anonymous HTTPS, GitHub API, and raw-file access are all confirmed. Source-install commands are actionable.",
      href: repositoryUrl,
      apiUrl: "https://api.github.com/repos/Ryan-AI-Studios/Ledgerful",
      anonymousAccess: true,
    },
    statusPage: {
      label: "Status page",
      status: "planned",
      value: "Deferred to hosted services",
      note: "Decision 2026-07-13: no public status page at v1 (Option B). A local-first tool with no hosted control plane has no uptime to report. Deferred until the hosted control plane (CP-0/CP-1) ships; do not link status.ledgerful.dev until a real status surface exists.",
    },
    license: {
      label: "Source-available license terms",
      status: "resolved",
      value: "In force",
      note: "Ledgerful (the engine and dashboard) is source-available under the PolyForm Noncommercial License 1.0.0 plus the Ledgerful Small-Entity Commercial Exception v1.0, which permits qualifying entities under US$1M aggregated gross revenue (You + Affiliates, Internal Business Use) to use Ledgerful internally at no charge, plus limited Evaluation Use and a 90-day transition grant as defined in the Exception. Introductory Commercial License pricing for broader Internal Business Use is published on /editions (provisional headcount bands). Hosted and Enterprise prices are not announced. The license is in force: Ledgerful, LLC formed (FL, effective 2026-07-01, doc L26000356073); individual→LLC IP assignment executed; COMMERCIAL-EXCEPTION.md counsel-reviewed; FL + USPTO trademark search clear. This web repository is separate and proprietary (all rights reserved, no license granted).",
      base: "PolyForm Noncommercial License 1.0.0",
      exception: "Ledgerful Small-Entity Commercial Exception v1.0",
      legalLaunchReviewComplete: true,
    },
    mcpPackage: {
      label: "MCP npm package",
      status: "resolved",
      value: "Published on npm",
      note: "@ledgerful/mcp-server is published on the public npm registry at version 0.1.32 (engine pin v0.2.23). The GitHub release includes the ledgerful-mcp-server-0.1.32.tgz wrapper. Windows users may hit a known engine ZIP extraction failure in npm 0.1.32. The signed Windows CLI runs the same MCP server.",
      name: "@ledgerful/mcp-server",
      version: "0.1.32",
      engineTag: "v0.2.23",
      registryUrl:
        "https://registry.npmjs.org/@ledgerful%2fmcp-server/latest",
      publiclyAvailable: true,
    },
    release: {
      label: "Release downloads and checksums",
      status: "resolved",
      value: "v0.2.23 with SHA-256 checksums, SBOM, and cosign signing",
      note: `GitHub Release v0.2.23 includes four platform archives with SHA-256 checksums, signed CycloneDX SBOMs for the engine and MCP wrapper, and GitHub provenance and SBOM attestations for the archives and wrapper tarball. Homebrew and Scoop manifests match the release checksums. ${wingetCatalogNote}`,
      tag: "v0.2.23",
      linuxX64Sha256: "a47262707ec904e4be2935fa6535fc610b5e3b3adb9ea87cbc08075bbcb657f1",
      localSourceVersion: "0.2.23",
      apiUrl:
        "https://api.github.com/repos/Ryan-AI-Studios/Ledgerful/releases/latest",
      publiclyAvailable: true,
      requiredAssets: [
        "ledgerful-x86_64-unknown-linux-gnu.tar.gz",
        "ledgerful-x86_64-unknown-linux-gnu.tar.gz.sha256",
        "ledgerful-x86_64-pc-windows-msvc.zip",
        "ledgerful-x86_64-pc-windows-msvc.zip.sha256",
        "ledgerful-x86_64-apple-darwin.tar.gz",
        "ledgerful-x86_64-apple-darwin.tar.gz.sha256",
        "ledgerful-aarch64-apple-darwin.tar.gz",
        "ledgerful-aarch64-apple-darwin.tar.gz.sha256",
      ],
    },
    githubAction: {
      label: "GitHub Action install URL",
      status: "resolved",
      value: "Public self-hosted Action",
      note: "Ledgerful PR Risk Report is a public Action installed from Ryan-AI-Studios/ledgerful-action at a commit SHA. Workflow A requires the checksum for the chosen engine version and runner platform.",
      sourcePath: "Ryan-AI-Studios/ledgerful-action/action.yml",
      publiclyInstallable: true,
    },
    telemetry: {
      label: "Usage telemetry",
      status: "resolved",
      value: "Optional build feature; disabled by default",
      note: "The default Cargo feature set excludes usage-metrics. Prebuilt releases include the feature and require an explicit ledgerful usage enable command before sending structured usage events.",
      feature: "usage-metrics",
      inDefaultBuild: false,
      enabledByDefault: false,
      enableCommand: "ledgerful usage enable",
      configPath: "~/.ledgerful/usage/config.toml",
      endpoint:
        "https://scmxtnjqqklvcwyeouvj.supabase.co/functions/v1/telemetry-ingest",
      payloadFields: [
        "schema_version",
        "anonymous_id",
        "client_version",
        "platform",
        "sent_at",
        "window_start",
        "window_end",
        "command_counts",
        "features_enabled",
        "active_days_in_window",
      ],
      ipRetention: "The connection IP is transiently visible to the ingestion endpoint for rate limiting but is scrubbed and never stored; stored telemetry contains no IP or PII.",
      ingestPosture:
        "Ingest rejects unauthenticated (when required) and over-quota traffic; clients send a non-secret bar-raising token (X-Ledgerful-Telemetry-Token); telemetry stays best-effort. Fail-closed global quotas and platform spend caps are the real controls — the embedded CLI token is not strong authentication.",
    },
    waitlistEsp: {
      label: "Waitlist email provider",
      status: "resolved",
      value: "Kit (double opt-in)",
      note: "The /waitlist form sends your email address to Kit (formerly ConvertKit) via a first-party server relay. The relay sends your email address and, if selected, a design-partner preference. It enrolls the new subscriber as inactive in the confirmation form. You must confirm from your inbox to activate the subscription. The Kit API key lives only in the server environment and never appears in the browser bundle. To request deletion, contact hello@ledgerful.dev with the subject \"Waitlist deletion request\" — your data will be removed from Kit within 5 business days.",
      provider: "Kit",
      providerUrl: "https://kit.com",
      doubleOptIn: true,
      dataReceived: ["email_address", "design_partner (if selected)"],
      apiVersion: "v4",
      apiBaseUrl: "https://api.kit.com/v4",
      keyLocation: "server environment only (never client bundle)",
    },
    hostedControlPlane: {
      label: "Hosted control plane",
      status: "planned",
      value: "Future Vercel + Supabase baseline",
      note: "Hosted tenancy, billing, webhooks, and identity are not in this repo.",
    },
    supplyChainAttestation: {
      label: "Supply chain attestation",
      status: "resolved",
      value: "SBOM, cosign signing, SLSA provenance shipped with v0.1.8+ (current: v0.2.23)",
      note: "Supply-chain attestation has shipped since v0.1.8 and continues in the current v0.2.23 release: CycloneDX SBOM (engine + MCP), cosign keyless signing (Sigstore Fulcio, GitHub OIDC), SLSA build-provenance attestation (actions/attest), SBOM attestation (actions/attest-sbom), and cargo-auditable dependency embedding. Two honest SBOM gaps: the cozo git-dependency has no registry coordinate (not automatically CVE-matched), and bundled native SQLite is not enumerated as its own component.",
      components: [
        "CycloneDX SBOM (engine --all-features + MCP npm)",
        "cosign keyless signing (Sigstore Fulcio, GitHub OIDC)",
        "SLSA build-provenance attestation (actions/attest)",
        "SBOM attestation (actions/attest-sbom)",
        "cargo auditable dep embedding",
      ],
      publicRepoRequired: true,
      track: "0053-SupplyChainAttestation",
    },
  },
} as const;

export const launchFacts: LaunchFact[] = Object.entries(
  launchTruth.facts,
).map(([id, fact]) => ({
  id: id as keyof typeof launchTruth.facts,
  label: fact.label,
  status: fact.status,
  value: fact.value,
  note: fact.note,
  href: "href" in fact ? fact.href : undefined,
}));
