import type { Deployment, Maturity } from "./features";
import { launchTruth } from "./launch-facts";

export type TrustDataFlow = {
  iconName: "Shield" | "HardDrive" | "RadioTower" | "Cloud";
  title: string;
  body: string;
  maturity: Maturity;
  deployment: Deployment;
};

export type TelemetryField = {
  name: string;
  description: string;
};

export type SocExportFile = {
  filename: string;
  description: string;
};

export type Subprocessor = {
  name: string;
  purpose: string;
  maturity: Maturity;
  deployment: Deployment;
};

export type BoundaryRow = {
  surface: string;
  reads: string;
  writes: string;
  uploads: string;
  staysLocal: string;
};

export const trustDataFlows: TrustDataFlow[] = [
  {
    iconName: "Shield",
    title: "Local default",
    body: "Ledgerful reads git state and project structure locally and writes evidence to .ledgerful/. Scan, ledger, audit, verify, dashboard, and export stay on the machine by default. Local sync is included in standard CLI builds and writes to your configured shared folder after you opt in.",
    maturity: "available",
    deployment: "runs-locally",
  },
  {
    iconName: "HardDrive",
    title: "Local sync (dir://)",
    body: "When sync is enabled with a dir:// transport, Ledgerful writes signed, encrypted bundles to a local directory path you control. No cloud transport is involved. Bundles are signed and encrypted before leaving the engine.",
    maturity: "beta",
    deployment: "runs-locally",
  },
  {
    iconName: "RadioTower",
    title: "Telemetry (opt-in)",
    body: `The default Cargo feature set excludes usage metrics. Prebuilt releases include the feature and keep it off by default. A build with ${launchTruth.facts.telemetry.feature} must still be enabled with ${launchTruth.facts.telemetry.enableCommand} before aggregate command counts, platform/version metadata, enabled features, and an anonymous ID are sent. ${launchTruth.facts.telemetry.ingestPosture}`,
    maturity: "available",
    deployment: "runs-locally",
  },
  {
    iconName: "Cloud",
    title: "Configured cloud model",
    body: "Ask can send selected project context to a configured model. Semantic extraction, embedding and reranking have their own model endpoints and inputs. The model-offline setting disables all of these model network requests.",
    maturity: "available",
    deployment: "runs-locally",
  },
  {
    iconName: "Cloud",
    title: "Hosted mode (planned)",
    body: "A future hosted control plane will allow teams to share signed summaries and metadata across machines. Source code will never be uploaded by default and will require explicit consent. This mode requires a future hosted infrastructure that does not yet exist.",
    maturity: "planned",
    deployment: "hosted",
  },
];

export const readsLocally: string[] = [
  "Git repository state — commits, diffs, file history, and blame",
  "Project file structure and symbol graph (via local index)",
  ".ledgerful/state/ledger.db — local SQLite ledger state",
  "config.toml — user configuration and feature flags",
  "~/.ledgerful/keys/ — Ed25519 signing key pair (read/write on first use)",
  "Selected configuration variables from the process environment, including model endpoints, model names, dimensions, and provider API keys",
  "A repository-local .env file can supply supported provider API keys when it is a regular file at the repository root, ignored by Git and untracked. Ledgerful ignores model URLs and other settings in that file.",
];

export const writesLocally: string[] = [
  ".ledgerful/state/ledger.db — ledger transactions and verification history (project-local)",
  ".ledgerful/reports/ — impact and verify reports in JSON format (project-local)",
  ".ledgerful/search_index/ — local full-text search index (project-local)",
  ".ledgerful/sync/ — device.key and device.pub for team sync, created by ledgerful sync init",
  "~/.ledgerful/keys/private.key and public.pem — Ed25519 key pair, generated on first use (legacy private.pem is migrated)",
  "SOC 2-style evidence ZIP — written to a local path of your choice on demand via the dashboard",
  "Platform paths: Windows uses %USERPROFILE%\\.ledgerful\\keys\\; Linux and macOS use ~/.ledgerful/keys/ resolved from $HOME. Project-local .ledgerful/ directories are always relative to your repository root.",
];

