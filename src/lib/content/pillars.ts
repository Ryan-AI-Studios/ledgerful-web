export type Pillar = {
  id: string;
  label: string;
  description: string;
};

export const pillars: Pillar[] = [
  {
    id: "impact",
    label: "What could this change affect?",
    description:
      "Ledgerful shows which functions call the code you changed and which routes may depend on it. Use those results to decide where to look next.",
  },
  {
    id: "dependencies",
    label: "Did dependencies change?",
    description:
      "Compare calls between files before and after the change. See which connections appeared, disappeared or stayed the same.",
  },
  {
    id: "checks",
    label: "What did we check?",
    description:
      "Preview the commands Ledgerful suggests, or run them and record their results. See which commands passed and which failed.",
  },
  {
    id: "reason",
    label: "Why did we make this change?",
    description:
      "Record the reason for a change when you commit it. Ledgerful signs the record so reviewers can check whether anyone altered it afterward.",
  },
];

export const askCaveat =
  "Ask supports local models. If you select a configured cloud model, Ask can send relevant context to that provider.";
