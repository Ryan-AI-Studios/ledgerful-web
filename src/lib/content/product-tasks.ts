import { askCaveat } from "./pillars";

/**
 * Task grouping for /product (track 0680). This file holds task names, order,
 * commands and links. It copies no capability sentence and no release number:
 * the page looks descriptions up from docs.ts (docTopics), docs-pages.ts
 * (mcpTools) and pillars.ts. A note or intro carries the place its words come
 * from in `basis`; tests/e2e/product-tasks.spec.ts checks the structure.
 */

export type ProductSource =
  | { kind: "topic"; title: string }
  | { kind: "tool"; name: string }
  | { kind: "text"; text: string }
  | { kind: "pillar"; id: "impact" | "dependencies" | "checks" | "reason"; sentence?: number };

export type ProductNote = { text: string; basis: string };

export type ProductLink = { href: string; label: string };

export type ProductEntry = {
  id: string;
  task: string;
  /** docTopics title that supplies the availability pill and the guide path. */
  topic: string;
  summary: ProductSource;
  commands: string[];
  note?: ProductNote;
  links: ProductLink[];
  /** Ids from scripts/data/released-capabilities.json. Never rendered. */
  capabilityIds: string[];
};

export type ProductGroupId =
  | "explore"
  | "understand"
  | "review"
  | "verify"
  | "remember"
  | "integrate";

export type ProductGroup = {
  id: ProductGroupId;
  label: string;
  question: string;
  intro: ProductNote;
  entries: ProductEntry[];
};

/** Splits a pillar description into sentences, keeping each full stop. */
export function pillarSentences(description: string): string[] {
  const parts = description.split(". ");
  return parts.map((part, index) => (index < parts.length - 1 ? `${part}.` : part));
}