export const networkOutbound = {
  updateChecks:
    "Release checks such as the latest-version check in doctor can contact GitHub. The update command also requests release metadata and assets. These flows concern the CLI release, separately from model traffic and opted-in telemetry.",
  crashReporting:
    "None. Ledgerful does not integrate a crash reporter. Panics are handled by Rust's default behavior (stderr output) and are not transmitted anywhere. No crash data is ever sent to a remote service.",
  cloudModels:
    "Ask can send sanitized, truncated project context to a configured cloud model such as Gemini, Ollama Cloud or OpenRouter. Semantic extraction, embedding and reranking use their configured endpoints. The command ledgerful config models sets this for the whole computer. Answers and embeddings can each be off or local. Answers can also use one cloud provider. Without that choice, a local model that does not answer is not replaced by a cloud provider. A Gemini key, if one is set, is still used ahead of a local model unless the project sets prefer_local. A model variable in the environment wins over the same value in the project config. Supported provider API keys can come from the process environment or a repository-local .env file, which must be a regular file at the repository root, ignored by Git and untracked. Model URLs and other settings in that file are ignored. Set LEDGERFUL_NO_NETWORK=1 to disable all model endpoint access, including loopback. The commit hook drafts intent only with a plain HTTP loopback model and otherwise records the commit message.",
} as const;

/**
 * Single-source boundary table: each row states what a given surface reads,
 * writes, what may leave the machine (uploads / sends externally), and what
 * stays local. Synthesized from `readsLocally`, `writesLocally`,
 * `networkOutbound`, and the launch-truth telemetry fact. No new claims —
 * every value traces back to existing copy above and in launch-facts.
 */
export const boundaryRows: BoundaryRow[] = [
  {
    surface: "Local scan / audit / ledger / verify",
    reads:
      "Git repo state, project file structure, .ledgerful/state/ledger.db, config.toml",
    writes:
      ".ledgerful/state/ledger.db, .ledgerful/reports/, .ledgerful/search_index/ (project-local)",
    uploads: "None by default",
    staysLocal:
      "Repo files, ledger, reports, signing keys, and verification history",
  },
  {
    surface: "Local sync (dir://)",
    reads:
      "Local ledger transactions and verification history (when sync is enabled)",
    writes:
      "Signed, encrypted bundles to a local directory path you control",
    uploads: "None — no cloud transport is involved",
    staysLocal:
      "Device keys stay local. Your shared folder handles distribution of encrypted bundles.",
  },
  {
    surface: "Opt-in telemetry (usage-metrics build)",
    reads:
      "Local aggregate top-level command-name counts, enabled features, and an anonymous UUID generated when enabled",
    writes: "A single JSON payload to the configured Supabase ingest endpoint",
    uploads:
      "Aggregate command counts, platform/version metadata, enabled features, and an anonymous ID — only after explicit enable. " +
      launchTruth.facts.telemetry.ipRetention +
      " " +
      launchTruth.facts.telemetry.ingestPosture,
    staysLocal:
      "Source code, file paths, diff text, query text, commit messages, and author identities.",
  },
  {
    surface: "Configured cloud model (Gemini / Ollama Cloud / OpenRouter)",
    reads:
      "Inputs specific to the configured model-assisted feature",
    writes: "Nothing local beyond normal ledger entries",
    uploads:
      "The selected origin receives the feature’s model request. A credential goes only to its admitted provider origin.",
    staysLocal:
      "Project data outside the feature’s request and credentials for other origins",
  },
  {
    surface: "Release checks and updates",
    reads: "Installed version and selected release channel",
    writes: "An update can replace the installed binary",
    uploads: "GitHub requests for release metadata and assets",
    staysLocal: "Repository files, ledger, and verification history",
  },
  {
    surface: "Local dashboard (loopback by default)",
    reads:
      "Local daemon API at http://127.0.0.1:52001 by default, with a session bearer token",
    writes: "The daemon writes a token file by default, alongside local ledger and report writes",
    uploads: "None for the dashboard. It binds to 127.0.0.1 by default.",
    staysLocal:
      "Dashboard session and served data. The browser keeps the bearer in memory and the daemon writes a token file by default.",
  },
];

