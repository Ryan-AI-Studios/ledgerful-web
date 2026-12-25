/**
 * Shared content model for doc pages.
 * Verified against Ledgerful source: mcp/manifest.rs, action/action.yml,
 * engine source, and WebStartArgs.
 */

export type McpTool = {
  name: string;
  description: string;
};

/** Tool inventory from the released engine's mcp/manifest.rs. */
export const mcpTools: McpTool[] = [
  {
    name: "architecture_propose",
    description: "Estimate how one additional resolved cross-file call could affect configured boundaries and observed cycles. Permission remains unknown. Check the actual edit after committing and indexing it.",
  },
  {
    name: "change_context",
    description: "Get a capped change packet with structural risk, a read set, current readiness and ledger state, and suggested tests where available.",
  },
  {
    name: "scan",
    description: "Run a risk scan on changed files and return structured impact data.",
  },
  {
    name: "search",
    description:
      "Find code and text in the indexed repository by name, words or pattern. Refreshes a stale local index first.",
  },
  {
    name: "ask",
    description: "Ask a natural-language question about the repository and receive a grounded answer.",
  },
  {
    name: "ledger_status",
    description: "Return the current ledger commit count, last committed hash, and signing status.",
  },
  {
    name: "ledger_search",
    description:
      "Search the recorded decisions in the signed ledger, not the code.",
  },
  {
    name: "hotspots",
    description: "Identify high-churn files and risky change concentrations in the repository.",
  },
  {
    name: "endpoints_changed",
    description: "List API endpoint surfaces that changed in the current diff.",
  },
  {
    name: "security_boundaries",
    description: "Report trust boundaries and data-flow edges that the current diff crosses.",
  },
  {
    name: "dead_code",
    description: "Identify symbols in the diff that may be unreachable or unused.",
  },
  {
    name: "verify_plan",
    description: "Predicts the verification plan for current changes and runs nothing.",
  },
];

export type GithubActionInput = {
  name: string;
  required: boolean;
  defaultValue?: string;
  description: string;
};

/**
 * GitHub Action inputs from action.yml at 7f58755c2f71527fd8f53c8af955c0f16d4da3c4.
 */
export const githubActionInputs: GithubActionInput[] = [
  {
    name: "ledgerful-version",
    required: false,
    defaultValue: "v0.2.26",
    description:
      "Pinned Ledgerful engine release version to run. Set a published version explicitly to use an engine tag other than the pinned Action commit’s default.",
  },
  {
    name: "ledgerful-checksum",
    required: true,
    description:
      "SHA-256 checksum of the pinned release archive (.tar.gz/.zip) for the runner OS/arch. Verified against the downloaded archive before extraction. The input has no default. Workflow A requires a checksum at runtime. Workflow B uses the scan report.",
  },
  {
    name: "github-token",
    required: false,
    defaultValue: "${{ github.token }}",
    description:
      "GITHUB_TOKEN used to authenticate the release download (Workflow A) and to post the PR comment / check-run (Workflow B). Prefer secrets.GITHUB_TOKEN in workflow YAML.",
  },
  {
    name: "actions-token-reference",
    required: false,
    defaultValue: "${{ github.token }}",
    description: "Reserved for the runner’s built-in token. Leave it at its default.",
  },
  {
    name: "report-path",
    required: false,
    defaultValue: "ledgerful-pr-report.json",
    description:
      "Path to the JSON report file. Workflow A writes it; Workflow B reads it (relative to GITHUB_WORKSPACE).",
  },
  {
    name: "fail-on",
    required: false,
    defaultValue: "",
    description:
      "Optional job-failure threshold (low, medium, or high). It does not change the posted check-run conclusion.",
  },
];

export type SyncCommand = {
  command: string;
  description: string;
};

/** Sync subcommands confirmed from engine source */
export const syncCommands: SyncCommand[] = [
  {
    command: "ledgerful sync init",
    description: "Create a device identity and keys. Sync stays off.",
  },
  {
    command: "ledgerful sync pair",
    description: "Create a pairing invite. Pass a peer’s invite as an argument to accept it.",
  },
  {
    command: "ledgerful sync setup",
    description: "Check readiness. Add --enable to opt in once you have a peer and a reachable shared folder.",
  },
  {
    command: "ledgerful sync run",
    description: "Exchange signed, encrypted bundles through the configured shared folder.",
  },
  {
    command: "ledgerful sync status",
    description: "Check readiness and see the next setup step.",
  },
  {
    command: "ledgerful sync verify <path>",
    description: "Check the signature and integrity of one bundle.",
  },
  {
    command: "ledgerful sync log",
    description: "Show recent sync events.",
  },
];
