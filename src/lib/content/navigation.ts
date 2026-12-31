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
  alt: "Ledgerful: review Git changes on your machine. Ledgerful v0.2.28 Hotspots dashboard risk table for a sample invoice-service repo.",
};

export const mainNavigation = [
  { href: "/product", label: "Product" },
  { href: "/demo", label: "Demo" },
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
  notFound: "This address has no page on the Ledgerful website.",
  home: "Ledgerful is a command-line tool for reviewing Git changes. See which code depends on what you changed, run checks and keep a signed record, locally.",
  product:
    "Find the guide for your task: explore code, understand a change, review a revision, verify checks, look up history or connect your tools.",
  demo: "Follow one change in a small shop project, from setup to signed records. Real captured commands and output, with nothing to install.",
  install:
    "Install Ledgerful with Homebrew, Scoop or winget, from release binaries, or from source. Then check the install and run your first scan.",
  architecture:
    "How Ledgerful turns a diff and a local index into an impact report, what it saves under .ledgerful/, and which optional settings send data.",
  docs: "Guides to install the CLI, review a change, use the local dashboard, connect AI assistants and CI, export evidence and verify releases.",
  pricing: "What Ledgerful costs: free qualifying use, commercial license prices, and which features are available, Beta or planned.",
  trust:
    "What runs locally, where signing keys are stored, how records are signed, telemetry (off by default) and how to report a security issue.",
  changelog: "Release notes for the Ledgerful website, engine and dashboard, and the planned hosted control plane.",
  waitlist: "Get Ledgerful product updates and changelog announcements by email. You confirm from your inbox. No purchase needed.",
  docsCli:
    "Install the CLI with Homebrew, Scoop, winget, cargo binstall or from source, then check the install and run your first scan.",
  docsDashboard: "Start the local dashboard and inspect one Git revision: its changes, baseline comparison, and recorded verification attempts.",
  docsMcp: "Connect Claude Code, Codex or another MCP client to Ledgerful's local stdio server for change context, code search and other tools.",
  docsGithubAction: "Add a Ledgerful risk report to GitHub pull requests with the self-hosted GitHub Action, and pin both the Action and engine versions.",
  docsCompliance: "Export local SOC 2-style evidence as a signed ZIP from the Ledgerful dashboard for your auditor or reviewer.",
  docsSync: "Set up local team sync with signed, encrypted bundles in a directory you control over the dir:// transport. Sync is Beta and off by default.",
  docsReleases: "Check a Ledgerful download against its SHA-256 checksum, then run ledgerful doctor for an environment and index health report.",
  docsSoc2Mapping:
    "Draft mapping of Ledgerful's evidence to named SOC 2 controls, awaiting design-partner validation. Not a certification or attestation.",
  docsPolicyCheck:
    "Gate merges on rules you declare with ledgerful policy check: the rules, CI permissions, base-branch policy and JSON output.",
  docsSearch:
    "Find code by name, words, or pattern in the local index, and search recorded decisions in the signed ledger. Includes examples and limits.",
  docsChangeReview:
    "Follow one commit in a sample invoice service from the edit to the impact scan, dependency comparison, checks and signed record.",
  docsCodingAgents:
    "Connect Claude Code or Codex to Ledgerful's MCP server on a sample repository and see a scripted run check a project rule before an edit.",
  docsGoldenPath:
    "Run a demo from an installed binary, check the cryptographic VALID result for signatures, chain and export, and open the DEMO evidence zip.",
  docsSecurity:
    "What each surface reads and writes, how the dashboard token works, where signing keys live, and which fields opt-in telemetry sends.",
  docsPublicLedger:
    "How to check Ledgerful's public ledger entries, what the checks do not show, and the limits for version 2 entries.",
  ledger:
    "Ledgerful's published ledger entries with date, summary and risk level. The browser fully checks signed version 1 entries, not version 2.",
};