/**
 * Completeness footnote for the boundary table: the optional local context
 * bridge. Off by default, local IPC only, INTERNAL/UNSTABLE, not a supported
 * public API. Disclosed generically (never names AI-Brains, implies no cloud
 * path) so the "what can leave the engine process" boundary is complete.
 * Governed by Claims Register A18 + the Bridge surface firewall (Track 0064/0065).
 */
export const boundaryNote =
  "Optional local context bridge (off by default, advanced/unstable). Ledgerful can expose an INTERNAL/UNSTABLE local interface — inactive unless you explicitly enable it — that passes analysis context (file paths, symbols, verify outcomes, and exported ledger and impact records) to a separate local process you run. Transport is local IPC only (a named pipe or local subprocess); Ledgerful opens no network connection for it, and it is not a supported public API. It is listed for completeness of the data-flow boundary, not as a product surface we promote.";

type TelemetryFieldName =
  (typeof launchTruth.facts.telemetry.payloadFields)[number];

const telemetryDescriptions: Record<TelemetryFieldName, string> = {
  schema_version: "Payload schema version used by the ingest validator.",
  anonymous_id:
    "Random UUID generated when usage metrics are enabled; stable across repositories on the same machine and not an account identity.",
  client_version: "Installed Ledgerful version.",
  platform: "Operating-system family: Windows, macOS, Linux, or unknown.",
  sent_at: "UTC timestamp for the send attempt.",
  window_start: "Start of the aggregated reporting window.",
  window_end: "End of the aggregated reporting window.",
  command_counts:
    "Aggregate top-level command-name counts since the previous successful flush. Arguments, paths, entity names, and query text are not included.",
  features_enabled:
    "Compiled-in Ledgerful feature names such as web, mcp, sync, daemon, and viz-server.",
  active_days_in_window:
    "Count of distinct UTC days with at least one recorded command during the reporting window.",
};

export const telemetrySchema: TelemetryField[] =
  launchTruth.facts.telemetry.payloadFields.map((name) => ({
    name,
    description: telemetryDescriptions[name],
  }));

export const soc2ExportLayout: SocExportFile[] = [
  {
    filename: "manifest.json",
    description:
      "SHA-256 hashes and byte sizes for all other files, plus generatedAt (RFC3339) and entryCount. The files array is sorted by name for determinism. manifest.json itself is not listed in the files array.",
  },
  {
    filename: "manifest.sig",
    description:
      "Raw 64-byte Ed25519 signature over manifest.json bytes. Proves the manifest was produced by the holder of this repo's signing key.",
  },
  {
    filename: "manifest.pub",
    description:
      "Raw 32-byte Ed25519 verifying key (the public half of ~/.ledgerful/keys/). Used to verify manifest.sig offline without trusting a remote key server.",
  },
  {
    filename: "chain_head.json",
    description:
      "Signed chain head binding the latest entry hash, genesis boundary, and chain length. Present when the ledger has entries; omitted for empty-state. Used by `ledgerful verify --against-export` to detect rollback or tail-truncation against an independently retained export.",
  },
  {
    filename: "ledger.csv",
    description:
      "All committed ledger provenance records in RFC 4180 CSV format. Columns: tx_id, category, entity, change_type, summary, reason, committed_at, signed, signature, observed, prev_hash. Sorted by committed_at ascending, then tx_id ascending. The observed column carries gate-mode metadata; prev_hash links each entry to its predecessor in the chain, post-genesis only.",
  },
  {
    filename: "verification_history.csv",
    description:
      "CI gate pass/fail records. Columns: run_timestamp, overall_pass, command, exit_code, duration_ms. Header-only when there are no verification runs.",
  },
  {
    filename: "adr/*.md",
    description:
      "MADR-format Architectural Decision Records, one file per ADR ledger entry. Filenames are 0001-<slugified-summary>.md. Folder is omitted when no ADR entries exist.",
  },
];

