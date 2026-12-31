/**
 * Policy-check public content for Trust + /docs/policy-check.
 *
 * Source of truth for behavior: engine `docs/policy-check.md` (track 0049).
 * Public claims stay within shipped CLI evaluation only — not certification.
 */

import { SOURCE_INSTALL_COMMAND, SOURCE_TOOLCHAIN_SETUP } from "./install";

export const policyCheckHonestLimit =
  "policy check evaluates the declared rules over the presented ledger and risk inputs. It is not a compliance verdict, certification, or proof that a change is safe. Chain continuity strengthens the presented ledger; it is still not a substitute for your org's change-management process.";

export const policyCheckBaseBranchConstraint =
  "A pull request cannot change the policy it is checked against, because in CI the policy is read from the base branch (or a trusted --policy path). Edits to .ledgerful/policy.toml in a pull request do not change the gate until they are merged and reviewed on the base branch. A pull request can still edit the workflow file, so protect the workflow and make the check required in the branch protection rules.";

export type PolicyRule = {
  id: string;
  defaultLocal: string;
  behavior: string;
};

export const policyRules: PolicyRule[] = [
  {
    id: "require_signed_entries",
    defaultLocal: "on",
    behavior:
      "Any committed entry with missing or invalid signature/public_key is a violation. Fail-closed if the ledger database is absent (present an artifact or disable the rule).",
  },
  {
    id: "no_pending_tx",
    defaultLocal: "on",
    behavior:
      "Local only: pending ledger transactions and the pending_hook_tx sidecar are violations. Skipped under --pr (committed range only).",
  },
  {
    id: "verification_must_pass",
    defaultLocal: "on",
    behavior:
      "A bound verification run for the evaluation target must pass. Fail-closed if the ledger database is absent or no bound run exists. Under --pr, every changed path needs a covering bound run (newest covering run is decisive).",
  },
  {
    id: "max_risk_without_adr",
    defaultLocal: "high",
    behavior:
      "When risk is at or above the threshold, every changed path needs covering ADR evidence for this change set. Set to off to disable.",
  },
  {
    id: "fail_on",
    defaultLocal: "high",
    behavior:
      "When risk is at or above the threshold, emit a violation. Risk uses the same levels as scan --pr. Set to off to disable.",
  },
];

export type PolicyCiPermission = {
  permission: string;
  why: string;
};

export const policyCiPermissions: PolicyCiPermission[] = [
  {
    permission: "contents: read",
    why: "Checkout and git show of the base-branch policy file.",
  },
  {
    permission: "pull-requests: read",
    why: "Optional Action wrapper may read PR metadata for annotations.",
  },
  {
    permission: "checks: write",
    why: "Optional: lets the Action wrapper post a native check run. policy check itself does not need it.",
  },
];

/** CI-safe base-branch policy example (git-evaluable rules only). */
export const policyTomlCiSafe = `# .ledgerful/policy.toml  (force-add; .ledgerful/ is gitignored)
preset = "enforce"

[rules]
require_signed_entries = false   # needs a ledger database
no_pending_tx = true             # skipped under --pr; useful locally
verification_must_pass = false   # needs a ledger database + bound runs
max_risk_without_adr = "high"    # off | low | medium | high
fail_on = "high"                 # off | low | medium | high
`;

/** Full local / ledger-backed policy example. */
export const policyTomlFull = `preset = "enforce"

[rules]
require_signed_entries = true
no_pending_tx = true
verification_must_pass = true
max_risk_without_adr = "high"
fail_on = "high"
`;

/** Minimal CI workflow: policy check only evaluates + exits; posting is the Action wrapper. */
export const policyCiWorkflowYaml = `name: Ledgerful policy gate

on:
  pull_request:

permissions:
  contents: read
  pull-requests: read
  checks: write

jobs:
  policy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@9c091bb21b7c1c1d1991bb908d89e4e9dddfe3e0 # v7.0.0
        with:
          fetch-depth: 0

      - name: Install ledgerful
        run: |
          ${SOURCE_TOOLCHAIN_SETUP}
          ${SOURCE_INSTALL_COMMAND}

      - name: Policy check
        run: |
          ledgerful policy check \\
            --pr origin/\${{ github.base_ref }}...HEAD \\
            --format json \\
            --fail-on high
`;

export const policyJsonExample = `{
  "schemaVersion": 1,
  "violations": [
    {
      "ruleId": "verification_must_pass",
      "file": ".ledgerful/state/ledger.db",
      "line": null,
      "message": "no verification run bound to a transaction (run verify with --tx-id or during commit hooks)",
      "severity": "error"
    }
  ],
  "passed": false,
  "mode": "enforce",
  "policySource": "base-branch",
  "evaluation": {
    "rulesDeclared": 5,
    "rulesChecked": 4,
    "rulesIdle": 0,
    "rulesOff": 0,
    "rulesSkipped": 1,
    "rules": [
...
    ]
  },
  "status": "fail"
}
`;
