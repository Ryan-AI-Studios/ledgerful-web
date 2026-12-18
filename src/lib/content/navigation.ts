export const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ?? "https://www.ledgerful.dev";

// Shared fallback OG/Twitter image for routes with no dedicated static OG
// asset of their own (changelog, docs index, docs/*). Next.js metadata
// merging replaces, rather than deep-merges, a route's own `openGraph`
// object against its parent, so any route that declares `openGraph` at all
// must repeat `images` explicitly to keep this shared image in place.
export const homeOgImage = {
  url: "/og/home.png",
  width: 1200,
  height: 630,
  alt: "Ledgerful analyzes code changes locally. Ledgerful v0.2.25 Hotspots dashboard risk table for a sample invoice-service repo.",
};

export const mainNavigation = [
  { href: "/product", label: "Product" },
  { href: "/architecture", label: "How it works" },
  { href: "/docs", label: "Docs" },
  { href: "/editions", label: "Editions" },
  { href: "/trust", label: "Trust" },
];

// Home and Install are rendered in the footer but not in the header nav
// (the brand logo is the Home link; Install is a standalone CTA in the
// header).
export const footerOnlyNavigation = [
  { href: "/", label: "Home" },
  { href: "/install", label: "Install" },
];

export const footerNavigation = [
  { href: "/changelog", label: "Changelog" },
  { href: "/ledger", label: "Public ledger" },
];

export const publicNavigation = [...mainNavigation, ...footerNavigation];

export const pageDescriptions = {
  home: "Ledgerful runs on your machine to analyze repo changes, record signed provenance, plan verification, and export audit evidence without uploading source code by default.",
  product:
    "Find the Ledgerful guide for your task: explore code, understand a change, review it, verify it, look up history or connect your tools.",
  install:
    "Install the Ledgerful CLI with Homebrew, Scoop, winget, prebuilt binaries, or a source build. Verify the binary and run your first scan.",
  architecture:
    "What Ledgerful reads, analyzes, and produces entirely on your machine, then the three Ledgerful surfaces: local engine and CLI, embedded loopback dashboard, public web, and the planned hosted control plane. Local-first data flow, opt-in telemetry.",
  docs: "Install, verify, and operate Ledgerful without confusing local tooling with hosted features.",
  pricing: "Ledgerful editions with explicit available, beta, and planned states.",
  trust: "Local-first data flow, telemetry, sync, SOC 2-style export, and future hosted boundaries.",
  changelog: "Public web, local engine, dashboard, and hosted-control-plane milestones.",
  waitlist: "Get launch announcements and changelog updates from Ledgerful. Double opt-in, no purchase required.",
  docsCli:
    "Install the Ledgerful CLI with Homebrew, Scoop, cargo binstall, or a Cargo source build, then run your first scan.",
  docsDashboard: "Launch the local dashboard and inspect revision-bound Git changes, baseline comparisons, and captured verification attempts.",
  docsMcp: "Connect the Ledgerful MCP stdio server to use capped change context, advisory architecture proposals, and other local tools.",
  docsGithubAction: "Add Ledgerful risk comments to GitHub pull requests with the GitHub Action.",
  docsCompliance: "Export local SOC 2-style evidence as a signed ZIP from the Ledgerful dashboard.",
  docsSync: "Set up local team sync with signed, encrypted bundles over a dir:// transport.",
  docsReleases: "Verify Ledgerful release checksums and run the local health report.",
  docsSoc2Mapping:
    "A draft mapping of Ledgerful's framework-agnostic evidence to named SOC 2 controls. Draft — pending design-partner validation. Not a certification or compliance attestation.",
  docsPolicyCheck:
    "Run ledgerful policy check to gate merges on declared named rules. Offline evaluation, base-branch policy in CI, JSON machine contract — not a compliance certificate.",
  docsSearch:
    "Find code and text in the indexed repository by name, words or pattern, and search recorded decisions in the signed ledger. Includes versioned examples and known limits.",
  docsChangeReview:
    "Follow one commit in a sample invoice-service repository from the edit to the impact scan, dependency comparison, executed checks and signed record. Shows what remains unknown.",
  docsCodingAgents:
    "Connect Claude Code or Codex to Ledgerful's MCP server on a sample repository. See a recorded local run, with tool calls made by a script, that checks a project rule before an edit and the indexed code after it.",
  docsGoldenPath:
    "Self-guided proof loop: install, run ledgerful demo --keep, see cryptographic VALID (signatures + chain + against-export), open the DEMO evidence zip. Two clocks (T_proof vs T_first), DEMO honesty, not a compliance verdict.",
  docsSecurity:
    "Deep security architecture for Ledgerful's local-first model: reads and writes boundary, loopback token auth, signing and key storage, release verification, opt-in telemetry schema, threat model, and responsible disclosure.",
  ledger:
    "Ledgerful's development change ledger, published as a redacted, signed sample. Offline v1 Ed25519 verify in the browser; v2 rows honesty-fence redacted re-verify (local CLI for full provenance).",
};