export const releaseVerificationSteps: string[] = [
  "Download the binary archive and its companion .sha256 checksum file from the GitHub Release page for your platform (Linux, macOS, or Windows).",
  "Run sha256sum -c ledgerful-<platform>.tar.gz.sha256 on Linux/macOS. On Windows, hash ledgerful-x86_64-pc-windows-msvc.zip with Get-FileHash -Algorithm SHA256 and compare it with the companion .zip.sha256 file.",
  "A successful verification prints filename: OK for each file. Any FAILED output means the download is corrupt or tampered — do not use the binary.",
  `Note: download URLs are live on the ${launchTruth.facts.release.tag} GitHub Release. Windows Authenticode signing and macOS Developer ID / Gatekeeper notarization are not yet implemented — binaries may trigger OS security prompts on first launch. OS code signing is a planned enhancement. Supply chain attestation (SBOM, cosign, SLSA) shipped since v0.1.8 and continues in ${launchTruth.facts.release.tag} — see the supply chain section below.`,
];

export type SupplyChainComponent = {
  name: string;
  tool: string;
  description: string;
};

export const supplyChainComponents: SupplyChainComponent[] = [
  {
    name: "CycloneDX SBOM",
    tool: "cargo cyclonedx --all-features",
    description:
      "A per-release Software Bill of Materials generated from the Cargo lockfile. Covers the engine (all features) and the MCP npm package. Attached as a release asset alongside the binaries.",
  },
  {
    name: "cosign keyless signing",
    tool: "cosign sign-blob (Sigstore Fulcio, GitHub OIDC)",
    description:
      "Release archives and the SBOM are signed with cosign keyless signing using the GitHub Actions OIDC identity. No long-lived signing keys to manage. Verifiers check the signature against the workflow identity and Fulcio certificate.",
  },
  {
    name: "SLSA build provenance",
    tool: "actions/attest (GitHub native)",
    description:
      "Each binary carries a SLSA build-provenance attestation emitted inside the matrix build job that compiled it. Provenance binds the artifact to the runner, source commit, and build parameters that produced it. Verifiable with gh attestation verify.",
  },
  {
    name: "SBOM attestation",
    tool: "actions/attest-sbom",
    description:
      "The SBOM file carries a signed attestation bound to the built artifact digest — the distinct claim that this is the bill of materials for that binary. Distinct from build provenance, which proves where it was built.",
  },
  {
    name: "Embedded dependency list",
    tool: "cargo auditable",
    description:
      "Releases are built with cargo auditable, which embeds the dependency graph in the binary as a custom linker section. Verifiable offline with cargo audit bin or syft without needing the SBOM file.",
  },
];

export const supplyChainVerifyCommands: { label: string; command: string; note: string }[] = [
  {
    label: "Verify the SBOM signature (cosign keyless)",
    command:
      "cosign verify-blob \\\n  --certificate-identity-regexp '^https://github\\.com/Ryan-AI-Studios/Ledgerful/\\.github/workflows/release\\.yml@.+' \\\n  --certificate-oidc-issuer https://token.actions.githubusercontent.com \\\n  --bundle ledgerful-<ver>.cdx.json.bundle \\\n  ledgerful-<ver>.cdx.json",
    note: "Checks that the SBOM was signed by the release workflow's OIDC identity (anchored to release.yml).",
  },
  {
    label: "Verify binary build provenance (SLSA)",
    command:
      "gh attestation verify ledgerful-<platform>.tar.gz \\\n  --owner Ryan-AI-Studios",
    note: "Confirms the binary was built by the documented GitHub Actions workflow. Requires the repository to be public or on GitHub Enterprise Cloud.",
  },
  {
    label: "Verify the SBOM attestation",
    command:
      "gh attestation verify ledgerful-<platform>.tar.gz \\\n  --owner Ryan-AI-Studios \\\n  --predicate-type https://cyclonedx.org/bom",
    note: "Verify the CycloneDX attestation against the release archive or MCP tarball. Verify the separate SBOM download with its cosign bundle.",
  },
  {
    label: "Inspect embedded dependencies (offline)",
    command:
      "cargo audit bin ledgerful\n# or:\nsyft ledgerful",
    note: "Reads the dependency list embedded in the binary by cargo auditable. Works offline without the SBOM file. Available on each target where cargo auditable succeeded.",
  },
];

