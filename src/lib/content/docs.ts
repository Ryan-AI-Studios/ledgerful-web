import type { Deployment, Maturity } from "./features";
import { mcpTools } from "./docs-pages";
import { launchTruth } from "./launch-facts";

export type DocTopic = {
  title: string;
  maturity: Maturity;
  deployment: Deployment;
  pillar?: "track" | "assess" | "prove" | "ask";
  summary: string;
  nextAction: string;
  href?: string;
};

export const docTopics: DocTopic[] = [
  {
    title: "CLI install and smoke test",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "track",
    summary:
      "Install the Ledgerful CLI from a release binary or source, then run your first scan to confirm it works.",
    nextAction: "Build from source or download a release binary; run a smoke test.",
    href: "/docs/cli",
  },
  {
    title: "Code search",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "ask",
    summary:
      "Find a definition, its uses, or a recorded decision. Search code by name, words or pattern, and search recorded decisions in the signed ledger.",
    nextAction: "Run ledgerful search or ledgerful ledger search.",
    href: "/docs/search",
  },
  {
    title: "Worked example: review one change",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "assess",
    summary:
      "Follow one commit in a sample invoice service from the edit to the impact scan, dependency comparison, executed checks and signed record. Shows what remains unknown.",
    nextAction: "Walk through one change from edit to signed record.",
    href: "/docs/change-review",
  },
  {
    title: "Use Ledgerful with coding agents",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "assess",
    summary:
      "Connect Claude Code or Codex to the MCP server on a sample repository. A recorded local run, with tool calls made by a script, checks a project rule before an edit and the indexed code after it.",
    nextAction: "Connect your coding agent and try the example prompt.",
    href: "/docs/coding-agents",
  },
  {
    title: "Golden path (prove it yourself)",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "prove",
    summary:
      "Self-guided magic moment: demo --keep → cryptographic VALID (signatures + chain + against-export) → openable DEMO evidence zip. CLI-only; not a compliance verdict.",
    nextAction: "Run the golden path and check the skeptic exit-criteria.",
    href: "/docs/golden-path",
  },
  {
    title: "Local dashboard and Change Evidence",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "track",
    summary:
      "Open the loopback dashboard and use the public walkthrough to inspect a change, a named baseline comparison, and captured verification attempts for the same revision.",
    nextAction: "Run the Change Evidence walkthrough.",
    href: "/docs/dashboard",
  },
  {
    title: "MCP setup",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "ask",
    summary: `Connect a local MCP server with ${mcpTools.length} tools, including capped change context and advisory architecture proposals. ${launchTruth.facts.mcpPackage.note}`,
    nextAction: "Install via npx or npm install; configure your MCP client.",
    href: "/docs/mcp",
  },
  {
    title: "Dependency baselines and architecture checks",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "assess",
    summary: "Compare observed dependencies before and after a change, assess configured boundaries and cycles, and check what the index can support.",
    nextAction: "Inspect dependency evidence and compare a named baseline.",
    href: "/docs/dependency-baselines",
  },
  {
    title: "GitHub Action setup",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "assess",
    summary: launchTruth.facts.githubAction.note,
    nextAction:
      "Pin Ryan-AI-Studios/ledgerful-action and ledgerful-version in your workflow; see /docs/github-action.",
    href: "/docs/github-action",
  },
  {
    title: "SOC 2-style evidence export",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "prove",
    summary:
      "Local daemon can generate a ZIP with signed manifest, ledger CSV, verification history, and ADRs.",
    nextAction: "Keep this framed as a local export, not a hosted SOC 2 portal.",
    href: "/docs/compliance",
  },
  {
    title: "Security architecture",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "prove",
    summary:
      "Deep local-first security model: data boundary, token auth, signing and keys, release verification, telemetry schema, threat model, and responsible disclosure.",
    nextAction: "Read the security architecture when reviewing trust posture in depth.",
    href: "/docs/security",
  },
  {
    title: "SOC 2 control-evidence mapping",
    maturity: "planned",
    deployment: "runs-locally",
    pillar: "prove",
    summary:
      "A draft mapping of Ledgerful's evidence to named SOC 2 controls is pending design-partner validation.",
    nextAction:
      "The draft is currently unavailable on the public site.",
  },
  {
    title: "Local team sync",
    maturity: "beta",
    deployment: "runs-locally",
    pillar: "track",
    summary:
      "Team sync foundation uses signed/encrypted local-first bundles and dir:// transport.",
    nextAction: "Document setup and recovery once the product workflow is finalized.",
    href: "/docs/sync",
  },
  {
    title: "Release verification",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "prove",
    summary: `Verify the ${launchTruth.facts.release.tag} release binary with its SHA-256 checksum and run the local health report.`,
    nextAction: "Download the release and verify the SHA-256 checksum.",
    href: "/docs/releases",
  },
  {
    title: "Public ledger",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "prove",
    summary:
      "Ledgerful's own development ledger, published as a redacted, signed, browser-verifiable bundle at /ledger.",
    nextAction: "Open the public ledger page to verify entries in your browser.",
    href: "/docs/public-ledger",
  },
  {
    title: "Policy check (CI gates)",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "assess",
    summary:
      "ledgerful policy check evaluates declared named rules against PR/diff/ledger state and exits nonzero on violation. Offline; base-branch policy is bypass-proof in CI.",
    nextAction: "Read the rule set, CI permissions model, and honest limits.",
    href: "/docs/policy-check",
  },
];
