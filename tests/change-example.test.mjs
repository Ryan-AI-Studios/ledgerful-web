import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const React = require("react");
const ReactDOMServer = require("react-dom/server");

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

async function loadBuilder() {
  const modulePath = path.join(root, "src", "lib", "change-example.ts");
  const source = readFileSync(modulePath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(transpiled).toString("base64")}`);
}

let scrollableTableModule = null;

function loadScrollableTable() {
  if (scrollableTableModule) return scrollableTableModule;
  const modulePath = path.join(root, "src", "components", "scrollable-table.tsx");
  const source = readFileSync(modulePath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", transpiled)(require, mod, mod.exports);
  scrollableTableModule = mod.exports;
  return scrollableTableModule;
}

function loadComponents(builderModule) {
  const modulePath = path.join(root, "src", "components", "change-example.tsx");
  const source = readFileSync(modulePath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  const localRequire = (specifier) => {
    if (specifier === "@/lib/change-example") return builderModule;
    if (specifier === "@/components/scrollable-table" || specifier === "./scrollable-table") {
      return loadScrollableTable();
    }
    if (specifier === "next/link") {
      return {
        __esModule: true,
        default: function Link({ href, children, ...rest }) {
          return React.createElement("a", { href, ...rest }, children);
        },
      };
    }
    return require(specifier);
  };
  new Function("require", "module", "exports", transpiled)(localRequire, mod, mod.exports);
  return mod.exports;
}

function htmlToText(html) {
  return html
    .replace(/<[^>]*>/g, " ")
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ")
    .trim();
}

function renderSummary(components, example, props = {}) {
  return ReactDOMServer.renderToStaticMarkup(
    React.createElement(components.ChangeExampleSummary, { example, ...props }),
  );
}

function renderPaths(components, example) {
  return ReactDOMServer.renderToStaticMarkup(
    React.createElement(components.ChangeExamplePaths, { example }),
  );
}

function renderCommands(components, example) {
  return ReactDOMServer.renderToStaticMarkup(
    React.createElement(components.ChangeExampleCommands, { example }),
  );
}

function commandGroupText(commandsHtml, heading) {
  const text = htmlToText(commandsHtml);
  const start = text.indexOf(heading);
  assert.ok(start >= 0, `missing command group heading: ${heading}`);
  if (heading === "Recorded results") return text.slice(start);
  const recorded = text.indexOf("Recorded results", start + heading.length);
  assert.ok(recorded > start, "missing Recorded results after the planned group");
  return text.slice(start, recorded);
}

function readField(rootValue, field) {
  const segments = [];
  const pattern = /([A-Za-z0-9_$-]+)|\[(\d+)\]|\./g;
  let consumed = 0;
  let match;
  while ((match = pattern.exec(field)) !== null) {
    assert.equal(match.index, consumed, `unsupported field path: ${field}`);
    consumed = pattern.lastIndex;
    if (match[0] === ".") continue;
    segments.push(match[1] !== undefined ? match[1] : Number(match[2]));
  }
  assert.equal(consumed, field.length, `unsupported field path: ${field}`);
  let value = rootValue;
  for (const segment of segments) value = value[segment];
  return value;
}

function receiptCommand(receipt, key) {
  const entry = receipt.commands[key];
  return [entry.command, ...entry.argv.slice(1)].join(" ");
}

function assertUnavailable(fact, reasonPattern) {
  assert.equal(fact.state, "unavailable");
  assert.equal(typeof fact.reason, "string");
  assert.ok(fact.reason.length > 0, "unavailable state needs a reason");
  assert.match(fact.reason, reasonPattern);
  assert.ok(!("value" in fact), "unavailable state must not carry a value");
}

const builderModule = await loadBuilder();
const { buildChangeExample } = builderModule;
const components = loadComponents(builderModule);

const receiptBytes = readFileSync(path.join(root, "public", "evidence", "invoice-capture.json"));
const verifyExecutedBytes = readFileSync(
  path.join(root, "public", "evidence", "verify-executed.json"),
);
const realReceipt = JSON.parse(receiptBytes.toString("utf8"));
const realVerifyExecuted = JSON.parse(verifyExecutedBytes.toString("utf8"));
const realDigest = sha256(verifyExecutedBytes);

function clone(value) {
  return structuredClone(value);
}

function makeTestInput(label, { mutateReceipt, mutateVerifyExecuted } = {}) {
  const receipt = clone(realReceipt);
  const verifyExecuted = clone(realVerifyExecuted);
  receipt.fixture.name = `TEST INPUT (not captured): ${label}`;
  verifyExecuted.__testInput = `TEST INPUT (not captured): ${label}`;
  if (mutateReceipt) mutateReceipt(receipt);
  let digest = realDigest;
  if (mutateVerifyExecuted) {
    mutateVerifyExecuted(verifyExecuted);
    const serialized = Buffer.from(JSON.stringify(verifyExecuted), "utf8");
    digest = sha256(serialized);
    receipt.rawFiles["verify-executed.json"].sha256 = digest;
    receipt.commands["verify-executed"].stdout.sha256 = digest;
    receipt.commands["verify-executed"].stdout.size = serialized.length;
  }
  return { label, receipt, verifyExecuted, digest };
}

function expectedMeaning(pathValue, sourceField) {
  if (sourceField.startsWith("comparison.changedFiles[")) {
    return "The comparison lists this as a changed file.";
  }
  if (sourceField.startsWith("scanImpact.mustTouchFiles[")) {
    return "The scan lists this as a must-touch file. Its output names a function here that calls the edited code.";
  }
  if (sourceField === "comparison.items[0]") {
    const item = realReceipt.comparison.items[0];
    return `The comparison found a new call from ${item.srcPath} to this file.`;
  }
  const couplingMatch = /^scanImpact\.couplings\[(\d+)\]$/.exec(sourceField);
  if (couplingMatch) {
    const coupling = realReceipt.scanImpact.couplings[Number(couplingMatch[1])];
    const other = coupling.fileA === pathValue ? coupling.fileB : coupling.fileA;
    return `The scan reports ${coupling.strength} coupling with ${other}, based on past commits.`;
  }
  throw new Error(`no expected meaning for ${sourceField}`);
}

test("published example facts equal their source fields and both views display them", () => {
  assert.equal(realDigest, realReceipt.rawFiles["verify-executed.json"].sha256);
  const example = buildChangeExample(realReceipt, realVerifyExecuted, realDigest);

  assert.deepEqual(example.revisions, {
    parentOid: realReceipt.fixture.parent.oid,
    childOid: realReceipt.fixture.child.oid,
  });

  assert.equal(example.editedFiles.state, "available");
  assert.deepEqual(
    example.editedFiles.value.map((file) => file.path),
    realReceipt.comparison.changedFiles,
  );
  for (const [index, file] of example.editedFiles.value.entries()) {
    assert.equal(file.sourceField, `comparison.changedFiles[${index}]`);
    assert.equal(file.recordedValue, JSON.stringify(realReceipt.comparison.changedFiles[index]));
  }
  assert.deepEqual(
    example.editedFiles.value.map((file) => [file.path, file.role]),
    [
      ["src/invoice.ts", "Edited file"],
      ["tests/invoice.test.ts", "Edited test file"],
    ],
  );

  assert.equal(example.callers.state, "available");
  assert.deepEqual(
    example.callers.value.map((caller) => caller.path),
    realReceipt.scanImpact.mustTouchFiles,
  );
  for (const [index, caller] of example.callers.value.entries()) {
    assert.equal(caller.sourceField, `scanImpact.mustTouchFiles[${index}]`);
    assert.equal(caller.recordedValue, JSON.stringify(realReceipt.scanImpact.mustTouchFiles[index]));
  }

  assert.equal(example.addedDependency.state, "available");
  const addedItem = realReceipt.comparison.items[0];
  assert.equal(example.addedDependency.value.from, addedItem.srcPath);
  assert.equal(example.addedDependency.value.to, addedItem.dstPath);
  assert.equal(example.addedDependency.value.className, addedItem.class);
  assert.equal(example.addedDependency.value.sourceField, "comparison.items[0]");
  assert.equal(example.addedDependency.value.recordedValue, JSON.stringify(addedItem));

  assert.equal(example.couplings.state, "available");
  assert.deepEqual(
    example.couplings.value.map(({ strength, fileA, fileB }) => ({ strength, fileA, fileB })),
    realReceipt.scanImpact.couplings,
  );
  for (const [index, coupling] of example.couplings.value.entries()) {
    assert.equal(coupling.sourceField, `scanImpact.couplings[${index}]`);
    assert.equal(
      coupling.recordedValue,
      JSON.stringify(realReceipt.scanImpact.couplings[index]),
    );
  }

  const assurance = realVerifyExecuted.executionAssurance;
  assert.equal(example.verificationTotals.state, "available");
  assert.deepEqual(
    {
      planned: example.verificationTotals.value.planned,
      recorded: example.verificationTotals.value.recorded,
      passed: example.verificationTotals.value.passed,
      failed: example.verificationTotals.value.failed,
    },
    {
      planned: assurance.plannedSteps,
      recorded: assurance.recordedSteps,
      passed: assurance.passedSteps,
      failed: assurance.failedSteps,
    },
  );
  assert.equal(example.verificationTotals.value.recordedValue, JSON.stringify(assurance));

  assert.equal(example.plannedCommands.state, "available");
  assert.equal(
    example.plannedCommands.value.command,
    receiptCommand(realReceipt, "verify-dry-run"),
  );
  assert.ok(!("executed" in example.plannedCommands.value));
  assert.deepEqual(
    example.plannedCommands.value.steps.map((step) => step.command),
    realReceipt.verification.dryRun.steps.map((step) => step.command),
  );
  for (const [index, step] of example.plannedCommands.value.steps.entries()) {
    assert.equal(step.state, "planned");
    assert.equal(step.statusLabel, "Planned");
    assert.notEqual(step.statusLabel, "Passed");
    assert.equal(step.recordedValue, JSON.stringify(realReceipt.verification.dryRun.steps[index]));
  }

  assert.equal(example.recordedResults.state, "available");
  assert.equal(
    example.recordedResults.value.command,
    receiptCommand(realReceipt, "verify-executed"),
  );
  assert.deepEqual(
    example.recordedResults.value.steps.map(({ command, exitCode, status }) => ({
      command,
      exitCode,
      status,
    })),
    realVerifyExecuted.steps.map(({ command, exitCode, status }) => ({
      command,
      exitCode,
      status,
    })),
  );
  for (const [index, step] of example.recordedResults.value.steps.entries()) {
    assert.equal(step.sourceField, `steps[${index}]`);
    assert.equal(step.recordedValue, JSON.stringify(realVerifyExecuted.steps[index]));
    assert.equal(step.statusLabel, "Passed");
  }

  assert.deepEqual(
    example.observedPaths.map((row) => [row.path, row.roles, row.roleLabel]),
    [
      ["src/invoice.ts", ["Edited file", "Often changed together"], "Edited file"],
      [
        "tests/invoice.test.ts",
        ["Edited test file", "Often changed together"],
        "Edited test file",
      ],
      ["src/report.ts", ["Caller"], "Caller"],
      ["src/server.ts", ["Caller"], "Caller"],
      ["src/discount.ts", ["Added dependency target"], "Added dependency target"],
      ["src/tax.ts", ["Often changed together"], "Often changed together"],
    ],
  );

  const baselineCompare = receiptCommand(realReceipt, "baseline-compare");
  const scanImpact = receiptCommand(realReceipt, "scan-impact");
  for (const row of example.observedPaths) {
    assert.ok(row.evidence.length > 0, `${row.path} has no evidence`);
    for (const entry of row.evidence) {
      assert.equal(entry.sourceFile, "invoice-capture.json");
      assert.equal(entry.command, entry.sourceField.startsWith("comparison.") ? baselineCompare : scanImpact);
      assert.equal(entry.recordedValue, JSON.stringify(readField(realReceipt, entry.sourceField)));
      assert.equal(entry.meaning, expectedMeaning(row.path, entry.sourceField));
    }
  }
  assert.equal(
    example.observedPaths.find((row) => row.path === "src/invoice.ts").evidence.map(
      (entry) => entry.meaning,
    )[0],
    "The comparison lists this as a changed file.",
  );
  assert.ok(
    example.observedPaths.find((row) => row.path === "src/invoice.ts").evidence.some(
      (entry) =>
        entry.meaning ===
        "The scan reports 87% coupling with src/tax.ts, based on past commits.",
    ),
  );
  assert.ok(
    example.observedPaths.find((row) => row.path === "src/tax.ts").evidence.some(
      (entry) =>
        entry.meaning ===
        "The scan reports 79% coupling with tests/invoice.test.ts, based on past commits.",
    ),
  );

  const summaryHtml = renderSummary(components, example);
  const summaryH3 = renderSummary(components, example, { headingLevel: 3 });
  assert.match(summaryHtml, /<h2[^>]*>Example change at a glance<\/h2>/);
  assert.match(summaryH3, /<h3[^>]*>Example change at a glance<\/h3>/);
  assert.doesNotMatch(summaryH3, /<h2/);
  const summarySection = /<section([^>]*)>/.exec(summaryHtml);
  assert.ok(summarySection, "summary section missing");
  assert.match(summarySection[1], /aria-labelledby="([^"]+)"/);
  assert.doesNotMatch(summarySection[1], /aria-label=/);
  const summaryHeadingId = /aria-labelledby="([^"]+)"/.exec(summarySection[1])[1];
  assert.match(
    summaryHtml,
    new RegExp(`<h2[^>]*id="${summaryHeadingId}"[^>]*>Example change at a glance</h2>`),
  );
  assert.match(
    summaryHtml,
    /<a[^>]*href="\/docs\/change-review"[^>]*>Open the full change review<\/a>/,
  );
  const customSummaryHtml = renderSummary(components, example, {
    linkHref: "#impact",
    linkLabel: "Inspect each path",
  });
  assert.match(customSummaryHtml, /<a[^>]*href="#impact"[^>]*>Inspect each path<\/a>/);
  assert.doesNotMatch(customSummaryHtml, /href="\/docs\/change-review"/);

  const summaryText = htmlToText(summaryHtml);
  for (const fact of [
    "Edited file",
    "src/invoice.ts",
    "Callers",
    "src/report.ts",
    "src/server.ts",
    "Added dependency",
    "src/discount.ts",
    "4 planned, 4 recorded, 4 passed",
  ]) {
    assert.ok(summaryText.includes(fact), `compact view is missing: ${fact}`);
  }

  const pathsHtml = renderPaths(components, example);
  const pathsText = htmlToText(pathsHtml);
  assert.equal((pathsHtml.match(/<details\b/g) ?? []).length, 6);
  assert.equal((pathsHtml.match(/name="change-example-path"/g) ?? []).length, 6);
  assert.doesNotMatch(summaryHtml + pathsHtml, /<script\b/i);
  assert.doesNotMatch(summaryHtml + pathsHtml, /\sstyle="/i);
  assert.ok(!pathsText.includes("Planned commands"), "paths view must not contain commands");
  assert.ok(!pathsText.includes("Recorded results"), "paths view must not contain results");

  const pathChunks = pathsHtml.split("<details").slice(1);
  assert.equal(pathChunks.length, example.observedPaths.length);
  for (const [index, row] of example.observedPaths.entries()) {
    const chunkHtml = pathChunks[index].split("</details>")[0];
    const chunkText = htmlToText(chunkHtml);
    assert.ok(chunkText.includes(row.path), `detail is missing path ${row.path}`);
    assert.ok(chunkText.includes(row.roleLabel), `detail is missing role ${row.roleLabel}`);
    assert.ok(chunkText.includes(`Evidence for ${row.path}`), `panel does not name ${row.path}`);
    for (const role of row.roles) {
      assert.ok(chunkText.includes(role), `panel for ${row.path} is missing role ${role}`);
    }
    const summaryMatch = /<summary[^>]*>([\s\S]*?)<\/summary>/.exec(chunkHtml);
    assert.ok(summaryMatch, `row ${row.path} has no summary`);
    const rowSummaryText = htmlToText(summaryMatch[1]);
    assert.ok(rowSummaryText.includes(row.path), `closed row is missing ${row.path}`);
    assert.ok(rowSummaryText.includes(row.roleLabel), `closed row is missing ${row.roleLabel}`);
    for (const role of row.roles) {
      if (role !== row.roleLabel) {
        assert.ok(
          !rowSummaryText.includes(role),
          `closed row for ${row.path} shows extra role ${role}`,
        );
      }
    }
    for (const entry of row.evidence) {
      assert.ok(chunkText.includes(entry.meaning), `detail is missing meaning: ${entry.meaning}`);
      assert.ok(chunkText.includes(entry.command), `detail is missing command ${entry.command}`);
      assert.ok(chunkText.includes(entry.sourceField), `detail is missing field ${entry.sourceField}`);
      assert.ok(
        chunkText.includes(entry.recordedValue),
        `detail is missing recorded value ${entry.recordedValue}`,
      );
      assert.ok(
        chunkText.indexOf(entry.meaning) < chunkText.indexOf(entry.recordedValue),
        `meaning must come before the recorded value for ${row.path}`,
      );
    }
  }
  for (const text of [
    "Observed paths",
    "history from past commits, not a dependency",
    "The comparison lists this as a changed file.",
    "The scan lists this as a must-touch file. Its output names a function here that calls the edited code.",
    "The comparison found a new call from src/invoice.ts to this file.",
  ]) {
    assert.ok(pathsText.includes(text), `paths view is missing: ${text}`);
  }

  const commandsHtml = renderCommands(components, example);
  const commandsText = htmlToText(commandsHtml);
  assert.doesNotMatch(commandsHtml, /<section\b/);
  assert.equal(
    (commandsHtml.match(/<div class="change-example-command-group">/g) ?? []).length,
    2,
  );
  assert.ok(!commandsText.includes("Observed paths"));
  assert.ok(!commandsText.includes("history from past commits"));
  assert.doesNotMatch(commandsHtml, /<script\b/i);
  assert.doesNotMatch(commandsHtml, /\sstyle="/i);
  const plannedText = commandGroupText(
    commandsHtml,
    "Planned commands (dry run, nothing executed)",
  );
  const recordedText = commandGroupText(commandsHtml, "Recorded results");
  assert.ok(plannedText.includes(example.plannedCommands.value.command));
  assert.ok(!plannedText.includes("Passed"));
  assert.ok(recordedText.includes(example.recordedResults.value.command));
  assert.ok(recordedText.includes("4 planned, 4 recorded, 4 passed"));
  for (const step of example.plannedCommands.value.steps) {
    assert.ok(plannedText.includes(step.command), `planned group is missing ${step.command}`);
    assert.ok(plannedText.includes("Planned"));
  }
  for (const step of example.recordedResults.value.steps) {
    assert.ok(recordedText.includes(step.command), `recorded group is missing ${step.command}`);
    assert.ok(recordedText.includes(String(step.exitCode)), `recorded group is missing exit code ${step.exitCode}`);
    assert.ok(recordedText.includes(step.statusLabel));
  }
});

test("command tables render as named regions on the server without JavaScript", () => {
  const example = buildChangeExample(realReceipt, realVerifyExecuted, realDigest);
  const commandsHtml = renderCommands(components, example);
  const wrappers = [...commandsHtml.matchAll(/<div class="table-scroll-wrapper"[^>]*>/g)].map(
    (match) => match[0],
  );
  assert.equal(wrappers.length, 2, "commands view should render two table wrappers");
  for (const [wrapper, label] of [
    [wrappers[0], "Planned commands from the dry run, horizontally scrollable"],
    [wrappers[1], "Recorded command results, horizontally scrollable"],
  ]) {
    assert.match(wrapper, /role="region"/);
    assert.match(wrapper, /tabindex="0"/);
    assert.ok(wrapper.includes(`aria-label="${label}"`), `missing label ${label}: ${wrapper}`);
  }
});

test("every revision binding rejects one altered value and names the field", () => {
  const bindings = [
    {
      field: "fixture.child.oid",
      mutate(receipt) {
        receipt.fixture.child.oid = "0".repeat(40);
      },
    },
    {
      field: "fixture.parent.oid",
      mutate(receipt) {
        receipt.fixture.parent.oid = "0".repeat(40);
      },
    },
    {
      field: "scanImpact.head",
      mutate(receipt) {
        receipt.scanImpact.head = "0".repeat(40);
      },
    },
    {
      field: "commands.scan-impact.head",
      mutate(receipt) {
        receipt.commands["scan-impact"].head = "0".repeat(40);
      },
    },
    {
      field: "commands.verify-dry-run.head",
      mutate(receipt) {
        receipt.commands["verify-dry-run"].head = "0".repeat(40);
      },
    },
    {
      field: "commands.verify-executed.head",
      mutate(receipt) {
        receipt.commands["verify-executed"].head = "0".repeat(40);
      },
    },
    {
      field: "commands.baseline-create.head",
      mutate(receipt) {
        receipt.commands["baseline-create"].head = "0".repeat(40);
      },
    },
    {
      field: "commands.baseline-compare.head",
      mutate(receipt) {
        receipt.commands["baseline-compare"].head = "0".repeat(40);
      },
    },
    {
      field: "dashboardApi.changeEvidence.base",
      mutate(receipt) {
        receipt.dashboardApi.changeEvidence.base = "0".repeat(40);
      },
    },
    {
      field: "dashboardApi.changeEvidence.head",
      mutate(receipt) {
        receipt.dashboardApi.changeEvidence.head = "0".repeat(40);
      },
    },
    {
      field: 'rawFiles["verify-executed.json"].sha256',
      mutate(receipt) {
        receipt.rawFiles["verify-executed.json"].sha256 = "0".repeat(64);
      },
    },
    {
      field: 'commands["verify-executed"].stdout.sha256',
      mutate(receipt) {
        receipt.commands["verify-executed"].stdout.sha256 = "0".repeat(64);
      },
    },
  ];

  for (const binding of bindings) {
    assert.equal(typeof binding.mutate, "function", binding.field);
    const receipt = clone(realReceipt);
    binding.mutate(receipt);
    assert.throws(
      () => buildChangeExample(receipt, realVerifyExecuted, realDigest),
      (error) => {
        assert.ok(error instanceof Error);
        assert.ok(
          error.message.includes(binding.field),
          `${binding.field}: error did not name the field: ${error.message}`,
        );
        return true;
      },
      `${binding.field} was not rejected`,
    );
  }

  const missingHead = clone(realReceipt);
  delete missingHead.scanImpact.head;
  assert.throws(
    () => buildChangeExample(missingHead, realVerifyExecuted, realDigest),
    /scanImpact\.head is missing/,
  );
});

test("a wrong verify-executed.json digest is rejected", () => {
  const wrongDigest = sha256(Buffer.from("a different verify-executed.json\n", "utf8"));
  assert.notEqual(wrongDigest, realDigest);
  assert.throws(
    () => buildChangeExample(realReceipt, realVerifyExecuted, wrongDigest),
    /rawFiles\["verify-executed\.json"\]\.sha256/,
  );
  assert.throws(
    () => buildChangeExample(realReceipt, realVerifyExecuted, "not-a-sha256"),
    /SHA-256 digest is missing or malformed/,
  );
  assert.throws(
    () => buildChangeExample(realReceipt, realVerifyExecuted, "0".repeat(64)),
    /rawFiles\["verify-executed\.json"\]\.sha256/,
  );
});

test("labelled test input: dry run only never shows a planned step as passed", () => {
  const input = makeTestInput("dry run only", {
    mutateVerifyExecuted(verifyExecuted) {
      verifyExecuted.steps = [];
      verifyExecuted.executionAssurance = {
        ...verifyExecuted.executionAssurance,
        execution: "planned",
        recordedSteps: 0,
        passedSteps: 0,
        failedSteps: 0,
        testCommandEvidence: "not-invoked",
      };
    },
  });
  assert.match(input.receipt.fixture.name, /^TEST INPUT \(not captured\): dry run only$/);
  const example = buildChangeExample(input.receipt, input.verifyExecuted, input.digest);

  assert.equal(example.plannedCommands.state, "available");
  assert.equal(example.plannedCommands.value.steps.length, 4);
  for (const step of example.plannedCommands.value.steps) {
    assert.equal(step.state, "planned");
    assert.equal(step.statusLabel, "Planned");
    assert.notEqual(step.statusLabel, "Passed");
  }
  assertUnavailable(example.recordedResults, /records no executed command results/i);
  assert.equal(example.verificationTotals.state, "available");
  assert.deepEqual(
    {
      planned: example.verificationTotals.value.planned,
      recorded: example.verificationTotals.value.recorded,
      passed: example.verificationTotals.value.passed,
      failed: example.verificationTotals.value.failed,
    },
    { planned: 4, recorded: 0, passed: 0, failed: 0 },
  );

  const commandsHtml = renderCommands(components, example);
  const plannedText = commandGroupText(
    commandsHtml,
    "Planned commands (dry run, nothing executed)",
  );
  const recordedText = commandGroupText(commandsHtml, "Recorded results");
  assert.ok(plannedText.includes("Planned"), "planned group must label steps Planned");
  assert.ok(!plannedText.includes("Passed"), "planned group must not show Passed");
  assert.ok(recordedText.includes("Unavailable"), "dry-run-only recorded group must be unavailable");
  assert.ok(!recordedText.includes("Passed"), "dry-run-only recorded group must not show Passed");
  const summaryText = htmlToText(renderSummary(components, example));
  assert.ok(summaryText.includes("4 planned, 0 recorded, 0 passed"));
});

test("labelled test input: recorded failure shows Failed and its nonzero exit code", () => {
  const input = makeTestInput("recorded failure", {
    mutateVerifyExecuted(verifyExecuted) {
      const last = verifyExecuted.steps[verifyExecuted.steps.length - 1];
      last.status = "fail";
      last.exitCode = 1;
      verifyExecuted.ok = false;
      verifyExecuted.executionAssurance = {
        ...verifyExecuted.executionAssurance,
        recordedSteps: verifyExecuted.steps.length,
        passedSteps: verifyExecuted.steps.length - 1,
        failedSteps: 1,
      };
    },
  });
  const example = buildChangeExample(input.receipt, input.verifyExecuted, input.digest);

  assert.equal(example.recordedResults.state, "available");
  const failed = example.recordedResults.value.steps.find(
    (step) => step.command === "npm run test:ci",
  );
  assert.ok(failed);
  assert.equal(failed.exitCode, 1);
  assert.equal(failed.status, "fail");
  assert.equal(failed.statusLabel, "Failed");
  assert.equal(example.verificationTotals.state, "available");
  assert.equal(example.verificationTotals.value.passed, 3);
  assert.equal(example.verificationTotals.value.failed, 1);

  const commandsHtml = renderCommands(components, example);
  const plannedText = commandGroupText(
    commandsHtml,
    "Planned commands (dry run, nothing executed)",
  );
  const recordedText = commandGroupText(commandsHtml, "Recorded results");
  assert.ok(!plannedText.includes("Passed"));
  assert.ok(recordedText.includes("Failed"));
  assert.ok(recordedText.includes("npm run test:ci"));
  assert.match(recordedText, /\b1\b/);
  const summaryText = htmlToText(renderSummary(components, example));
  assert.ok(summaryText.includes("4 planned, 4 recorded, 3 passed, 1 failed"));
});

test("labelled test input: results that contradict each other are unavailable", () => {
  for (const [label, status, exitCode] of [
    ["pass with a nonzero exit code", "pass", 1],
    ["fail with exit code 0", "fail", 0],
    ["planned status on an executed step", "planned", 0],
    ["unknown status", "skipped", 0],
  ]) {
    const input = makeTestInput(label, {
      mutateVerifyExecuted(verifyExecuted) {
        verifyExecuted.steps[0].status = status;
        verifyExecuted.steps[0].exitCode = exitCode;
      },
    });
    const example = buildChangeExample(input.receipt, input.verifyExecuted, input.digest);
    assertUnavailable(example.recordedResults, /steps\[0\].*do not agree/);
    assertUnavailable(example.verificationTotals, /does not match its recorded steps/);
    const recordedText = commandGroupText(renderCommands(components, example), "Recorded results");
    assert.ok(!recordedText.includes("Passed"), `${label}: must not show Passed`);
  }
});

test("labelled test input: totals that do not match the recorded steps are unavailable", () => {
  for (const [field, value] of [
    ["passedSteps", 0],
    ["failedSteps", 1],
    ["recordedSteps", 3],
    ["plannedSteps", 3],
  ]) {
    const input = makeTestInput(`wrong ${field}`, {
      mutateVerifyExecuted(verifyExecuted) {
        verifyExecuted.executionAssurance = {
          ...verifyExecuted.executionAssurance,
          [field]: value,
        };
      },
    });
    const example = buildChangeExample(input.receipt, input.verifyExecuted, input.digest);
    assertUnavailable(example.verificationTotals, /does not match its recorded steps/);
    assert.equal(example.recordedResults.state, "available", `${field}: the steps still agree`);
  }
});

test("labelled test input: contradictory or malformed steps with matching altered assurance counts are unavailable", () => {
  const stepMutations = [
    [
      "pass with a nonzero exit code",
      (verifyExecuted) => {
        verifyExecuted.steps[0].status = "pass";
        verifyExecuted.steps[0].exitCode = 1;
      },
    ],
    [
      "fail with exit code 0",
      (verifyExecuted) => {
        verifyExecuted.steps[0].status = "fail";
        verifyExecuted.steps[0].exitCode = 0;
      },
    ],
    [
      "non-object step",
      (verifyExecuted) => {
        verifyExecuted.steps[0] = null;
      },
    ],
  ];
  for (const [label, mutateStep] of stepMutations) {
    const input = makeTestInput(`contradictory step with matching counts: ${label}`, {
      mutateVerifyExecuted(verifyExecuted) {
        mutateStep(verifyExecuted);
        verifyExecuted.executionAssurance = {
          ...verifyExecuted.executionAssurance,
          plannedSteps: 4,
          recordedSteps: 4,
          passedSteps: 3,
          failedSteps: 0,
        };
      },
    });
    const example = buildChangeExample(input.receipt, input.verifyExecuted, input.digest);
    assertUnavailable(example.verificationTotals, /does not match its recorded steps/);
    assert.equal(example.recordedResults.state, "unavailable", label);
    const summaryText = htmlToText(renderSummary(components, example));
    assert.ok(summaryText.includes("Verification totals: Unavailable."), label);
    assert.ok(!summaryText.includes("4 planned, 4 recorded, 3 passed"), label);
  }
});

test("labelled test input: all-zero assurance with missing or malformed steps is unavailable", () => {
  const stepMutations = [
    [
      "deleted steps",
      (verifyExecuted) => {
        delete verifyExecuted.steps;
      },
    ],
    [
      "null steps",
      (verifyExecuted) => {
        verifyExecuted.steps = null;
      },
    ],
    [
      "object steps",
      (verifyExecuted) => {
        verifyExecuted.steps = {};
      },
    ],
    [
      "string steps",
      (verifyExecuted) => {
        verifyExecuted.steps = "[]";
      },
    ],
  ];
  for (const [label, mutateSteps] of stepMutations) {
    const input = makeTestInput(`all-zero totals with ${label}`, {
      mutateVerifyExecuted(verifyExecuted) {
        verifyExecuted.executionAssurance = {
          ...verifyExecuted.executionAssurance,
          plannedSteps: 0,
          recordedSteps: 0,
          passedSteps: 0,
          failedSteps: 0,
        };
        mutateSteps(verifyExecuted);
      },
    });
    const example = buildChangeExample(input.receipt, input.verifyExecuted, input.digest);
    assertUnavailable(example.verificationTotals, /does not match its recorded steps/);
    assertUnavailable(example.recordedResults, /records no executed command results/);
    const summaryText = htmlToText(renderSummary(components, example));
    assert.ok(summaryText.includes("Verification totals: Unavailable."), label);
    assert.ok(!summaryText.includes("0 planned, 0 recorded, 0 passed"), label);
  }
});

test("labelled test input: explicit empty steps with zero totals stays available", () => {
  const input = makeTestInput("explicit empty steps", {
    mutateVerifyExecuted(verifyExecuted) {
      verifyExecuted.steps = [];
      verifyExecuted.executionAssurance = {
        ...verifyExecuted.executionAssurance,
        plannedSteps: 0,
        recordedSteps: 0,
        passedSteps: 0,
        failedSteps: 0,
      };
    },
  });
  const example = buildChangeExample(input.receipt, input.verifyExecuted, input.digest);
  assert.equal(example.verificationTotals.state, "available");
  assert.deepEqual(
    {
      planned: example.verificationTotals.value.planned,
      recorded: example.verificationTotals.value.recorded,
      passed: example.verificationTotals.value.passed,
      failed: example.verificationTotals.value.failed,
    },
    { planned: 0, recorded: 0, passed: 0, failed: 0 },
  );
  assertUnavailable(example.recordedResults, /records no executed command results/);
  const summaryText = htmlToText(renderSummary(components, example));
  assert.ok(summaryText.includes("0 planned, 0 recorded, 0 passed"));
  assert.ok(!summaryText.includes("Verification totals: Unavailable."));
});

test("labelled test input: assurance totals must be nonnegative safe integers", () => {
  const cases = [
    ["fractional plannedSteps", "plannedSteps", 4.5],
    ["fractional recordedSteps", "recordedSteps", 4.5],
    ["fractional passedSteps", "passedSteps", 3.5],
    ["fractional failedSteps", "failedSteps", 0.5],
    ["negative plannedSteps", "plannedSteps", -1],
    ["negative recordedSteps", "recordedSteps", -1],
    ["unsafe plannedSteps", "plannedSteps", Number.MAX_SAFE_INTEGER + 1],
  ];
  for (const [label, field, value] of cases) {
    const input = makeTestInput(label, {
      mutateVerifyExecuted(verifyExecuted) {
        verifyExecuted.executionAssurance = {
          ...verifyExecuted.executionAssurance,
          [field]: value,
        };
      },
    });
    const example = buildChangeExample(input.receipt, input.verifyExecuted, input.digest);
    assertUnavailable(example.verificationTotals, /nonnegative safe integer/);
    const summaryText = htmlToText(renderSummary(components, example));
    assert.ok(summaryText.includes("Verification totals: Unavailable."), label);
    assert.ok(!summaryText.includes("4 planned, 4 recorded, 4 passed"), label);
  }
});

test("labelled test input: a malformed argv never shows a shortened command", () => {
  for (const argv of [["ledgerful", null, "--json"], "ledgerful verify", [], undefined]) {
    const input = makeTestInput("malformed argv", {
      mutateReceipt(receipt) {
        receipt.commands["verify-executed"].argv = argv;
      },
    });
    const example = buildChangeExample(input.receipt, input.verifyExecuted, input.digest);
    assertUnavailable(example.recordedResults, /commands\.verify-executed is missing or not readable/);
    assertUnavailable(example.verificationTotals, /commands\.verify-executed is missing or not readable/);
  }
});

test("labelled test input: blank argv parts never produce a command", () => {
  const commandCases = [
    {
      key: "verify-executed",
      facts: ["recordedResults", "verificationTotals"],
      reason: /commands\.verify-executed is missing or not readable/,
    },
    {
      key: "verify-dry-run",
      facts: ["plannedCommands"],
      reason: /commands\.verify-dry-run is missing or not readable/,
    },
    {
      key: "baseline-compare",
      facts: ["editedFiles", "addedDependency"],
      reason: /commands\.baseline-compare is missing or not readable/,
    },
    {
      key: "scan-impact",
      facts: ["callers", "couplings"],
      reason: /commands\.scan-impact is missing or not readable/,
    },
  ];
  const blankArgvs = [
    ["ledgerful", "", "--json"],
    ["ledgerful", "   ", "--json"],
    ["ledgerful", "\t", "--json"],
    ["", "verify", "--json"],
  ];
  for (const commandCase of commandCases) {
    for (const argv of blankArgvs) {
      const label = `${commandCase.key} argv ${JSON.stringify(argv)}`;
      const input = makeTestInput(label, {
        mutateReceipt(receipt) {
          receipt.commands[commandCase.key].argv = argv;
        },
      });
      const example = buildChangeExample(input.receipt, input.verifyExecuted, input.digest);
      for (const fact of commandCase.facts) {
        assertUnavailable(example[fact], commandCase.reason);
      }
      if (commandCase.key === "verify-executed") {
        const summaryText = htmlToText(renderSummary(components, example));
        assert.ok(summaryText.includes("Verification totals: Unavailable."), label);
        assert.ok(!summaryText.includes("4 planned, 4 recorded, 4 passed"), label);
      }
    }
  }
});

test("labelled test input: a dry-run step without a status is not shown as planned", () => {
  const input = makeTestInput("dry-run step without a status", {
    mutateReceipt(receipt) {
      delete receipt.verification.dryRun.steps[0].status;
    },
  });
  const example = buildChangeExample(input.receipt, input.verifyExecuted, input.digest);
  assertUnavailable(example.plannedCommands, /steps\[0\]\.status is missing/);
});

test("labelled test input: passing totals without recorded steps are unavailable", () => {
  const input = makeTestInput("totals without steps", {
    mutateVerifyExecuted(verifyExecuted) {
      delete verifyExecuted.steps;
    },
  });
  const example = buildChangeExample(input.receipt, input.verifyExecuted, input.digest);
  assertUnavailable(example.recordedResults, /records no executed command results/);
  assertUnavailable(example.verificationTotals, /does not match its recorded steps/);
});

test("every path shown as a caller is listed as a caller in the published scan", () => {
  const scan = readFileSync(path.join(root, "public", "evidence", "scan-impact.txt"), "utf8");
  const listed = [...scan.matchAll(/hop1 \S+@(\S+) /g)].map((match) => match[1]);
  const input = makeTestInput("published callers");
  const example = buildChangeExample(input.receipt, input.verifyExecuted, input.digest);
  assert.equal(example.callers.state, "available");
  assert.ok(listed.length > 0);
  const shown = example.callers.value.map((caller) => caller.path);
  for (const file of shown) assert.ok(listed.includes(file), file);
  // The page shows the scan's must-touch files. The scan also lists test functions
  // in a file that this commit edited, and the page shows that file as edited.
  const edited = example.editedFiles.value.map((file) => file.path);
  for (const file of listed) assert.ok(shown.includes(file) || edited.includes(file), file);
});

test("labelled test input: success records four passed results", () => {
  const input = makeTestInput("success");
  const example = buildChangeExample(input.receipt, input.verifyExecuted, input.digest);

  assert.equal(example.verificationTotals.state, "available");
  assert.deepEqual(
    {
      planned: example.verificationTotals.value.planned,
      recorded: example.verificationTotals.value.recorded,
      passed: example.verificationTotals.value.passed,
      failed: example.verificationTotals.value.failed,
    },
    { planned: 4, recorded: 4, passed: 4, failed: 0 },
  );
  assert.equal(example.recordedResults.state, "available");
  for (const step of example.recordedResults.value.steps) {
    assert.equal(step.statusLabel, "Passed");
    assert.equal(step.exitCode, 0);
  }
  const commandsHtml = renderCommands(components, example);
  assert.ok(
    !commandGroupText(commandsHtml, "Planned commands (dry run, nothing executed)").includes(
      "Passed",
    ),
  );
  assert.ok(commandGroupText(commandsHtml, "Recorded results").includes("Passed"));
  assert.ok(
    htmlToText(renderSummary(components, example)).includes("4 planned, 4 recorded, 4 passed"),
  );
});

test("labelled test input: comparison with no added dependency shows unavailable", () => {
  const input = makeTestInput("comparison with no added dependency", {
    mutateReceipt(receipt) {
      receipt.comparison.items = [];
      receipt.comparison.counts.added = 0;
      receipt.comparison.api.items = [];
      receipt.comparison.api.counts.added = 0;
    },
  });
  const example = buildChangeExample(input.receipt, input.verifyExecuted, input.digest);

  assertUnavailable(example.addedDependency, /records no added dependency/i);
  assert.ok(!example.observedPaths.some((row) => row.path === "src/discount.ts"));
  assert.ok(
    !example.observedPaths.some((row) => row.roles.includes("Added dependency target")),
  );
  assert.equal(example.callers.state, "available");
  assert.equal(example.editedFiles.state, "available");

  const summaryText = htmlToText(renderSummary(components, example));
  assert.ok(summaryText.includes("Added dependency: Unavailable."));
  assert.ok(summaryText.includes("The comparison records no added dependency."));
  const pathsText = htmlToText(renderPaths(components, example));
  assert.ok(pathsText.includes("Added dependency: Unavailable."));
});

test("labelled test input: dry run text appears only when unexecuted with no recorded step", () => {
  const unavailableInputs = [
    {
      label: "dry run marked executed",
      mutate(receipt) {
        receipt.verification.dryRun.executed = true;
      },
      reason: /verification\.dryRun\.executed is true, not false/,
    },
    {
      label: "dry run with missing executed field",
      mutate(receipt) {
        delete receipt.verification.dryRun.executed;
      },
      reason: /verification\.dryRun\.executed is missing/,
    },
    {
      label: "dry run with a recorded step status",
      mutate(receipt) {
        receipt.verification.dryRun.steps[1].status = "pass";
      },
      reason: /verification\.dryRun\.steps\[1\] has a recorded result/,
    },
    {
      label: "dry run with a recorded step exit code",
      mutate(receipt) {
        receipt.verification.dryRun.steps[0].exitCode = 0;
      },
      reason: /verification\.dryRun\.steps\[0\] has a recorded result/,
    },
  ];

  for (const item of unavailableInputs) {
    const input = makeTestInput(item.label, {
      mutateReceipt: item.mutate,
    });
    const example = buildChangeExample(input.receipt, input.verifyExecuted, input.digest);
    assertUnavailable(example.plannedCommands, item.reason);
    assert.match(example.plannedCommands.reason, /not shown as unexecuted/);
    const commandsHtml = renderCommands(components, example);
    const commandsText = htmlToText(commandsHtml);
    assert.ok(
      !commandsText.includes("Dry run, nothing executed"),
      `${item.label}: fixed dry run text must not be shown`,
    );
    const plannedText = commandGroupText(commandsHtml, "Planned commands");
    assert.ok(plannedText.includes("Planned commands: Unavailable."));
    assert.match(plannedText, /not shown as unexecuted/);
    assert.ok(!plannedText.includes("Passed"));
  }

  const availableExample = buildChangeExample(realReceipt, realVerifyExecuted, realDigest);
  const availableText = htmlToText(renderCommands(components, availableExample));
  assert.ok(availableText.includes("Planned commands (dry run, nothing executed)"));
});

test("labelled test input: a missing command makes dependent facts unavailable", () => {
  const noBaseline = makeTestInput("missing baseline-compare command", {
    mutateReceipt(receipt) {
      delete receipt.commands["baseline-compare"].command;
      delete receipt.commands["baseline-compare"].argv;
    },
  });
  const noBaselineExample = buildChangeExample(
    noBaseline.receipt,
    noBaseline.verifyExecuted,
    noBaseline.digest,
  );
  assertUnavailable(noBaselineExample.editedFiles, /commands\.baseline-compare is missing/);
  assertUnavailable(noBaselineExample.addedDependency, /commands\.baseline-compare is missing/);
  assert.equal(noBaselineExample.callers.state, "available");
  assert.equal(noBaselineExample.couplings.state, "available");
  assert.ok(
    !noBaselineExample.observedPaths.some(
      (row) =>
        row.roles.includes("Edited file") ||
        row.roles.includes("Edited test file") ||
        row.roles.includes("Added dependency target"),
    ),
  );
  for (const row of noBaselineExample.observedPaths) {
    for (const entry of row.evidence) {
      assert.ok(!entry.command.includes("baseline-compare"));
    }
  }
  const noBaselinePaths = htmlToText(renderPaths(components, noBaselineExample));
  assert.ok(noBaselinePaths.includes("Edited file: Unavailable."));
  assert.ok(noBaselinePaths.includes("commands.baseline-compare is missing"));

  const noBaselineField = makeTestInput("missing baseline-compare command text", {
    mutateReceipt(receipt) {
      delete receipt.commands["baseline-compare"].command;
    },
  });
  const noBaselineFieldExample = buildChangeExample(
    noBaselineField.receipt,
    noBaselineField.verifyExecuted,
    noBaselineField.digest,
  );
  assertUnavailable(noBaselineFieldExample.editedFiles, /commands\.baseline-compare is missing/);

  const noScan = makeTestInput("missing scan-impact command", {
    mutateReceipt(receipt) {
      delete receipt.commands["scan-impact"].command;
      delete receipt.commands["scan-impact"].argv;
    },
  });
  const noScanExample = buildChangeExample(noScan.receipt, noScan.verifyExecuted, noScan.digest);
  assertUnavailable(noScanExample.callers, /commands\.scan-impact is missing/);
  assertUnavailable(noScanExample.couplings, /commands\.scan-impact is missing/);
  assert.equal(noScanExample.editedFiles.state, "available");
  assert.equal(noScanExample.addedDependency.state, "available");
  assert.ok(
    !noScanExample.observedPaths.some(
      (row) =>
        row.roles.includes("Caller") || row.roles.includes("Often changed together"),
    ),
  );
  for (const row of noScanExample.observedPaths) {
    for (const entry of row.evidence) {
      assert.ok(!entry.command.includes("scan-impact"));
      assert.ok(entry.command.includes("baseline compare"));
    }
  }
  const noScanPaths = htmlToText(renderPaths(components, noScanExample));
  assert.ok(noScanPaths.includes("Callers: Unavailable."));
  assert.ok(noScanPaths.includes("Often changed together: Unavailable."));

  const noDryCommand = makeTestInput("missing verify-dry-run command", {
    mutateReceipt(receipt) {
      delete receipt.commands["verify-dry-run"].command;
      delete receipt.commands["verify-dry-run"].argv;
    },
  });
  const noDryCommandExample = buildChangeExample(
    noDryCommand.receipt,
    noDryCommand.verifyExecuted,
    noDryCommand.digest,
  );
  assertUnavailable(noDryCommandExample.plannedCommands, /commands\.verify-dry-run is missing/);
  const noDryCommandText = htmlToText(renderCommands(components, noDryCommandExample));
  assert.ok(!noDryCommandText.includes("Dry run, nothing executed"));
  assert.ok(noDryCommandText.includes("Planned commands: Unavailable."));
  assert.ok(noDryCommandText.includes("Recorded results"));

  const noExecutedCommand = makeTestInput("missing verify-executed command", {
    mutateReceipt(receipt) {
      delete receipt.commands["verify-executed"].command;
      delete receipt.commands["verify-executed"].argv;
    },
  });
  const noExecutedCommandExample = buildChangeExample(
    noExecutedCommand.receipt,
    noExecutedCommand.verifyExecuted,
    noExecutedCommand.digest,
  );
  assertUnavailable(noExecutedCommandExample.recordedResults, /commands\.verify-executed is missing/);
  assertUnavailable(noExecutedCommandExample.verificationTotals, /commands\.verify-executed is missing/);
  assert.equal(noExecutedCommandExample.plannedCommands.state, "available");
  const noExecutedCommandText = htmlToText(renderCommands(components, noExecutedCommandExample));
  assert.ok(noExecutedCommandText.includes("Recorded results: Unavailable."));
  assert.ok(!noExecutedCommandText.includes("Passed"));
  const noExecutedCommandSummary = htmlToText(
    renderSummary(components, noExecutedCommandExample),
  );
  assert.ok(noExecutedCommandSummary.includes("Verification totals: Unavailable."));
});

test("labelled test input: edited test role comes from the path, not the position", () => {
  const input = makeTestInput("reversed changed files", {
    mutateReceipt(receipt) {
      receipt.comparison.changedFiles = ["tests/invoice.test.ts", "src/invoice.ts"];
    },
  });
  const example = buildChangeExample(input.receipt, input.verifyExecuted, input.digest);
  assert.equal(example.editedFiles.state, "available");
  assert.deepEqual(
    example.editedFiles.value.map((file) => [file.path, file.role]),
    [
      ["tests/invoice.test.ts", "Edited test file"],
      ["src/invoice.ts", "Edited file"],
    ],
  );
  const rowsByPath = new Map(example.observedPaths.map((row) => [row.path, row]));
  assert.equal(rowsByPath.get("tests/invoice.test.ts").roleLabel, "Edited test file");
  assert.equal(rowsByPath.get("src/invoice.ts").roleLabel, "Edited file");
  assert.deepEqual(rowsByPath.get("tests/invoice.test.ts").roles, [
    "Edited test file",
    "Often changed together",
  ]);

  const pathsHtml = renderPaths(components, example);
  const testRowHtml = pathsHtml
    .split("<details")
    .slice(1)
    .find((chunk) => chunk.includes("tests/invoice.test.ts"));
  assert.ok(testRowHtml);
  const summaryMatch = /<summary[^>]*>([\s\S]*?)<\/summary>/.exec(testRowHtml);
  const summaryText = htmlToText(summaryMatch[1]);
  assert.ok(summaryText.includes("Edited test file"));
  assert.ok(!summaryText.includes("Often changed together"));
  const panelText = htmlToText(testRowHtml.split("</details>")[0]);
  assert.ok(panelText.includes("Often changed together"));
});

test("a missing fact gives an explicit unavailable state with its reason", () => {
  const missingCouplings = makeTestInput("missing couplings", {
    mutateReceipt(receipt) {
      delete receipt.scanImpact.couplings;
    },
  });
  const noCouplingsExample = buildChangeExample(
    missingCouplings.receipt,
    missingCouplings.verifyExecuted,
    missingCouplings.digest,
  );
  assertUnavailable(noCouplingsExample.couplings, /scanImpact\.couplings/);
  assert.ok(
    !noCouplingsExample.observedPaths.some((row) => row.roles.includes("Often changed together")),
  );
  const noCouplingsPaths = htmlToText(renderPaths(components, noCouplingsExample));
  assert.ok(noCouplingsPaths.includes("Often changed together: Unavailable."));
  assert.ok(noCouplingsPaths.includes("scanImpact.couplings is missing."));

  const missingCallers = makeTestInput("missing callers", {
    mutateReceipt(receipt) {
      receipt.scanImpact.mustTouchFiles = [];
    },
  });
  const noCallersExample = buildChangeExample(
    missingCallers.receipt,
    missingCallers.verifyExecuted,
    missingCallers.digest,
  );
  assertUnavailable(noCallersExample.callers, /scanImpact\.mustTouchFiles is missing or empty/);
  const noCallersSummary = htmlToText(renderSummary(components, noCallersExample));
  assert.ok(noCallersSummary.includes("Callers: Unavailable."));
  assert.ok(noCallersSummary.includes("scanImpact.mustTouchFiles is missing or empty."));

  const missingDryRun = makeTestInput("missing dry run", {
    mutateReceipt(receipt) {
      delete receipt.verification.dryRun;
    },
  });
  const noDryRunExample = buildChangeExample(
    missingDryRun.receipt,
    missingDryRun.verifyExecuted,
    missingDryRun.digest,
  );
  assertUnavailable(noDryRunExample.plannedCommands, /verification\.dryRun is missing/);
  const noDryRunCommands = htmlToText(renderCommands(components, noDryRunExample));
  assert.ok(noDryRunCommands.includes("Planned commands: Unavailable."));
  assert.ok(noDryRunCommands.includes("verification.dryRun is missing."));
  assert.ok(!noDryRunCommands.includes("Dry run, nothing executed"));

  const missingAssurance = makeTestInput("missing execution assurance", {
    mutateVerifyExecuted(verifyExecuted) {
      delete verifyExecuted.executionAssurance;
    },
  });
  const noAssuranceExample = buildChangeExample(
    missingAssurance.receipt,
    missingAssurance.verifyExecuted,
    missingAssurance.digest,
  );
  assertUnavailable(noAssuranceExample.verificationTotals, /executionAssurance is missing/);
  const noAssuranceSummary = htmlToText(renderSummary(components, noAssuranceExample));
  assert.ok(noAssuranceSummary.includes("Verification totals: Unavailable."));
  assert.ok(noAssuranceSummary.includes("verify-executed.json executionAssurance is missing."));
});

test("0667 diagram renders derived nodes, routed edges and arrowheads as decorative markup", () => {
  const example = buildChangeExample(realReceipt, realVerifyExecuted, realDigest);
  const model = components.buildChangeExampleDiagram(example);
  assert.ok(model, "the recorded example should produce a diagram model");
  assert.deepEqual(
    model.callers.map((caller) => [caller.path, caller.directory, caller.name]),
    [
      ["src/report.ts", "src/", "report.ts"],
      ["src/server.ts", "src/", "server.ts"],
    ],
  );
  assert.deepEqual(
    [model.edited.path, model.edited.directory, model.edited.name],
    ["src/invoice.ts", "src/", "invoice.ts"],
  );
  assert.deepEqual(
    [model.added.path, model.added.directory, model.added.name, model.addedClass],
    ["src/discount.ts", "src/", "discount.ts", "added"],
  );

  const omittedHtml = renderSummary(components, example);
  assert.doesNotMatch(omittedHtml, /change-example-diagram|<svg\b/);

  const html = renderSummary(components, example, { showDiagram: true });
  assert.match(html, /<div class="change-example-diagram" aria-hidden="true">/);
  const diagramHtml = /<div class="change-example-diagram"[\s\S]*?<\/svg><\/div>/.exec(html);
  assert.ok(diagramHtml, "diagram wrapper missing");
  const svgTag = /<svg\b[^>]*>/.exec(diagramHtml[0]);
  assert.ok(svgTag, "diagram svg missing");
  assert.match(svgTag[0], /aria-hidden="true"/);
  assert.match(svgTag[0], /focusable="false"/);
  assert.match(svgTag[0], /viewBox="0 0 520 236"/);
  assert.doesNotMatch(diagramHtml[0], /<a\b|<button\b|<img\b|<image\b|<foreignObject\b|<script\b|<iframe\b/i);
  assert.doesNotMatch(html, /\sstyle="/i);
  assert.doesNotMatch(diagramHtml[0], /\son[a-z]+="/i);

  const count = (pattern) => (diagramHtml[0].match(pattern) ?? []).length;
  assert.equal(count(/change-diagram-node--caller/g), 2);
  assert.equal(count(/class="change-diagram-node change-diagram-node--edited"/g), 1);
  assert.equal(count(/class="change-diagram-node change-diagram-node--target"/g), 1);
  assert.equal(count(/change-diagram-edge--caller/g), 2);
  assert.equal(count(/change-diagram-edge--added/g), 1);
  assert.equal(count(/change-diagram-arrowhead--caller/g), 2);
  assert.equal(count(/change-diagram-arrowhead--added/g), 1);
  assert.equal(count(/<circle\b/g), 1);
  for (const text of [
    ">Caller<",
    ">Edited file<",
    ">Dependency<",
    ">src/<",
    ">report.ts<",
    ">server.ts<",
    ">invoice.ts<",
    ">discount.ts<",
    ">added<",
  ]) {
    assert.ok(diagramHtml[0].includes(text), `diagram is missing visible text ${text}`);
  }

  const componentSource = readFileSync(
    path.join(root, "src", "components", "change-example.tsx"),
    "utf8",
  );
  for (const typed of [
    "src/invoice.ts",
    "src/report.ts",
    "src/server.ts",
    "src/discount.ts",
    "invoice.ts",
    "report.ts",
    "server.ts",
    "discount.ts",
  ]) {
    assert.ok(
      !componentSource.includes(typed),
      `change-example.tsx must not type the recorded file name ${typed}`,
    );
  }

  const renamed = structuredClone(example);
  renamed.editedFiles.value[0].path = "lib/billing/charge.ts";
  renamed.callers.value[0].path = "app/routes/checkout.ts";
  renamed.callers.value[1].path = "app/routes/refund.ts";
  renamed.addedDependency.value = {
    ...renamed.addedDependency.value,
    from: "lib/billing/charge.ts",
    to: "lib/billing/proration.ts",
    className: "added",
  };
  const renamedHtml = renderSummary(components, renamed, { showDiagram: true });
  for (const derived of [
    ">lib/billing/<",
    ">app/routes/<",
    ">charge.ts<",
    ">checkout.ts<",
    ">refund.ts<",
    ">proration.ts<",
  ]) {
    assert.ok(renamedHtml.includes(derived), `renamed diagram is missing ${derived}`);
  }
  for (const oldName of [
    "invoice.ts",
    "report.ts",
    "server.ts",
    "discount.ts",
    "src/",
  ]) {
    assert.ok(
      !renamedHtml.includes(oldName),
      `renamed diagram still contains typed value ${oldName}`,
    );
  }
});

test("0667 diagram is suppressed when facts are unavailable or disagree", () => {
  const assertSuppressed = (label, mutate) => {
    const example = buildChangeExample(realReceipt, realVerifyExecuted, realDigest);
    mutate(example);
    assert.equal(components.buildChangeExampleDiagram(example), null, label);
    const html = renderSummary(components, example, { showDiagram: true });
    assert.doesNotMatch(html, /change-example-diagram|<svg\b/, label);
    assert.match(html, /class="change-example-summary"/, `${label}: summary still renders`);
  };

  assertSuppressed("edited files unavailable", (example) => {
    example.editedFiles = {
      state: "unavailable",
      reason: "comparison.changedFiles is missing or empty.",
    };
  });
  assertSuppressed("callers unavailable", (example) => {
    example.callers = {
      state: "unavailable",
      reason: "scanImpact.mustTouchFiles is missing or empty.",
    };
  });
  assertSuppressed("added dependency unavailable", (example) => {
    example.addedDependency = {
      state: "unavailable",
      reason: "The comparison records no added dependency.",
    };
  });
  assertSuppressed("no edited file rows", (example) => {
    example.editedFiles.value = [];
  });
  assertSuppressed("only one caller", (example) => {
    example.callers.value = example.callers.value.slice(0, 1);
  });
  assertSuppressed("three callers", (example) => {
    example.callers.value.push({
      ...example.callers.value[0],
      path: "src/extra.ts",
      recordedValue: '"src/extra.ts"',
    });
  });
  assertSuppressed("duplicate caller paths", (example) => {
    example.callers.value[1] = { ...example.callers.value[0] };
  });
  assertSuppressed("caller is the edited file", (example) => {
    example.callers.value[0] = {
      ...example.callers.value[0],
      path: example.editedFiles.value[0].path,
    };
  });
  assertSuppressed("added dependency is not an added class", (example) => {
    example.addedDependency.value = {
      ...example.addedDependency.value,
      className: "removed",
    };
  });
  assertSuppressed("added edge leaves a different file", (example) => {
    example.addedDependency.value = {
      ...example.addedDependency.value,
      from: "src/other.ts",
    };
  });
  assertSuppressed("added target is the edited file", (example) => {
    example.addedDependency.value = {
      ...example.addedDependency.value,
      to: example.editedFiles.value[0].path,
    };
  });
  assertSuppressed("added target is a caller", (example) => {
    example.addedDependency.value = {
      ...example.addedDependency.value,
      to: example.callers.value[0].path,
    };
  });

  const unavailableCallers = buildChangeExample(
    realReceipt,
    realVerifyExecuted,
    realDigest,
  );
  unavailableCallers.callers = {
    state: "unavailable",
    reason: "scanImpact.mustTouchFiles is missing or empty.",
  };
  const summaryText = htmlToText(
    renderSummary(components, unavailableCallers, { showDiagram: true }),
  );
  assert.ok(summaryText.includes("Callers: Unavailable."));
  assert.ok(summaryText.includes("scanImpact.mustTouchFiles is missing or empty."));
});

test("test input labels never appear in shipped source", () => {
  for (const relative of [
    "src/app/docs/change-review/page.tsx",
    "src/components/change-example.tsx",
    "src/lib/change-example.ts",
  ]) {
    const source = readFileSync(path.join(root, relative), "utf8");
    assert.ok(!source.includes("TEST INPUT"), `${relative} mentions a test input label`);
  }
});