export const productGroups: ProductGroup[] = [
  {
    id: "explore",
    label: "Explore",
    question: "Where is it, and what can I ask about it?",
    intro: {
      text: "Core analysis and evidence run on your machine. Model-assisted features use the endpoints you configure.",
      basis: "src/app/page.tsx, heading text of the What Ledgerful does section",
    },
    entries: [
      {
        id: "search-index",
        task: "Find code by name, words or pattern",
        topic: "Code search",
        summary: {
          kind: "text",
          text: "Find code and text in the indexed repository by name, words or pattern. Add --auto-index to refresh a stale index first.",
        },
        commands: ['ledgerful search <name>', 'ledgerful search --regex "<pattern>"'],
        note: {
          text: "To search the signed provenance records alone, see Remember.",
          basis: "docs-pages.ts mcpTools: ledger_search description (Search the recorded decisions in the signed ledger, not the code.)",
        },
        links: [
          { href: "/docs/search", label: "Open the code search guide" },
          { href: "#remember", label: "Search signed records" },
        ],
        capabilityIds: ["cli.search", "cli-mode.search.regex", "cli-mode.search.auto-index"],
      },
      {
        id: "ask-repository",
        task: "Ask a question about the repository",
        topic: "MCP setup",
        summary: { kind: "tool", name: "ask" },
        commands: ["ledgerful ask"],
        note: { text: askCaveat, basis: "pillars.ts askCaveat" },
        links: [{ href: "/docs/mcp", label: "Open the MCP guide" }],
        capabilityIds: ["cli.ask", "mcp.ask"],
      },
    ],
  },
  {
    id: "understand",
    label: "Understand",
    question: "What does this change touch?",
    intro: {
      text: "Scan the changed files. Save a baseline before an edit when you want to compare dependencies after it.",
      basis: "docs-pages.ts mcpTools scan description (risk scan on changed files); /docs/dependency-baselines hero: save the observed dependency graph before an edit, then compare",
    },
    entries: [
      {
        id: "scan-changes",
        task: "Scan the changed files",
        topic: "CLI install and smoke test",
        summary: { kind: "pillar", id: "impact", sentence: 0 },
        commands: ["ledgerful scan"],
        links: [{ href: "/docs/cli", label: "First commands in the CLI guide" }],
        capabilityIds: ["cli.scan"],
      },
      {
        id: "compare-dependencies",
        task: "Compare dependencies before and after an edit",
        topic: "Dependency baselines and architecture checks",
        summary: { kind: "topic", title: "Dependency baselines and architecture checks" },
        commands: [
          "ledgerful index",
          "ledgerful baseline create",
          "ledgerful baseline compare",
          "ledgerful architecture check",
          "ledgerful architecture propose",
        ],
        note: {
          text: "architecture propose estimates one added call and is advisory. Check the actual edit after you commit and index it.",
          basis: "/docs/dependency-baselines, section Estimate a proposed call",
        },
        links: [{ href: "/docs/dependency-baselines", label: "Open the dependency baseline guide" }],
        capabilityIds: [
          "cli.index",
          "cli.baseline.create",
          "cli.baseline.compare",
          "cli.architecture.check",
          "cli.architecture.propose",
        ],
      },
      {
        id: "find-hotspots",
        task: "Find the files that change most",
        topic: "MCP setup",
        summary: { kind: "tool", name: "hotspots" },
        commands: ["ledgerful hotspots"],
        links: [
          { href: "/docs/cli", label: "See the command in the CLI guide" },
          { href: "/docs/mcp", label: "Open the MCP guide" },
        ],
        capabilityIds: ["cli.hotspots", "mcp.hotspots"],
      },
    ],
  },
  {
    id: "review",
    label: "Review",
    question: "What happened in this revision?",
    intro: {
      text: "Read one revision at a time, or get a capped change packet.",
      basis: "Change Evidence topic (one revision); MCP change_context description (capped change packet)",
    },
    entries: [
      {
        id: "read-revision",
        task: "Read one revision in the dashboard",
        topic: "Local dashboard and Change Evidence",
        summary: { kind: "topic", title: "Local dashboard and Change Evidence" },
        commands: ["ledgerful web start", "ledgerful change-evidence prepare"],
        links: [{ href: "/docs/dashboard#change-evidence", label: "Follow the Change Evidence walkthrough" }],
        capabilityIds: [
          "cli.web.start",
          "cli.web.stop",
          "cli.web.status",
          "cli.change-evidence.prepare",
          "cli.change-evidence.attest-baseline",
          "dashboard.ledger",
        ],
      },
      {
        id: "review-one-change",
        task: "Follow one change from edit to signed record",
        topic: "Worked example: review one change",
        summary: { kind: "topic", title: "Worked example: review one change" },
        commands: [],
        links: [{ href: "/docs/change-review", label: "Open the change review example" }],
        capabilityIds: [],
      },
      {
        id: "change-packet",
        task: "Get a change packet for a reviewer or an agent",
        topic: "MCP setup",
        summary: { kind: "tool", name: "change_context" },
        commands: ["ledgerful change-context"],
        links: [
          { href: "/docs/mcp", label: "Open the MCP guide" },
          { href: "/docs/cli", label: "First commands in the CLI guide" },
        ],
        capabilityIds: ["cli.change-context", "mcp.change_context"],
      },
    ],
  },
  {
    id: "verify",
    label: "Verify",
    question: "What was checked, and what actually ran?",
    intro: {
      text: "A suggested check is not a recorded run.",
      basis: "pillars.ts checks description; home page From change risk to evidence heading text",
    },
    entries: [
      {
        id: "plan-and-record-checks",
        task: "Plan checks and record their results",
        topic: "Local dashboard and Change Evidence",
        summary: { kind: "pillar", id: "checks", sentence: 0 },
        commands: ["ledgerful verify"],
        links: [
          { href: "/docs/dashboard#change-evidence", label: "See captured verification attempts" },
          { href: "#review", label: "Read one revision in the dashboard" },
        ],
        capabilityIds: ["cli.verify"],
      },
      {
        id: "gate-merges",
        task: "Gate merges on declared rules",
        topic: "Policy check (CI gates)",
        summary: { kind: "topic", title: "Policy check (CI gates)" },
        commands: ["ledgerful policy check"],
        links: [{ href: "/docs/policy-check", label: "Open the policy check guide" }],
        capabilityIds: ["cli.policy.check"],
      },
      {
        id: "golden-path",
        task: "Prove it yourself on a disposable repository",
        topic: "Run the demo and check the evidence",
        summary: { kind: "topic", title: "Run the demo and check the evidence" },
        commands: ["ledgerful demo"],
        note: {
          text: "The demo removes its folder when it ends. The guide shows how to keep it.",
          basis: "/docs/golden-path, section What the demo does",
        },
        links: [{ href: "/docs/golden-path", label: "Run the demo" }],
        capabilityIds: ["cli.demo"],
      },
    ],
  },
  {
    id: "remember",
    label: "Remember",
    question: "What changed here before, and why?",
    intro: {
      text: "Record the reason for a change when you commit it. Ledgerful signs the record so reviewers can check whether anyone altered it afterward.",
      basis: "pillars.ts reason description",
    },
    entries: [
      {
        id: "search-records",
        task: "Search signed records",
        topic: "MCP setup",
        summary: { kind: "tool", name: "ledger_search" },
        commands: ['ledgerful ledger search "<words>"'],
        links: [
          { href: "/docs/mcp", label: "Open the MCP guide" },
          { href: "/docs/search#decisions", label: "Read how code and ledger search differ" },
          { href: "#explore", label: "Search the local index" },
        ],
        capabilityIds: ["cli.ledger.search", "mcp.ledger_search"],
      },
      {
        id: "verify-public-ledger",
        task: "Verify a signed public ledger",
        topic: "Public ledger",
        summary: { kind: "topic", title: "Public ledger" },
        commands: ["ledgerful ledger export-public"],
        links: [
          { href: "/docs/public-ledger", label: "Verify a public ledger export" },
          { href: "/ledger", label: "Browse the signed sample" },
        ],
        capabilityIds: ["cli.ledger.export-public"],
      },
      {
        id: "export-evidence",
        task: "Export evidence for review",
        topic: "SOC 2-style evidence export",
        summary: { kind: "topic", title: "SOC 2-style evidence export" },
        commands: ["ledgerful export evidence"],
        links: [{ href: "/docs/compliance", label: "Open the evidence export guide" }],
        capabilityIds: ["cli.export.evidence"],
      },
    ],
  },
  {
    id: "integrate",
    label: "Integrate",
    question: "How do I connect it to my tools?",
    intro: {
      text: "Connect AI assistants and CI to the local engine.",
      basis: "docs.ts MCP setup and GitHub Action setup topic summaries",
    },
    entries: [
      {
        id: "connect-assistant",
        task: "Connect an AI assistant",
        topic: "MCP setup",
        summary: { kind: "topic", title: "MCP setup" },
        commands: ["ledgerful mcp"],
        links: [{ href: "/docs/mcp", label: "Open the MCP guide" }],
        capabilityIds: ["cli.mcp", "integration.mcp-wrapper"],
      },
      {
        id: "coding-agents",
        task: "Use Ledgerful with a coding agent",
        topic: "Use Ledgerful with coding agents",
        summary: { kind: "topic", title: "Use Ledgerful with coding agents" },
        commands: ["ledgerful mcp install"],
        links: [
          { href: "/docs/coding-agents", label: "Open the coding agents guide" },
          { href: "/docs/mcp", label: "Open the MCP guide" },
        ],
        capabilityIds: ["cli.mcp.install"],
      },
      {
        id: "pull-request-comments",
        task: "Add risk comments to pull requests",
        topic: "GitHub Action setup",
        summary: { kind: "topic", title: "GitHub Action setup" },
        commands: [],
        links: [{ href: "/docs/github-action", label: "Open the GitHub Action guide" }],
        capabilityIds: ["integration.github-action"],
      },
      {
        id: "team-sync",
        task: "Sync a team through a shared folder",
        topic: "Local team sync",
        summary: { kind: "topic", title: "Local team sync" },
        commands: ["ledgerful sync run"],
        links: [{ href: "/docs/sync", label: "Open the local team sync guide" }],
        capabilityIds: [
          "cli.sync.setup",
          "cli.sync.init",
          "cli.sync.pair",
          "cli.sync.run",
          "cli.sync.status",
          "cli.sync.verify",
          "cli.sync.log",
        ],
      },
    ],
  },
];
