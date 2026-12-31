/**
 * The /demo page: chapters, steps and their words. Commands, exit codes, the
 * release and the date come from public/evidence/demo/receipt.json, and every
 * output comes from the captured file. Do not repeat a number from an output
 * here: a new capture changes them.
 */

export type DemoStep = {
  /** Capture name in the run, without its number. Also the imported file name. */
  name: string;
  question: string;
  /** Plain sentences. `backticks` show as code. */
  answer: string;
  /** Start of the command this step must have captured. */
  command: string;
  /** Text the sentences rely on. A test looks for each in the output shown. */
  shows: string[];
  view?: "file" | "mcp";
  segments?: { from?: string; until?: string }[];
};

export type DemoPicture = {
  name: string;
  title: string;
  answer: string;
  alt: string;
};

export type DemoChapter = {
  id: string;
  title: string;
  intro: string;
  steps: DemoStep[];
  pictures?: DemoPicture[];
};

export const demoChapters: DemoChapter[] = [
  {
    id: "set-up",
    title: "Set up",
    intro: "The project is a small shop API in JavaScript, kept in Git.",
    steps: [
      {
        name: "init",
        question: "What does setup change in my project?",
        answer:
          "It installs Git hooks, finds that this is a Node project and starts in `observe` mode. In that mode commits are recorded and warned about, never blocked.",
        command: "ledgerful init",
        shows: ["hooks", "Node (package.json)", "Gate mode: observe", "never blocked"],
      },
      {
        name: "index",
        question: "What did it understand about the code?",
        answer:
          "It counted files and symbols, built a call graph, found the Express routes and one CI job. The lines left out count documents, data models, tests and other parts. The full output is linked.",
        command: "ledgerful index",
        shows: ["Call Graph:", "API Routes:", "express", "GitHub Actions: 1"],
        segments: [
          { until: "Documentation:" },
          { from: "Call Graph:", until: "SCIP augment:" },
          { from: "API Routes:", until: "Data Models:" },
          { from: "CI/CD Gates:", until: "Env Schema:" },
        ],
      },
    ],
  },
  {
    id: "look-around",
    title: "Look around",
    intro: "Questions to ask before you edit anything.",
    steps: [
      {
        name: "hotspots",
        question: "Where is the risk in this code?",
        answer:
          "`src/pricing.js` comes first. The table ranks files by how often they change and how complex they are.",
        command: "ledgerful hotspots",
        shows: ["Rank", "src/pricing.js", "Freq", "Comp"],
      },
      {
        name: "ask-callers",
        question: "Who calls `priceOrder`?",
        answer:
          "It lists `createOrder`, `invoiceSummary`, `quoteCart` and a test. The first line says the answer came from the index.",
        command: "ledgerful ask",
        shows: ["index routing", "createOrder", "invoiceSummary", "quoteCart", "test/pricing.test.js"],
      },
      {
        name: "architecture-propose",
        question: "What if the price code called a web route?",
        answer:
          "Ledgerful answers before anyone writes that import. The project's rule `pricing-knows-no-http` says `forbid`, and the import would introduce a cycle. The `--context` value comes from a first call that is not shown.",
        command: "ledgerful architecture propose",
        shows: ['"ruleDecision": "forbid"', "pricing-knows-no-http", '"cycleEffect": "introduced"'],
      },
    ],
  },
  {
    id: "make-a-change",
    title: "Make a change",
    intro: "The shop ships free from 50.00. A coupon should count before that rule is applied.",
    steps: [
      {
        name: "ledger-start",
        question: "How do I say what I am about to do?",
        answer:
          "You open a record for the file before the edit, with a short message. Ledgerful answers with the id of the record.",
        command: "ledgerful ledger start src/pricing.js",
        shows: ["Transaction started"],
      },
      {
        name: "diff",
        question: "What changed?",
        answer:
          "Shipping is now judged on the amount after the coupon, and there is a new test for that case. Look closely at the comparison: it says `>`.",
        command: "git diff",
        view: "file",
        shows: ["payableCents > FREE_SHIPPING_FROM_CENTS", "charges shipping when a coupon"],
      },
    ],
  },
  {
    id: "see-its-reach",
    title: "See its reach",
    intro: "The edit is in one function. Other code depends on it.",
    steps: [
      {
        name: "change-context",
        question: "What should a reviewer read?",
        answer:
          "`mustTouch` names the files that call the changed function, and `suggestedTests` names its test. The risk is `medium` because a public function changed.",
        command: "ledgerful change-context",
        shows: ["mustTouch:", "src/invoice.js", "src/routes/cart.js", "src/routes/orders.js", "suggestedTests:", "medium: Public symbol modified"],
      },
      {
        name: "scan-impact",
        question: "What can this break?",
        answer:
          "The scan names the callers of `priceOrder` and the HTTP routes that run through them. The parts left out are the list of changed files, a table of hotspots, a table of files that change together and a line about test gaps.",
        command: "ledgerful scan --impact",
        shows: ["priceOrder", "Must-touch files:", "Affected HTTP flows", "POST /quote"],
        segments: [
          { from: "Change Impact Analysis", until: "Codebase Hotspots" },
          { from: "Structural blast radius", until: "Temporal Couplings" },
          { from: "Affected HTTP flows" },
        ],
      },
      {
        name: "endpoints-changed",
        question: "Which routes does the edit touch?",
        answer:
          "The routes whose handlers, `createOrder` and `quoteCart`, call the changed function.",
        command: "ledgerful endpoints --changed",
        shows: ["createOrder", "quoteCart", "/quote"],
      },
    ],
  },
  {
    id: "check-it",
    title: "Check it",
    intro: "Plan the check, run it, fix what fails, run it again.",
    steps: [
      {
        name: "verify-plan",
        question: "Which tests would run?",
        answer: "The test file for the changed source file. This is a dry run, so nothing ran.",
        command: "ledgerful verify --scope fast --dry-run",
        shows: ["node --test test/pricing.test.js", "No commands were executed"],
      },
      {
        name: "verify-fail",
        question: "Does the change work?",
        answer:
          "No. The line with `✖` names the failing test: an order of exactly 50.00 should ship free. The new rule uses `>`, so it charges that order. The assertion itself is not in this output.",
        command: "ledgerful verify --scope fast",
        shows: ["✖ ships an order of exactly 50.00 for free", "Verification failed"],
      },
      {
        name: "diff-fix",
        question: "What is the fix?",
        answer: "The comparison changes from `>` to `>=`.",
        command: "git diff",
        view: "file",
        shows: ["payableCents >= FREE_SHIPPING_FROM_CENTS"],
      },
      {
        name: "verify-pass",
        question: "Does it work now?",
        answer:
          "Yes, the check passed. The `Assurance` line says what that does not prove, for example that every affected test ran.",
        command: "ledgerful verify --scope fast",
        shows: ["Verification passed", "affected-test completeness not established"],
      },
    ],
  },
  {
    id: "coding-agent",
    title: "For a coding agent",
    intro: "A coding agent can ask the same questions over MCP, a protocol for agent tools.",
    steps: [
      {
        name: "mcp",
        question: "What does the agent get back?",
        answer:
          "This is one field of the answer to a `change_context` request, sent while the change was still uncommitted. It names the same files and test as the terminal command. The command reads its requests from a file.",
        command: "ledgerful mcp",
        view: "mcp",
        shows: ["mustTouchSample", "src/invoice.js", "suggestedTestsSample", "test/pricing.test.js"],
      },
    ],
  },
  {
    id: "record-it",
    title: "Record it",
    intro: "Commit the change with its reason, then check it against the project's rules.",
    steps: [
      {
        name: "ledger-commit",
        question: "How do I keep the reason with the change?",
        answer:
          "One command closes the record with a summary and a reason, and makes the Git commit.",
        command: "ledgerful ledger commit",
        shows: ["Transaction committed", "Git commit created"],
      },
      {
        name: "baseline-compare",
        question: "Did the change add a dependency between files?",
        answer:
          "No. It compares with a snapshot named `before-change`, saved before the commit, and reports nothing added and nothing removed.",
        command: "ledgerful baseline compare before-change",
        shows: ["added 0, removed 0"],
      },
      {
        name: "policy-check",
        question: "Does this commit pass the team's policy?",
        answer: "Yes. The command checks the commit against the policy file in the project.",
        command: "ledgerful policy check",
        shows: ["PASSED"],
      },
    ],
  },
  {
    id: "keep-the-decision",
    title: "Keep the decision",
    intro: "A second record keeps a decision about money, and it was exported into the repository.",
    steps: [
      {
        name: "adr-file",
        question: "What does a decision record look like?",
        answer:
          "A Markdown file with the context and the decision. Its status is `proposed`: nobody has accepted it yet.",
        command: "cat docs/adr/",
        view: "file",
        shows: ["proposed", "## Context", "## Decision", "Keep money as integer cents"],
      },
    ],
  },
  {
    id: "answer-later",
    title: "Answer later questions",
    intro: "Weeks later, someone asks why shipping works this way and whether the record was altered.",
    steps: [
      {
        name: "ledger-search",
        question: "Why did shipping change?",
        answer: "A search for one word finds the record of the change.",
        command: "ledgerful ledger search shipping",
        shows: ["src/pricing.js", "Free shipping is judged after the coupon"],
      },
      {
        name: "verify-signatures",
        question: "Are the records signed?",
        answer:
          "Each signature checks as valid. The last line says the key is unknown: the signature matches, but this does not tell you whose key made it.",
        command: "ledgerful verify --signatures",
        shows: ["0 invalid", "unknown key"],
      },
      {
        name: "verify-chain",
        question: "Is the chain of records unbroken?",
        answer: "Yes. Each entry links to the one before it, back to the first.",
        command: "ledgerful verify --signatures --chain",
        shows: ["Chain verified", "linked entries from genesis"],
      },
      {
        name: "export-evidence",
        question: "Can I hand the records to a reviewer?",
        answer:
          "It writes a zip file of SOC 2-style evidence. That is not a certification or an attestation.",
        command: "ledgerful export evidence",
        shows: ["SOC2 evidence exported"],
      },
      {
        name: "verify-export",
        question: "What does the check against that zip print?",
        answer:
          "The command is given the exported file and prints that the chain is verified. The output says nothing else about the zip.",
        command: "ledgerful verify --signatures --against-export",
        shows: ["Chain verified"],
      },
    ],
  },
  {
    id: "dashboard",
    title: "The local dashboard",
    intro:
      "`ledgerful web start` serves a dashboard on your own machine. These are screenshots of it for the same project.",
    steps: [],
    pictures: [
      {
        name: "graph",
        title: "Graph",
        answer:
          "Functions, routes, files and recorded changes, and the links between them. The page marks its interactive view as Beta.",
        alt: "Dashboard Knowledge Graph page: functions, routes, files and recorded changes of the shop project joined by lines",
      },
      {
        name: "hotspots",
        title: "Hotspots",
        answer: "Files ranked by complexity and how often they change, with `src/pricing.js` first.",
        alt: "Dashboard Hotspots page: a table of files ranked by risk, with src/pricing.js first",
      },
    ],
  },
];

export const demoNotShown: { text: string; href: string; link: string }[] = [
  {
    text: "Search by meaning and written answers need a model, which can be local or in the cloud with a key.",
    href: "/docs/search",
    link: "Code search guide",
  },
  {
    text: "Sync between machines is Beta and needs a team folder.",
    href: "/docs/sync",
    link: "Sync guide",
  },
  {
    text: "Comments on pull requests need a GitHub repository and the Action.",
    href: "/docs/github-action",
    link: "GitHub Action guide",
  },
  {
    text: "Other commands are left out. Some are for maintenance, some run until you stop them, and some have nothing to report on this project.",
    href: "/docs/cli",
    link: "CLI guide",
  },
];

export const demoCommand = "ledgerful demo --keep";

export function demoStepNames(): string[] {
  return demoChapters.flatMap((chapter) => chapter.steps.map((step) => step.name));
}

export function demoPictureNames(): string[] {
  return demoChapters.flatMap((chapter) => (chapter.pictures ?? []).map((picture) => picture.name));
}