export const supplyChainGaps: { heading: string; body: string }[] = [
  {
    heading: "cozo git-dependency is not CVE-matched",
    body:
      "The cozo-redux crate is a git dependency pinned by commit, not a registry package. Downstream vulnerability scanners keyed on registry coordinates will not automatically match it against published advisories. Upstream cozo advisories are tracked manually. Publishing the fork to crates.io would give it a registry coordinate but does not change this gap for the current git-pinned rev.",
  },
  {
    heading: "Bundled native SQLite is not enumerated as its own component",
    body:
      "rusqlite uses the bundled feature, which statically links a native C SQLite library. A Rust-crate SBOM lists libsqlite3-sys as a crate component but does not enumerate the vendored C library as a separate component. This is a standard limitation of crate-level SBOM generation, not specific to the fork.",
  },
  {
    heading: "OS code signing is not yet implemented",
    body:
      "The release pipeline signs artifacts with cosign and SLSA provenance but does not yet implement Windows Authenticode or macOS Developer ID / Gatekeeper notarization. Binaries may trigger OS security prompts on first launch. OS code signing is a planned enhancement layered on top of the existing artifact signing.",
  },
];

/**
 * Public-site hosting & docs infrastructure — never touches user code.
 * The website and its waitlist relay run separately from local project analysis.
 */
export const publicSiteInfra: Subprocessor[] = [
  {
    name: "Vercel",
    purpose:
      "Hosts www.ledgerful.dev and its waitlist relay. Vercel processes web requests, including visitor IP addresses and form submissions. The CLI does not upload your repository to this site.",
    maturity: "available",
    deployment: "hosted",
  },
  {
    name: "Kit (waitlist)",
    purpose:
      "Email capture for the /waitlist interest form. Our server sends Kit your email address and, if selected, your design-partner preference. No source code, project data, or product data is sent. Double opt-in is mandatory: adding a subscriber to a double opt-in form triggers a confirmation email that must be acted on. The Kit API key stays server-side and never ships to the browser. To request deletion of your email from the waitlist, contact hello@ledgerful.dev with the subject \"Waitlist deletion request\" — your email and associated data will be removed from Kit within 5 business days.",
    maturity: "available",
    deployment: "hosted",
  },
];

/**
 * Product / future-hosted-control-plane subprocessors. Two clearly-separated
 * groups are kept inside this single array, marked by the `tier` field on
 * each row:
 *   - "current-product" — sub-processors that already touch product surfaces
 *     in the *current* local-first build (opt-in telemetry ingest; configured
 *     cloud-model providers). They are scoped to data the user has explicitly
 *     chosen to send.
 *   - "hosted-planned" — subprocessors reserved for a future hosted control
 *     plane. They are listed only so reviewers can see the planned surface;
 *     they do not receive any data today.
 *
 * Vercel is **intentionally excluded** from this list — it is public-site
 * infra only (see `publicSiteInfra`) and would mislead reviewers if it
 * appeared here.
 */
export type ProductSubprocessorTier = "current-product" | "hosted-planned";

export type ProductSubprocessor = Subprocessor & { tier: ProductSubprocessorTier };

export const productSubprocessors: ProductSubprocessor[] = [
  {
    name: "Supabase (telemetry)",
    purpose:
      "Opt-in usage telemetry ingest only. No source code or project data is sent. Disabled by default. Ingest rejects unauthenticated and over-quota traffic; clients send a non-secret bar-raising token (not strong authentication).",
    maturity: "available",
    deployment: "runs-locally",
    tier: "current-product",
  },
  {
    name: "Configured model provider",
    purpose:
      "Configured model origins can receive feature-specific input for Ask, semantic extraction, embedding, or reranking.",
    maturity: "available",
    deployment: "runs-locally",
    tier: "current-product",
  },
  {
    name: "Supabase (hosted backend)",
    purpose:
      "Future control-plane database, auth, and Edge Functions for the hosted team service.",
    maturity: "planned",
    deployment: "hosted",
    tier: "hosted-planned",
  },
  {
    name: "GitHub",
    purpose:
      "Future GitHub App installation records and webhooks for the hosted control plane. Separate from the current public self-hosted GitHub Action (Ryan-AI-Studios/ledgerful-action), which runs in the customer's own repository CI.",
    maturity: "planned",
    deployment: "hosted",
    tier: "hosted-planned",
  },
];

