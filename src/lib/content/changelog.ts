export type ChangelogEntry = {
  date: string;
  area: "Public web" | "Local engine" | "Dashboard app" | "Hosted control plane";
  title: string;
  state: "completed" | "in progress" | "planned";
  details: string;
  /** Stable permalink fragment: date + slugified title (0097 Atom feed). */
  slug: string;
};

/** Deterministic slug: date + slugified title (lowercase, non-alnum → `-`). */
export function changelogSlug(date: string, title: string): string {
  const datePart = date
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const titlePart = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${datePart}-${titlePart}`;
}

const rawEntries: Omit<ChangelogEntry, "slug">[] = [
  {
    date: "2026-12-29",
    area: "Public web",
    title: "Launch facts refreshed for v0.2.27",
    state: "completed",
    details:
      "Launch facts now reflect GitHub Latest v0.2.27 and npm @ledgerful/mcp-server 0.1.36 with its v0.2.27 engine pin. On December 29 the WinGet catalog still listed Ledgerful.Ledgerful 0.2.26. Version 0.2.27 was submitted there and has since been accepted. Homebrew and Scoop have 0.2.27. The first command of the new release upgrades the project database to schema 65, so update every copy on the computer. The invoice example, the search guide and the coding agent examples were captured again with v0.2.27.",
  },
  {
    date: "2026-12-25",
    area: "Public web",
    title: "Launch facts refreshed for v0.2.26",
    state: "completed",
    details:
      "Launch facts now reflect GitHub Latest v0.2.26 and npm @ledgerful/mcp-server 0.1.35 with its v0.2.26 engine pin. Early on December 25 (UTC), the WinGet catalog still listed Ledgerful.Ledgerful 0.2.25. It listed 0.2.26 later that day. The first command of the new release upgrades the project database to schema 64, so update every copy on the computer. The invoice example was captured again with v0.2.26.",
  },
  {
    date: "2026-12-18",
    area: "Public web",
    title: "Launch facts refreshed for v0.2.25",
    state: "completed",
    details:
      "Launch facts now reflect GitHub Latest v0.2.25 and npm @ledgerful/mcp-server 0.1.34 with its v0.2.25 engine pin. Earlier on December 18, the WinGet catalog listed 0.2.24. After microsoft/winget-pkgs#510108 merged, the catalog listed Ledgerful.Ledgerful 0.2.25. Its Windows x64 download and SHA-256 checksum match the GitHub release.",
  },
  {
    date: "2026-12-12",
    area: "Public web",
    title: "Launch facts refreshed for v0.2.24",
    state: "completed",
    details:
      "Launch facts now reflect GitHub Latest v0.2.24 and npm @ledgerful/mcp-server 0.1.33 with its v0.2.24 engine pin. The npm wrapper installs the pinned CLI automatically on Windows x64. The community WinGet catalog lists Ledgerful.Ledgerful 0.2.24 after #504272 merged.",
  },
  {
    date: "2026-12-12",
    area: "Public web",
    title: "Launch facts refreshed for v0.2.23",
    state: "completed",
    details:
      "Launch facts now reflect GitHub Latest v0.2.23 and npm @ledgerful/mcp-server 0.1.32 with its v0.2.23 engine pin. The MCP guide links to the Windows CLI installer and explains how to use its executable with the npm wrapper. The community WinGet 0.2.23 submission was later closed as superseded.",
  },
  {
    date: "2026-12-11",
    area: "Public web",
    title: "Launch facts refreshed for v0.2.21",
    state: "completed",
    details:
      "Checked-in release facts now reflect GitHub Latest v0.2.21 and npm @ledgerful/mcp-server 0.1.30 (engine pin v0.2.21). Earlier on December 11, 2026, the community winget catalog was measured on 0.2.20. After microsoft/winget-pkgs #503659 merged, the catalog listed Ledgerful.Ledgerful 0.2.21.",
  },
  {
    date: "2026-12-08",
    area: "Public web",
    title: "Launch facts refreshed for v0.2.20",
    state: "completed",
    details:
      "Launch facts now reflect GitHub Latest v0.2.20, npm @ledgerful/mcp-server 0.1.29 (engine pin v0.2.20), and the winget catalog showing 0.2.20 on December 8, 2026 after the VCRedist dependency correction merged. The refresh is a data-only change checked in without a Vercel build, because a facts-only diff must not promote the site while the separate production CSP recovery is still open.",
  },
  {
    date: "2026-11-30",
    area: "Public web",
    title: "Launch facts refreshed for v0.2.19",
    state: "completed",
    details:
      "Install and trust documentation now reflect release v0.2.19 and npm wrapper 0.1.28 (engine pin v0.2.19). The Windows winget catalog showed 0.2.19 on November 30, 2026, so the lag copy is gone. The launch-truth drift check now also runs on pull requests: it stays advisory there, because it compares against external publication state that a pull request cannot control.",
  },
  {
    date: "2026-11-21",
    area: "Public web",
    title: "Launch facts refreshed for v0.2.18",
    state: "completed",
    details:
      "Install and trust documentation now reflect release v0.2.18 and npm wrapper 0.1.27. The Windows winget catalog showed 0.2.18 on November 21, 2026. The Action guide gives the pinned commit’s engine default separately from its explicit v0.2.18 example. Launch truth checks now report stale verification dates separately from publication drift.",
  },
  {
    date: "2026-09-18",
    area: "Public web",
    title: "Claim currency: v0.2.14",
    state: "completed",
    details:
      "Present-tense site claims refreshed to GitHub Latest v0.2.14. npm @ledgerful/mcp-server is the live registry pair 0.1.23 / engine pin v0.2.14. Community winget measured on 0.2.13 (search 2026-09-18); do not claim 0.2.14 until search shows it. Action uses pin updated to #18 squash SHA. Dated exhibits captured from a real v0.2.12 run kept (0103/0178).",
  },
  {
    date: "2026-09-06",
    area: "Public web",
    // historical measured on - title token kept; hygiene allowlist only
    title: "Claim currency: v0.2.12 and exhibit re-capture",
    state: "completed",
    details:
      "Present-tense site claims refreshed to engine measured on v0.2.12 and npm @ledgerful/mcp-server 0.1.21 (engine pin v0.2.12; GH MCP tarball aligned). Homepage/install/architecture verification-plan and doctor/version/verify-health exhibits re-captured on Docker Ubuntu 24.04. Community winget measured on 0.2.12 (microsoft/winget-pkgs #430322 merged 2026-09-06). Action uses pin updated to #15 merge SHA.",
  },
  {
    date: "2026-09-02",
    area: "Public web",
    // historical measured on — title token kept; hygiene allowlist only
    title: "Winget live at 0.2.11",
    state: "completed",
    // historical measured on — details token kept
    details:
      "Present-tense site claims: community winget is live at 0.2.11 (microsoft/winget-pkgs #423248 merged 2026-08-26). Launch-facts, install, and CLI docs drop the lag copy. History: older leftover #415913 merged / older leftover #416853 closed-superseded. Community search can lag a merge by minutes–hours.",
  },
  {
    date: "2026-08-24",
    area: "Public web",
    // historical measured on — title token kept; hygiene allowlist only
    title: "Claim currency: v0.2.11 and exhibit re-capture",
    state: "completed",
    // historical measured on — details token kept; hygiene allowlist only
    details:
      "Present-tense site claims refreshed to engine v0.2.11 and npm @ledgerful/mcp-server 0.1.20 (engine pin v0.2.11; GH MCP tarball aligned). Homepage/install/architecture verification-plan and doctor/version/verify-health exhibits re-captured on Docker Ubuntu 24.04 with default doctor progressive disclosure (hygiene collapse). Community winget advertised with lag (last merged predates Latest, measured on 0.2.10; version PR #423248 OPEN). Action default ledgerful-version and uses pin updated to v0.2.11 / #13 merge SHA.",
  },
  {
    date: "2026-08-20",
    area: "Public web",
    // historical measured on — title token kept; hygiene allowlist only
    title: "Claim currency: v0.2.10 and exhibit re-capture",
    state: "completed",
    // historical measured on — details token kept; hygiene allowlist only
    details:
      "Present-tense site claims refreshed to engine v0.2.10 and npm @ledgerful/mcp-server 0.1.19 (engine pin v0.2.10; GH MCP tarball aligned). Homepage/install/architecture verification-plan and doctor/version/verify-health exhibits re-captured on Docker Ubuntu 24.04 with default doctor progressive disclosure (hygiene collapse). Community winget advertised as live at older 0.2.10 matching Latest. Action default ledgerful-version already v0.2.10.",
  },
  {
    date: "2026-08-19",
    area: "Public web",
    // historical measured on — title token kept; hygiene allowlist only
    title: "Claim currency: v0.2.9 and exhibit re-capture",
    state: "completed",
    // historical measured on — details token kept; hygiene allowlist only
    details:
      "Present-tense site claims refreshed to engine v0.2.9 and npm @ledgerful/mcp-server 0.1.18 (engine pin v0.2.9; GH MCP tarball aligned). Homepage/install/architecture verification-plan and doctor/version/verify-health exhibits re-captured on Docker Ubuntu 24.04 with default doctor progressive disclosure (hygiene collapse). Community winget advertised with lag (older last-merged 0.2.7; older open 0.2.8 and 0.2.9 PRs). Action default ledgerful-version residual v0.2.1 honesty retained.",
  },
  {
    date: "2026-08-11",
    area: "Public web",
    // historical measured on — title token kept; hygiene allowlist only
    title: "Claim currency: v0.2.8 and exhibit re-capture",
    state: "completed",
    // historical measured on — details token kept; hygiene allowlist only
    details:
      "Present-tense site claims refreshed to engine v0.2.8 and npm @ledgerful/mcp-server 0.1.17 (engine pin v0.2.8; GH MCP tarball aligned). Homepage/install/architecture verification-plan and doctor/version/verify-health exhibits re-captured on Docker Ubuntu 24.04 with default doctor progressive disclosure (hygiene collapse). Action default ledgerful-version residual v0.2.1 honesty retained.",
  },
  {
    date: "2026-08-10",
    area: "Public web",
    title: "Claim currency and exhibit re-capture",
    state: "completed",
    details:
      "Present-tense site claims refreshed (measured on engine v0.2.7) and npm @ledgerful/mcp-server 0.1.16 (engine pin v0.2.7; GH MCP tarball aligned). Homepage/install/architecture verification-plan and doctor/version/verify-health exhibits re-captured on Docker Ubuntu 24.04. Capture-hygiene forbids obsolete currency-lie verification-plan captions. Action default ledgerful-version residual v0.2.1 honesty retained.",
  },
  {
    date: "2026-07-29",
    area: "Public web",
    title: "Claim currency and public Action (0103)",
    state: "completed",
    details:
      "Present-tense site claims refreshed (measured on engine v0.2.3) and npm @ledgerful/mcp-server 0.1.12 (engine pin v0.2.3). GitHub Action docs corrected to the public Ryan-AI-Studios/ledgerful-action install path with pin honesty. Live launch-truth gate now distinguishes drift (exit 1) from transport UNVERIFIED (exit 2) and runs on weekday schedule + dispatch + main push.",
  },
  {
    date: "2026-07-21",
    area: "Public web",
    title: "Golden-path proof loop page",
    state: "completed",
    details:
      "New /docs/golden-path: self-guided install → demo --keep → CRYPTO VALID → openable DEMO evidence zip. Two clocks (T_proof vs T_first) pinned from engine measurements, DEMO/observe/disposable-key honesty, skeptic checklist, commercial request CTA, public ledger as post-success only.",
  },
  {
    date: "2026-07-19",
    area: "Public web",
    title: "Policy as code (CI gates) documented",
    state: "completed",
    details:
      "Trust section and /docs/policy-check for ledgerful policy check: named rules, base-branch CI constraint, permissions model, and honest-limit language (declared rules over the presented ledger — not certification).",
  },
  {
    date: "2026-06-26",
    area: "Public web",
    title: "Public site baseline",
    state: "in progress",
    details:
      "Initial marketing, docs, pricing, trust, changelog, SEO, and verification baseline for this repo.",
  },
  {
    date: "2026-06-25",
    area: "Local engine",
    title: "Commercial roadmap snapshot",
    state: "completed",
    details:
      "Roadmap confirms the local engine, CLI, daemon APIs, local SOC 2-style export, MCP path, GitHub Action path, and team sync foundation.",
  },
  {
    date: "2026-06-25",
    area: "Dashboard app",
    title: "Embedded dashboard remains separate",
    state: "completed",
    details:
      "The dashboard app remains a static export embedded in the local binary and does not define this public site's runtime.",
  },
  {
    date: "Planned",
    area: "Hosted control plane",
    title: "Vercel + Supabase control-plane spike",
    state: "planned",
    details:
      "Hosted tenancy, GitHub App webhooks, billing, SSO, SCIM, RBAC, and hosted audit logs are future control-plane work.",
  },
];

export const changelogEntries: ChangelogEntry[] = rawEntries.map((entry) => ({
  ...entry,
  slug: changelogSlug(entry.date, entry.title),
}));

const slugSet = new Set(changelogEntries.map((e) => e.slug));
if (slugSet.size !== changelogEntries.length) {
  throw new Error("changelogEntries: duplicate slug derived from date+title");
}
