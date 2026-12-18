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
  alt: "Ledgerful: review Git changes on your machine. Ledgerful v0.2.25 Hotspots dashboard risk table for a sample invoice-service repo.",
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
  home: "Ledgerful is a command-line tool for reviewing Git changes. It runs on your machine, shows which code depends on what you changed, suggests checks and records their results, and keeps a signed record of the change.",
  product:
    "Find the Ledgerful guide for the task you have: explore code, understand a change, review a revision, verify checks, look up history, or connect your tools.",
  install:
    "Install the Ledgerful CLI with Homebrew, Scoop, winget, prebuilt binaries, or a source build. Verify the binary and run your first scan.",
  architecture:
    "How Ledgerful turns a diff and a local index into an impact report, what it saves under .ledgerful/, and which optional settings send data.",
  docs: "Read the Ledgerful guides: install the CLI, review a change, use the local dashboard, connect AI assistants and CI, export evidence, and verify releases.",
  pricing: "Compare Ledgerful editions and licenses: what you can use for free, commercial license pricing, and which features are available, beta, or planned.",
  trust:
    "Decide whether to trust Ledgerful with your repository. See what runs locally, where keys are stored, how evidence is signed, that telemetry is off by default, and how to report a security issue.",
  changelog: "Release notes for the public web site, local engine, dashboard, and planned hosted control plane.",
  waitlist: "Get product updates and changelog announcements from Ledgerful. Double opt-in, no purchase required.",
  docsCli:
    "Install the Ledgerful CLI with Homebrew, Scoop, winget, cargo binstall, or a Cargo source build. Verify the install and run your first scan.",
  docsDashboard: "Start the local dashboard and inspect one Git revision: its changes, baseline comparison, and recorded verification attempts.",
  docsMcp: "Connect Claude Code, Codex, or another MCP client to Ledgerful's local stdio server for change context, code search, and other local tools.",
  docsGithubAction: "Add a Ledgerful risk report to GitHub pull requests with the self-hosted GitHub Action, and pin both the Action and engine versions.",
  docsCompliance: "Export local SOC 2-style evidence as a signed ZIP from the Ledgerful dashboard for your auditor or reviewer.",
  docsSync: "Set up local team sync with signed, encrypted bundles in a directory you control over the dir:// transport. Sync is Beta and off by default.",
  docsReleases: "Verify a Ledgerful release with its SHA-256 checksum and run the local ledgerful doctor environment and index health report.",
  docsSoc2Mapping:
    "A draft mapping of Ledgerful's framework-agnostic evidence to named SOC 2 controls. Draft, pending design-partner validation. Not a certification or compliance attestation.",
  docsPolicyCheck:
    "Run ledgerful policy check to gate merges on declared named rules. Read the rule set, CI permissions, base-branch policy behavior, and JSON output. Not a compliance certificate.",
  docsSearch:
    "Find code by name, words, or pattern in the local index, and search recorded decisions in the signed ledger. Includes examples, limits, and the 1,000-byte line limit.",
  docsChangeReview:
    "Follow one commit in a sample invoice-service repository from the edit to the impact scan, dependency comparison, recorded checks, and signed record. Shows what remains unknown.",
  docsCodingAgents:
    "Connect Claude Code or Codex to Ledgerful's MCP server on a sample repository. See a recorded local run, made by a script, that checks a project rule before an edit and the indexed code after it.",
  docsGoldenPath:
    "Run a disposable demo from an installed binary: ledgerful demo --keep, then check cryptographic VALID for signatures, chain, and export binding, and open the DEMO evidence zip. Reports T_proof and T_first separately. Not a compliance verdict.",
  docsSecurity:
    "Look up Ledgerful's security details: what each surface reads and writes, how the local dashboard token works, where signing keys live, and which fields opt-in telemetry sends.",
  docsPublicLedger:
    "Learn how to check Ledgerful's public ledger entries and what the checks do not show. See the published fields, the limits for version 2 entries, and how to compare the signed chain head.",
  ledger:
    "Browse Ledgerful's own published ledger entries. Each row shows a summary, date, recorded risk level and whether the entry is signed. Download the bundle or open the browser verifier.",
};