/**
 * Concise threat-model + non-goals bullets. Sources:
 *   - coordination.md §6.2 (no SAML/OIDC/RBAC/SCIM in local daemon)
 *   - the SOC 2-style export page (local ZIP export, not a hosted SOC 2 portal)
 *   - the signing section (private key at rest protected only by filesystem
 *     permissions; FDE is the primary recommended mitigation)
 *   - the data flow content above (release requests, opted-in telemetry,
 *     and configured model access have separate boundaries).
 *
 * No new security claims — every bullet restates something already implied by
 * the rest of this page.
 */
export const threatModel: { heading: string; body: string }[] = [
  {
    heading: "Trusted local machine assumption",
    body: "Ledgerful assumes the local machine is the trust boundary. Every claim on this page — dashboard token, signing key, local sync transport, redacted evidence export — depends on the integrity of the local OS, filesystem, and the user running the CLI.",
  },
  {
    heading: "Local compromise equals key compromise",
    body: "Private keys are stored as plain hex files protected only by filesystem permissions. Malware or a stolen laptop without Full Disk Encryption (FDE) can extract the signing key and forge ledger entries. FDE is the primary recommended mitigation. Hardware-backed key storage (TPM, Secure Enclave) and hosted KMS are planned for enterprise and require a future control plane.",
  },
  {
    heading: "Local dashboard binds to loopback by default",
    body: "The dashboard defaults to 127.0.0.1:52001. The browser keeps the bearer token in memory. The daemon writes a token file by default. Local attackers who can access the token file or process memory may be able to use the session.",
  },
  {
    heading: "Outbound traffic has distinct purposes",
    body: "Opt-in telemetry sends an aggregate payload without project content. Model-assisted features send feature-specific inputs to configured origins. Release checks and updates request CLI release information or assets. The model-offline setting only governs model traffic.",
  },
];

export const nonGoals: string[] = [
  "Hosted-mode guarantees. The local-first engine does not promise the SLAs, RBAC, audit log retention, or team-scope guarantees of a hosted control plane. Hosted mode is planned and does not exist today.",
  "We are not SOC 2 certified or SOC 2 compliant. Ledgerful generates a local SOC 2-style evidence export from your ledger; we are not a certified audit firm and do not claim third-party SOC 2 attestation.",
  "FedRAMP, FIPS 140, or other government baselines. No claim is made about FedRAMP authorization, FIPS-validated cryptography, or comparable government certification.",
  "Zero-network or zero-telemetry absolutes. The default Cargo feature set excludes telemetry. Network use depends on the command, configured model origins and opted-in features. The optional viz command generates local HTML that loads the vis-network library from a public CDN when opened in a browser.",
  "Air-gap. The engine can run fully offline, but this page does not claim that every install configuration is air-gapped. Operators are responsible for their own network posture.",
  "SSO / SAML / OIDC / SCIM / RBAC in the local daemon. None of these are implemented locally. They are planned for enterprise for a future control plane.",
];

export type ProveDontClaim = {
  heading: string;
  body: string;
};

