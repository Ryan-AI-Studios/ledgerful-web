export type Pillar = {
  id: string;
  label: string;
  capabilities: string[];
  description: string;
};

export const pillars: Pillar[] = [
  {
    id: "track",
    label: "Track every change",
    capabilities: ["Signed record on commit", "Tamper-evident audit trail", "Git-integrated workflow"],
    description: "On commit, Ledgerful writes a signed, tamper-evident record of what changed and why — an audit trail for code inside the normal git workflow.",
  },
  {
    id: "assess",
    label: "Assess risk",
    capabilities: ["Blast radius analysis", "Affected files", "Suggested verification steps", "Complexity hotspots"],
    description: "Before a commit, Ledgerful analyzes affected files, risk level, and complexity hotspots. Verification can suggest steps or record actual command results.",
  },
  {
    id: "prove",
    label: "Prove what happened",
    capabilities: ["Signed ledger", "SOC 2-style export", "Offline-verifiable chain-of-custody"],
    description: "Ledgerful generates offline-verifiable evidence — signed ledger entries and a SOC 2-style evidence export — that an auditor can check without trusting anyone's word.",
  },
  {
    id: "ask",
    label: "Ask your codebase",
    capabilities: ["Local knowledge graph", "Plain-English queries", "Route and function mapping"],
    description: "Ledgerful builds a local knowledge graph of the codebase and answers plain-English questions grounded in the actual code.",
  },
];

export const askCaveat = "Ask supports local models. If you select a configured cloud model, Ask can send relevant context to that provider.";
