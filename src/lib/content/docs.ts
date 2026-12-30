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
      "Install the Ledgerful CLI with Homebrew, Scoop, winget, cargo binstall, or a Cargo source build. Then check the install and run your first scan.",
    nextAction: "Install the CLI, run ledgerful --version, and scan a repository.",
    href: "/docs/cli",
  },
  {
    title: "Code search",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "ask",
    summary:
      "Find code by name, words, or pattern in the local index, and search recorded decisions in the signed ledger. Includes examples and limits.",
    nextAction: "Run ledgerful search or ledgerful ledger search.",
    href: "/docs/search",
  },
  {
    title: "Worked example: review one change",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "assess",
    summary:
      "Follow one commit in a sample invoice service from the edit to the impact scan, dependency comparison, recorded checks, and signed record. Shows what remains unknown.",
    nextAction: "Walk through one change from edit to signed record.",
    href: "/docs/change-review",
  },
  {
    title: "Use Ledgerful with coding agents",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "assess",
    summary:
      "Connect Claude Code or Codex to Ledgerful's MCP server on a sample repository. A recorded local run, with tool calls made by a script, checks a project rule before an edit and the indexed code after it.",
    nextAction: "Connect your coding agent and try the example prompt.",
    href: "/docs/coding-agents",
  },
  {
    title: "Run the demo and check the evidence",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "prove",
    summary:
      "Run a disposable demo from an installed binary. It records a signed change with synthetic data, shows cryptographic VALID for signatures, chain, and export binding, and leaves an openable DEMO evidence zip. CLI-only; not a compliance verdict.",
    nextAction: "Run the demo and check what you should see.",
    href: "/docs/golden-path",
  },
  {
    title: "Local dashboard and Change Evidence",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "track",
    summary:
      "Start the local dashboard and follow the Change Evidence walkthrough to inspect one change, a named baseline comparison, and captured verification attempts for the same revision.",
    nextAction: "Run the Change Evidence walkthrough.",
    href: "/docs/dashboard",
  },
  {
    title: "MCP setup",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "ask",
    summary: `Connect an MCP client to Ledgerful's local stdio server and its ${mcpTools.length} tools, including capped change context and advisory architecture proposals. The server is published on npm as ${launchTruth.facts.mcpPackage.name}.`,
    nextAction: "Install via npx or npm install, then configure your MCP client.",
    href: "/docs/mcp",
  },
  {
    title: "Dependency baselines and architecture checks",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "assess",
    summary:
      "Compare observed dependencies before and after a change, assess configured boundaries and cycles, and check what the index can support.",
    nextAction: "Inspect dependency evidence and compare a named baseline.",
    href: "/docs/dependency-baselines",
  },
  {
    title: "GitHub Action setup",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "assess",
    summary:
      "Add a Ledgerful risk report to pull requests with the public self-hosted Action, installed from Ryan-AI-Studios/ledgerful-action at a commit SHA.",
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
      "Export a local ZIP from the dashboard with a signed manifest, ledger CSV, verification history, and ADRs for your auditor or reviewer. This is a local export, not a hosted SOC 2 portal.",
    nextAction: "Export evidence from the local dashboard.",
    href: "/docs/compliance",
  },
  {
    title: "Security architecture",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "prove",
    summary:
      "Read the full local-first security model: data boundary, token auth, signing and keys, release verification, telemetry schema, threat model, and responsible disclosure.",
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
      "Write signed, encrypted sync bundles to a shared folder you control with the local dir:// transport. Team sync is Beta, off by default, and opt-in only.",
    nextAction: "Read how to set up and run local team sync.",
    href: "/docs/sync",
  },
  {
    title: "Release verification",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "prove",
    summary: `Verify the ${launchTruth.facts.release.tag} release binary with its SHA-256 checksum, then run ledgerful doctor for an environment and index health report.`,
    nextAction: "Download the release and verify the SHA-256 checksum.",
    href: "/docs/releases",
  },
  {
    title: "Public ledger",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "prove",
    summary:
      "Browse an editorial snapshot of Ledgerful's own development ledger, published as a redacted static bundle. Entries are signed with Ed25519 by default. The browser can fully check signed version 1 entries. Version 2 entries cannot be fully checked from the public copy because some signed fields are removed.",
    nextAction: "Open the public ledger page to check signed version 1 entries in your browser.",
    href: "/docs/public-ledger",
  },
  {
    title: "Policy check (CI gates)",
    maturity: "available",
    deployment: "runs-locally",
    pillar: "assess",
    summary:
      "Run ledgerful policy check to evaluate declared named rules against PR, diff, and ledger state. In enforce mode it exits nonzero on a violation. A pull request cannot change the policy it is checked against because the policy is read from the base branch. A pull request can still edit the workflow file, so protect the workflow and make the check required in the branch protection rules.",
    nextAction: "Read the rule set, CI permissions model, and limits.",
    href: "/docs/policy-check",
  },
];