export const proveClaims: ProveDontClaim[] = [
  {
    heading: "Ledgerful signs entries with Ed25519 by default",
    body:
      "By default, a new committed entry is signed over the v2 provenance payload (sig_version:2): " +
      "tx_id, category, summary, reason, committed_at, entity, change_type, entry_type, author, risk, is_breaking, related_tickets, and origin. " +
      "If signing fails and signing is not required, the entry is recorded without a signature. " +
      "ledgerful verify --signatures marks an entry without a signature as UNSIGNED. It fails on unsigned entries only when signing is required or --strict-signatures is set. " +
      "Historical v1 rows remain dual-verifiable until re-sign upgrades them. " +
      "When intent.trusted_public_keys is pinned, verify reports VALID (trusted) vs VALID (unknown key). " +
      "(engine signing basis v2; track 0072)",
  },
  {
    heading: "The SOC 2-style export manifest is signed",
    body:
      "Each SOC 2-style evidence ZIP includes manifest.sig, a 64-byte Ed25519 signature over the manifest.json bytes, " +
      "plus manifest.pub for offline verification. (src/export/soc2.rs:300-305)",
  },
  {
    heading: "Chain hash makes order/set tampering evident",
    body:
      "From the chain-hash adoption date, every post-genesis entry stores prev_hash and a signed chain head binds the latest entry hash, " +
      "genesis, and length. Running ledgerful verify --signatures --chain walks the linkage end-to-end and detects alteration, removal, " +
      "reordering, or insertion. (chain-hash decision memo §3)",
  },
  {
    heading: "verify --against-export detects rollback when the head is retained",
    body:
      "ledgerful verify --against-export <path> checks the live chain against a retained export head (SOC2 zip or bare chain_head.json from export head). " +
      "Default is checkpoint (ancestor/prefix): the live ordered chain must extend or equal the export — genesis matches and the entry hash at export.length equals export.latest_entry_hash. " +
      "Truncation, wipe, or a fork/rewrite at the checkpoint position fails; legitimate advance past the export passes. Use --exact for full snapshot equality. " +
      "Detection requires the export to be kept outside the machine — for example, an auditor copy or CI artifact. (chain-hash decision memo §4; 0119)",
  },
  {
    heading: "The offline verifier is a standalone, dependency-free Node.js script",
    body:
      "verify-soc2-sample.mjs has no dependencies and runs offline. It recomputes SHA-256 over each file and verifies the Ed25519 " +
      "manifest signature with the public key included in the export.",
  },
];

export const dontProveClaims: ProveDontClaim[] = [
  {
    heading: "Signer identity",
    body:
      "manifest.pub in the export is self-asserted: it originated from the same machine that produced the ZIP. A compromised machine " +
      "could replace the ledger data, the signature, and the public key together, producing a self-consistent but fraudulent export. " +
      "Out-of-band verification — comparing the Ed25519 fingerprint against a copy obtained independently — is required to close that gap. " +
      "(sample-soc2/index.md:93-103)",
  },
  {
    heading: "Rollback to an earlier valid state from the same machine",
    body:
      "The chain head stored on the local machine can be rolled back alongside the database, and that earlier head will still verify. " +
      "Detecting rollback requires a chain head retained independently of the machine " +
      "(ledgerful export head or a SOC2 zip, stored off-machine, then verify --against-export). (chain-hash decision memo §3; 0119)",
  },
  {
    heading: "Pre-chain entries",
    body:
      "Entries committed before chain-hash adoption (migration m51) remain order-unverifiable by design. " +
      "We do not fabricate retroactive chain history. (chain-hash decision memo §6)",
  },
  {
    heading: "Ground truth of free-text provenance fields",
    body:
      "Category, summary, reason, risk, related_tickets, and similar free-text fields are entered by the user or automation. " +
      "The v2 signature proves they have not been altered since signing; it does not prove they are accurate or complete.",
  },
  {
    heading: "Full key compromise + re-sign everything",
    body:
      "An attacker with the local private key can re-sign a rewritten ledger (ledger re-sign). " +
      "Trusted-key pins distinguish foreign keys when configured, but a compromised trusted key still wins locally. " +
      "Out-of-band head retention remains required against silent rewrite.",
  },
  {
    heading: "Unsigned residual metadata",
    body:
      "verification_status, observed, outcome_notes, and prev_hash (chain layer) are outside the entry Ed25519 basis. " +
      "Mutating residual columns alone does not invalidate the entry signature.",
  },
];

/**
 * Combined claim ceiling used by scripts or surfaces that need a single list.
 * The prove and don't-prove halves are kept separate in proveClaims and
 * dontProveClaims so the Trust page can render them under their own headings.
 */
export const proveDontClaims: ProveDontClaim[] = [
  ...proveClaims,
  ...dontProveClaims,
];
