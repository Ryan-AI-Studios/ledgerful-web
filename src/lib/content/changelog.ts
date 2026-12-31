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

// A `slug` on an entry keeps its published permalink after a title change.
const rawEntries: (Omit<ChangelogEntry, "slug"> & { slug?: string })[] = [
  {
    date: "2026-12-31",
    area: "Public web",
    title: "Launch facts refreshed for v0.2.28",
    state: "completed",
    details:
      "Launch facts now reflect GitHub Latest v0.2.28 and npm @ledgerful/mcp-server 0.1.37 with its v0.2.28 engine pin. On December 31 the WinGet catalog still listed Ledgerful.Ledgerful 0.2.27. Version 0.2.28 was submitted there and was not yet accepted. Homebrew and Scoop have 0.2.28. The invoice example, the search guide, the coding agent examples and the policy check sample were captured again with v0.2.28.",
  },
  {
    date: "2026-12-31",
    area: "Local engine",
    title: "Ledgerful 0.2.28: more callers found, clearer refusals",
    state: "completed",
    details:
      "Changes name more of their callers. Go calls such as cart.New() are followed into other packages, Go method calls follow the written type of their receiver, and a call of a function written once per operating system reaches each version. Java calls follow the written type into other files, and C and C++ calls go to the definition. Python, TypeScript and JavaScript link more class method calls, such as self.db.fetch() and this.repo.save(). A TypeScript or JavaScript route with its handler written in place is listed as affected when the handler calls what you edited. A refused commit now names the pending transactions or unrecorded changes that block it, with the command that closes them. The quick check finds tests/test_cart.py for shop/cart.py in a Python project and tests under test/ for a node --test script, and it now refuses a code change it cannot judge instead of passing it. A failed command says what to do next where there is advice to give. After you update, run ledgerful index --analyze-graph once. The reported risk level can change.",
  },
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
      "Launch facts now reflect GitHub Latest v0.2.20, npm @ledgerful/mcp-server 0.1.29 (engine pin v0.2.20), and the winget catalog showing 0.2.20 on December 8, 2026 after the VCRedist dependency correction merged.",
  },
  {
    date: "2026-11-30",
    area: "Public web",
    title: "Launch facts refreshed for v0.2.19",
    state: "completed",
    details:
      "Install and trust documentation now reflect release v0.2.19 and npm wrapper 0.1.28 (engine pin v0.2.19). The Windows winget catalog showed 0.2.19 on November 30, 2026, so the note that the catalog was behind is gone.",
  },
  {
    date: "2026-11-21",
    area: "Public web",
    title: "Launch facts refreshed for v0.2.18",
    state: "completed",
    details:
      "Install and trust documentation now reflect release v0.2.18 and npm wrapper 0.1.27. The Windows winget catalog showed 0.2.18 on November 21, 2026. The Action guide gives the pinned commit’s engine default separately from its explicit v0.2.18 example.",
  },
  {
    date: "2026-09-18",
    area: "Public web",
    title: "Site updated for v0.2.14",
    slug: "2026-09-18-claim-currency-v0-2-14",
    state: "completed",
    details:
      "The site now describes v0.2.14, the latest GitHub release, with npm @ledgerful/mcp-server 0.1.23 (engine pin v0.2.14). The community WinGet catalog was measured on 0.2.13 on September 18, so the site did not yet list 0.2.14 there. The GitHub Action guide pins a newer commit. Dated examples captured from a real v0.2.12 run stay.",
  },
  {
    date: "2026-09-06",
    area: "Public web",
    title: "Site updated for v0.2.12, examples captured again",
    slug: "2026-09-06-claim-currency-v0-2-12-and-exhibit-re-capture",
    state: "completed",
    details:
      "The site now describes the engine measured on v0.2.12, with npm @ledgerful/mcp-server 0.1.21 (engine pin v0.2.12). The home, install and architecture examples of the verification plan, doctor, version and health checks were captured again on Docker Ubuntu 24.04. The community WinGet catalog was measured on 0.2.12 (microsoft/winget-pkgs #430322 merged September 6). The GitHub Action guide pins a newer commit.",
  },
  {
    date: "2026-09-02",
    area: "Public web",
    title: "Winget live at 0.2.11",
    state: "completed",
    details:
      "The community WinGet catalog has 0.2.11 (microsoft/winget-pkgs #423248 merged August 26). The install and command line pages no longer say that it is behind. A catalog search can trail a merge by minutes or hours.",
  },
  {
    date: "2026-08-24",
    area: "Public web",
    title: "Site updated for v0.2.11, examples captured again",
    slug: "2026-08-24-claim-currency-v0-2-11-and-exhibit-re-capture",
    state: "completed",
    details:
      "The site now describes engine v0.2.11, with npm @ledgerful/mcp-server 0.1.20 (engine pin v0.2.11). The home, install and architecture examples were captured again on Docker Ubuntu 24.04, where doctor now folds its minor findings. The community WinGet catalog was behind: it was measured on 0.2.10, and the newer version was still waiting for review (#423248). The GitHub Action default moved to v0.2.11.",
  },
  {
    date: "2026-08-20",
    area: "Public web",
    title: "Site updated for v0.2.10, examples captured again",
    slug: "2026-08-20-claim-currency-v0-2-10-and-exhibit-re-capture",
    state: "completed",
    details:
      "The site now describes engine v0.2.10, with npm @ledgerful/mcp-server 0.1.19 (engine pin v0.2.10). The home, install and architecture examples were captured again on Docker Ubuntu 24.04, where doctor now folds its minor findings. The community WinGet catalog has the older 0.2.10 line, which matches the latest release at that date. The GitHub Action default was already v0.2.10.",
  },
  {
    date: "2026-08-19",
    area: "Public web",
    title: "Site updated for v0.2.9, examples captured again",
    slug: "2026-08-19-claim-currency-v0-2-9-and-exhibit-re-capture",
    state: "completed",
    details:
      "The site now describes engine v0.2.9, with npm @ledgerful/mcp-server 0.1.18 (engine pin v0.2.9). The home, install and architecture examples were captured again on Docker Ubuntu 24.04, where doctor now folds its minor findings. The community WinGet catalog was behind, with an older 0.2.7 as the last merged version. The GitHub Action default was unchanged.",
  },
  {
    date: "2026-08-11",
    area: "Public web",
    title: "Site updated for v0.2.8, examples captured again",
    slug: "2026-08-11-claim-currency-v0-2-8-and-exhibit-re-capture",
    state: "completed",
    details:
      "The site now describes engine v0.2.8, with npm @ledgerful/mcp-server 0.1.17 (engine pin v0.2.8). The home, install and architecture examples were captured again on Docker Ubuntu 24.04, where doctor now folds its minor findings. The GitHub Action default was unchanged.",
  },
  {
    date: "2026-08-10",
    area: "Public web",
    title: "Site updated and examples captured again",
    slug: "2026-08-10-claim-currency-and-exhibit-re-capture",
    state: "completed",
    details:
      "The site now describes the engine measured on v0.2.7, with npm @ledgerful/mcp-server 0.1.16 (engine pin v0.2.7). The home, install and architecture examples of the verification plan, doctor, version and health checks were captured again on Docker Ubuntu 24.04.",
  },
  {
    date: "2026-07-29",
    area: "Public web",
    title: "Site updated and public GitHub Action documented",
    slug: "2026-07-29-claim-currency-and-public-action-0103",
    state: "completed",
    details:
      "The site now describes the engine measured on v0.2.3, with npm @ledgerful/mcp-server 0.1.12 (engine pin v0.2.3). The GitHub Action guide now gives the public Ryan-AI-Studios/ledgerful-action install path and says which version it pins. A check on weekdays and after each change to the site reports when its release facts no longer match what is published, or when it could not tell.",
  },
  {
    date: "2026-07-21",
    area: "Public web",
    title: "A guide to run the demo and check the evidence",
    slug: "2026-07-21-golden-path-proof-loop-page",
    state: "completed",
    details:
      "A new page at /docs/golden-path takes you from installing to running ledgerful demo --keep, seeing CRYPTO VALID and opening the DEMO evidence zip. It says that the demo uses observe mode and disposable keys, lists what to check, and links the commercial license request and the public ledger.",
  },
  {
    date: "2026-07-19",
    area: "Public web",
    title: "Policy as code (CI gates) documented",
    state: "completed",
    details:
      "The trust page and /docs/policy-check describe ledgerful policy check: named rules, the base branch constraint in CI, the permissions it needs, and what it does not prove. It checks declared rules over the ledger you give it. It is not a certification.",
  },
  {
    date: "2026-06-26",
    area: "Public web",
    title: "Public site baseline",
    state: "in progress",
    details:
      "The first version of this site: home, documentation, pricing, trust and changelog pages.",
  },
  {
    date: "2026-06-25",
    area: "Local engine",
    title: "Commercial roadmap snapshot",
    state: "completed",
    details:
      "The roadmap confirms the local engine, command line, local server APIs, local SOC 2-style export, MCP, GitHub Action and the first part of team sync.",
  },
  {
    date: "2026-06-25",
    area: "Dashboard app",
    title: "Embedded dashboard remains separate",
    state: "completed",
    details:
      "The dashboard is still a separate app that ships inside the Ledgerful program. It does not run this website.",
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
  slug: entry.slug ?? changelogSlug(entry.date, entry.title),
}));

const slugSet = new Set(changelogEntries.map((e) => e.slug));
if (slugSet.size !== changelogEntries.length) {
  throw new Error("changelogEntries: duplicate slug derived from date+title");
}
