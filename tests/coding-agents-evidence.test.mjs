import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixtureDir = path.join(root, "tests", "fixtures", "coding-agents");
const dataPath = path.join(root, "src", "lib", "content", "coding-agents.ts");
const pagePath = path.join(root, "src", "app", "docs", "coding-agents", "page.tsx");

// SHA-256 of the capture files, computed from the source capture set for this track.
const CAPTURE_SHA256 = {
  "01-version.txt": "147d3ac834fce5b7c327c9a3ae1577e5bba7737d7cac865af8098434af9d4d5a",
  "09-mcp-architecture_propose.json": "5c79e507a28c2535b940a7f5d711d54916232a44a14f8db3c56373a4180cee87",
  "10-mcp-architecture_propose.json": "8a6ea6096a3fd99ce44279a0a56f39bd4292cb6a209e8ea36c74bac8808de650",
  "11-mcp-ledger_search.json": "56a34fbde2fdca1e4769ff66d8701f019c2c5c281df88f6575aa7cd33bea82ad",
  "12-mcp-change_context.json": "ea16fecdb4d9de39cb702c0eb325984235b90f7612feb6c5dabab0b5ec49114f",
  "13-mcp-verify_plan.json": "b9393b440950010994a49707b4e4596f8c636f6dfb293f92ebd550cf4bd8235f",
  "14-edit-diff.txt": "9ed0e7d1156cc3e1a5403b19ff2cc8e45fcb81ba7783603628b47eef6863c379",
  "16-edit-commit.txt": "4b2bd2fa420a663d6cfc3c2e37d7054c68ff5d9bfdc9b0181642d16ba3af1691",
  "17-reindex.txt": "e76516e3ffbbda3e59fe37a8fdc2e4554c16c8ae805cbf8d0cc0e76d19562a3a",
  "18-check-after.txt": "67a628a15419933b88a7af478cedd0d83c0b23208b498a23cbc70ced681bf20a",
  "20-verify.txt": "0070761f2593e50b6cf45d1e50c05d3496902748b15c57a4d3ad7b2a27797432",
  "22-claude-version.txt": "3b9afa9db4aa799e95dc545438c18701d101797e561a017fcd2389f4379dc389",
  "23-claude-add.txt": "35a4c39c79d27a6775d32b3a0b9b2aa2ec0a4d1d132f6724d96cb7f9e96f4204",
  "24-claude-list.txt": "e429a4d121f6e3baacbf0e0ce1dea764ee7f27cb30cac53c9e7e04f1b75a7d86",
  "26-codex-version.txt": "94ff83109598aeed778e0d56528b2ea52a99b1035d6509210eed3355192ab0b3",
  "27-codex-add.txt": "ee5e6a3cf4853d8b6f126dbf2ed91e6802c2ba112033de093344d2a25932831b",
  "28-codex-list.txt": "ec5b182df38a7df8d67cb6c73fb2c6017868deced8e47399e80479afa708c8cb",
  "architecture.toml": "a31ae96e9af63a2975720dba99e4bcebb18dd637548ded50d313051021e9c1cd",
};

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

async function loadTsModule(filePath) {
  const source = await readFile(filePath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(transpiled).toString("base64")}`);
}

function sourceLines(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines.length > 1 && lines.at(-1) === "") lines.pop();
  return lines;
}

function displayedLines(output) {
  return output.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
}

function textCaptureParts(text) {
  const lines = sourceLines(text);
  const command = lines[0]?.startsWith("$ ") ? lines[0].slice(2) : null;
  const exitMatch = /^\[exit (\d+)\]$/.exec(lines[1] ?? "");
  const stdoutStart = lines.indexOf("--- stdout");
  const stderrStart = lines.indexOf("--- stderr");
  const stdout =
    stdoutStart >= 0
      ? lines.slice(stdoutStart + 1, stderrStart >= 0 ? stderrStart : undefined)
      : [];
  const stderr = stderrStart >= 0 ? lines.slice(stderrStart + 1) : [];
  return {
    command,
    exitCode: exitMatch ? Number(exitMatch[1]) : null,
    stdout,
    stderr,
    outputLines: [...stdout, ...stderr],
  };
}

function mcpText(text) {
  const json = JSON.parse(text);
  const toolText = json?.response?.result?.content?.[0]?.text;
  assert.equal(typeof toolText, "string", "MCP capture has no response.result.content[0].text");
  return toolText;
}

function mcpJson(text) {
  const toolText = mcpText(text);
  const newline = toolText.indexOf("\n");
  assert.ok(newline >= 0, "MCP tool text has no JSON body after its banner");
  return JSON.parse(toolText.slice(newline + 1));
}

const codingAgents = await loadTsModule(dataPath);
const docsPages = await loadTsModule(path.join(root, "src", "lib", "content", "docs-pages.ts"));

async function fixtureText(name) {
  return readFile(path.join(fixtureDir, name), "utf8");
}

test("fixture copies match the capture digests byte for byte and keep LF", async () => {
  const files = (await readdir(fixtureDir)).sort();
  assert.deepEqual(files, Object.keys(CAPTURE_SHA256).sort());
  for (const name of files) {
    const bytes = await readFile(path.join(fixtureDir, name));
    assert.ok(!bytes.includes(Buffer.from("\r\n")), `${name} contains CRLF`);
    assert.equal(sha256(bytes), CAPTURE_SHA256[name], `${name} digest differs from its capture`);
  }
});

test("every displayed output line appears in order in its fixture capture", async () => {
  assert.ok(codingAgents.codingAgentsCaptures.length >= 10);
  for (const capture of codingAgents.codingAgentsCaptures) {
    const bytes = await readFile(path.join(fixtureDir, capture.file));
    let rawLines;
    if (capture.kind === "mcp") {
      rawLines = sourceLines(mcpText(bytes.toString("utf8")));
    } else if (capture.kind === "text") {
      rawLines = textCaptureParts(bytes.toString("utf8")).outputLines;
    } else if (capture.kind === "file") {
      rawLines = sourceLines(bytes.toString("utf8"));
    } else {
      assert.fail(`${capture.id}: unknown capture kind ${capture.kind}`);
    }
    const lines = displayedLines(capture.output);
    assert.ok(
      lines.some((line) => line !== "..."),
      `${capture.id}: displayed excerpt has no output lines`,
    );
    for (const line of lines) {
      if (line.includes("...") && line !== "...") {
        assert.fail(
          `${capture.id}: a cut must be a line containing only ...: ${JSON.stringify(line)}`,
        );
      }
    }
    let cursor = 0;
    let cutAllowed = false;
    for (const line of lines) {
      if (line === "...") {
        cutAllowed = true;
        continue;
      }
      const index = cutAllowed ? rawLines.indexOf(line, cursor) : cursor;
      assert.ok(
        index >= 0 && rawLines[index] === line,
        `${capture.id}: displayed line missing, out of order or after an unmarked cut in ${capture.file}: ${JSON.stringify(line)}`,
      );
      cursor = index + 1;
      cutAllowed = false;
    }
    assert.ok(
      cutAllowed || rawLines.slice(cursor).every((line) => line === ""),
      `${capture.id}: output ends early without a cut marker`,
    );
  }
});

test("displayed outputs and page sources show no local paths, keys or signatures", async () => {
  const forbidden = [
    { pattern: /[A-Za-z]:\\/, label: "Windows absolute path" },
    { pattern: /[A-Za-z]:\//, label: "Windows drive path" },
    { pattern: /\/(?:Users|home)\//i, label: "home directory path" },
    { pattern: /dev[\\/]temp/i, label: "local temp path" },
    { pattern: /"signature"\s*:/, label: "signature field" },
    { pattern: /"public_key"\s*:/, label: "public key field" },
    { pattern: /"private_key"\s*:/, label: "private key field" },
    { pattern: /BEGIN [A-Z ]*PRIVATE KEY/, label: "private key block" },
  ];
  for (const capture of codingAgents.codingAgentsCaptures) {
    for (const line of displayedLines(capture.output)) {
      for (const { pattern, label } of forbidden) {
        assert.ok(
          !pattern.test(line),
          `${capture.id}: displayed line contains a ${label}: ${JSON.stringify(line)}`,
        );
      }
    }
  }
  for (const filePath of [dataPath, pagePath]) {
    const source = await readFile(filePath, "utf8");
    for (const { pattern, label } of forbidden) {
      assert.ok(!pattern.test(source), `${path.basename(filePath)} contains a ${label}`);
    }
  }
});

test("the page names the model settings and the fields cut from the ledger record", () => {
  const { modelNote } = codingAgents.codingAgentsData;
  assert.equal(modelNote.allowSetting, "LEDGERFUL_MCP_ALLOW_CLOUD_EGRESS=1");
  assert.equal(modelNote.offSetting, "LEDGERFUL_NO_NETWORK=1");
  const ledger = codingAgents.codingAgentsCaptures.find((capture) => capture.id === "ledger-search");
  assert.ok(ledger, "ledger search capture not found");
  assert.match(ledger.caption, /later fields of the record, including its signature and public key, are cut/);
});

test("the displayed diff is the captured diff verbatim", async () => {
  const parts = textCaptureParts(await fixtureText("14-edit-diff.txt"));
  const diffLines = parts.stdout.slice();
  if (diffLines.at(-1) === "") diffLines.pop();
  const displayedDiff = codingAgents.codingAgentsCheck.edit.capture.output;
  assert.equal(displayedDiff.replace(/\n$/, ""), diffLines.join("\n"));
  const lines = displayedDiff.split("\n");
  assert.ok(lines.includes(" "), "the blank context line must be a single space");
  assert.ok(lines.includes('+import { discountFor } from "./discount.ts";'));
  assert.ok(lines.includes("-    totalCents += invoiceTotal(invoice.lines).totalCents;"));
  assert.ok(lines.includes("+    totalCents += total - discountFor(total, 10);"));
});

test("the page states the recorded run came from a script and shows no old-version workaround", async () => {
  assert.equal(
    codingAgents.codingAgentsAsk.promptNote,
    "A script made the tool calls below. No agent conversation was recorded.",
  );
  // The Engine fixed the Windows storage refusal in v0.2.26, so the page must
  // not ask for a new index first.
  const copy = JSON.stringify([codingAgents.codingAgentsAsk, codingAgents.codingAgentsCheck]);
  assert.doesNotMatch(copy, /STORAGE_UNAVAILABLE|On Windows/);
});

test("the three-dots cut rule is stated once near the top and not repeated in captions", async () => {
  assert.ok(
    codingAgents.codingAgentsConnect.repoRootNote.includes(
      "a line containing only ... marks lines omitted from a capture",
    ),
  );
  for (const capture of codingAgents.codingAgentsCaptures) {
    assert.ok(
      !/three dots|cut lines are marked/i.test(capture.caption),
      `${capture.id}: caption repeats the three-dots rule`,
    );
  }
});

test("the first architecture_propose response is cut to the lines that matter", async () => {
  const output = codingAgents.codingAgentsAsk.firstCall.capture.output;
  for (const line of [
    '  "status": "unknown",',
    '  "reasonCodes": [',
    '    "CONTEXT_REQUIRED"',
    '  "permission": "unknown",',
    '    "token": "blake3:fe4f37b67fcf99eb70b3a9f28aaf604f09598816f57da375456c69581f7ff069"',
  ]) {
    assert.ok(output.split("\n").includes(line), `first response is missing ${line}`);
  }
  assert.ok(output.split("\n").includes("..."), "first response must mark its cut");
  assert.ok(!output.includes('"indexHead"'));
  assert.ok(!output.includes('"inputDigest"'));
  assert.ok(!output.includes('"configDigest"'));
});

test("version mentions come from the captures, not typed literals in the page", async () => {
  const versionParts = textCaptureParts(await fixtureText("01-version.txt"));
  const versionMatch = /^ledgerful (\d+\.\d+\.\d+) \(([0-9a-f]+)\)$/.exec(
    versionParts.stdout[0] ?? "",
  );
  assert.ok(versionMatch, "capture 01 version line not found");
  const [, engineVersion, engineBuild] = versionMatch;
  assert.equal(codingAgents.codingAgentsEngineVersion, engineVersion);
  assert.equal(codingAgents.codingAgentsEngineBuild, engineBuild);

  const claudeLine = textCaptureParts(await fixtureText("22-claude-version.txt")).stdout[0];
  const codexLine = textCaptureParts(await fixtureText("26-codex-version.txt")).stdout[0];
  const claudeVersion = /^(\d+\.\d+\.\d+)/.exec(claudeLine)?.[1];
  const codexVersion = /^codex-cli (\d+\.\d+\.\d+)$/.exec(codexLine)?.[1];
  assert.ok(claudeVersion && codexVersion);
  assert.equal(codingAgents.codingAgentsClientVersions.claude.versionOutput, claudeLine);
  assert.equal(codingAgents.codingAgentsClientVersions.claude.version, claudeVersion);
  assert.equal(codingAgents.codingAgentsClientVersions.codex.versionOutput, codexLine);
  assert.equal(codingAgents.codingAgentsClientVersions.codex.version, codexVersion);

  const pageSource = await readFile(pagePath, "utf8");
  assert.ok(!pageSource.includes(engineVersion), "page types the engine version");
  assert.ok(!pageSource.includes(claudeVersion), "page types the Claude Code version");
  assert.ok(!pageSource.includes(codexVersion), "page types the codex-cli version");

  const dataSource = await readFile(dataPath, "utf8");
  assert.equal(dataSource.split(engineVersion).length - 1, 1, "engine version must appear only in the capture copy");
  assert.equal(dataSource.split(claudeVersion).length - 1, 1, "Claude Code version must appear only in the capture copy");
  assert.equal(dataSource.split(codexVersion).length - 1, 1, "codex-cli version must appear only in the capture copy");
});

test("tool names used on the page exist in mcpTools and equal capture request names", async () => {
  const mcpToolNames = new Set(docsPages.mcpTools.map((tool) => tool.name));
  const verifyPlanTool = docsPages.mcpTools.find((tool) => tool.name === "verify_plan");
  assert.equal(
    verifyPlanTool?.description,
    "Predicts the verification plan for current changes and runs nothing.",
  );

  const captureNames = {
    first: JSON.parse(await fixtureText("09-mcp-architecture_propose.json")).request.name,
    second: JSON.parse(await fixtureText("10-mcp-architecture_propose.json")).request.name,
    ledgerSearch: JSON.parse(await fixtureText("11-mcp-ledger_search.json")).request.name,
    changeContext: JSON.parse(await fixtureText("12-mcp-change_context.json")).request.name,
    verifyPlan: JSON.parse(await fixtureText("13-mcp-verify_plan.json")).request.name,
  };
  const tools = codingAgents.codingAgentsToolNames;
  assert.equal(tools.propose, captureNames.first);
  assert.equal(tools.propose, captureNames.second);
  assert.equal(tools.ledgerSearch, captureNames.ledgerSearch);
  assert.equal(tools.changeContext, captureNames.changeContext);
  assert.equal(tools.verifyPlan, captureNames.verifyPlan);

  const pageSource = await readFile(pagePath, "utf8");
  const dataSource = await readFile(dataPath, "utf8");
  const usedNames = new Set(Object.values(tools));
  for (const source of [pageSource, dataSource]) {
    for (const match of source.matchAll(/\b(architecture_propose|ledger_search|change_context|verify_plan)\b/g)) {
      usedNames.add(match[1]);
    }
  }
  for (const name of usedNames) {
    assert.ok(mcpToolNames.has(name), `${name} is not in mcpTools`);
    assert.ok(Object.values(captureNames).includes(name), `${name} does not appear in a capture request`);
  }
});

test("exit codes, commands, counts and the rule id equal the captures", async () => {
  const diffParts = textCaptureParts(await fixtureText("14-edit-diff.txt"));
  const commitParts = textCaptureParts(await fixtureText("16-edit-commit.txt"));
  const reindexParts = textCaptureParts(await fixtureText("17-reindex.txt"));
  const checkParts = textCaptureParts(await fixtureText("18-check-after.txt"));
  const verifyParts = textCaptureParts(await fixtureText("20-verify.txt"));
  const check = codingAgents.codingAgentsCheck;

  assert.equal(check.edit.command, diffParts.command);
  const commitCommandMatch = /^git commit -m "([^"]+)"$/.exec(check.commitCommand);
  assert.ok(commitCommandMatch, "commit command must use -m and quote the message");
  const capturedCommitMessage = /^git commit -m (.+)$/.exec(commitParts.command)?.[1];
  assert.ok(capturedCommitMessage, "capture 16 commit message not found");
  assert.equal(commitCommandMatch[1], capturedCommitMessage);
  assert.equal(check.commitCommand.replaceAll('"', ""), commitParts.command);
  assert.match(check.commitNote, /staged the edit with git add -A first/);
  assert.ok(
    commitParts.stdout.some((line) => line.endsWith(`] ${capturedCommitMessage}`)),
    "commit message must match the captured commit output",
  );
  assert.equal(check.commitExitCode, commitParts.exitCode);
  assert.equal(check.commitExitCode, 0);
  assert.equal(check.reindexCommand, reindexParts.command);
  assert.equal(check.reindexExitCode, reindexParts.exitCode);
  assert.equal(check.reindexExitCode, 0);
  assert.equal(check.check.command, checkParts.command);
  assert.equal(check.check.exitCode, checkParts.exitCode);
  assert.equal(check.check.exitCode, 1);
  assert.equal(check.verify.command, verifyParts.command);
  assert.equal(check.verify.exitCode, verifyParts.exitCode);
  assert.equal(check.verify.exitCode, 0);
  assert.ok(!("capture" in check.verify), "verify JSON block must not be kept with the verify table");
  const pageSource = await readFile(pagePath, "utf8");
  assert.ok(pageSource.includes("check.verify.steps.map"), "verify table must be displayed");
  assert.ok(!pageSource.includes("check.verify.capture"), "verify JSON block must not be displayed");

  const connect = codingAgents.codingAgentsConnect;
  assert.equal(connect.claude.addCommand, textCaptureParts(await fixtureText("23-claude-add.txt")).command);
  assert.equal(connect.codex.addCommand, textCaptureParts(await fixtureText("27-codex-add.txt")).command);
  assert.equal(connect.claude.listCapture.command, textCaptureParts(await fixtureText("24-claude-list.txt")).command);
  assert.equal(connect.codex.listCapture.command, textCaptureParts(await fixtureText("28-codex-list.txt")).command);
  assert.equal(
    codingAgents.codingAgentsClientVersions.claude.versionCommand,
    textCaptureParts(await fixtureText("22-claude-version.txt")).command,
  );
  assert.equal(
    codingAgents.codingAgentsClientVersions.codex.versionCommand,
    textCaptureParts(await fixtureText("26-codex-version.txt")).command,
  );

  const ruleSource = await fixtureText("architecture.toml");
  assert.equal(codingAgents.codingAgentsRule.id, /^id = "([^"]+)"$/m.exec(ruleSource)?.[1]);
  assert.equal(codingAgents.codingAgentsRule.effect, /^effect = "([^"]+)"$/m.exec(ruleSource)?.[1]);
  assert.equal(codingAgents.codingAgentsRule.from, /^from = "([^"]+)"$/m.exec(ruleSource)?.[1]);
  assert.equal(codingAgents.codingAgentsRule.to, /^to = "([^"]+)"$/m.exec(ruleSource)?.[1]);

  const firstJson = JSON.parse(await fixtureText("09-mcp-architecture_propose.json"));
  const secondJson = JSON.parse(await fixtureText("10-mcp-architecture_propose.json"));
  const evaluated = mcpJson(await fixtureText("10-mcp-architecture_propose.json"));
  assert.deepEqual(codingAgents.codingAgentsAsk.firstCall.request, firstJson.request.arguments);
  assert.deepEqual(codingAgents.codingAgentsAsk.secondCall.request, secondJson.request.arguments);
  const evaluatedOutput = codingAgents.codingAgentsAsk.secondCall.capture.output;
  for (const field of [
    "status",
    "permission",
    "sourceComponent",
    "targetComponent",
    "ruleDecision",
    "ruleId",
    "cycleEffect",
  ]) {
    assert.ok(
      evaluatedOutput.includes(`"${field}": ${JSON.stringify(evaluated[field])}`),
      `${field} is not displayed in the evaluated response`,
    );
  }
  assert.equal(evaluated.ruleId, codingAgents.codingAgentsRule.id);
  assert.equal(evaluated.permission, "unknown");

  const ledgerJson = JSON.parse(await fixtureText("11-mcp-ledger_search.json"));
  const ledgerEntries = mcpJson(await fixtureText("11-mcp-ledger_search.json"));
  assert.deepEqual(codingAgents.codingAgentsWhy.ledgerSearch.request, ledgerJson.request.arguments);
  const decision = codingAgents.codingAgentsWhy.decision;
  assert.equal(decision.category, ledgerEntries[0].category);
  assert.equal(decision.entity, ledgerEntries[0].entity);

  const contextJson = JSON.parse(await fixtureText("12-mcp-change_context.json"));
  const context = mcpJson(await fixtureText("12-mcp-change_context.json"));
  assert.deepEqual(codingAgents.codingAgentsWhy.changeContext.request, contextJson.request.arguments);
  assert.equal(context.testCoverage.mappedCount, 0);
  const monthlyReport = context.testCoverage.unmapped.find((entry) => entry.symbol === "monthlyReport");
  assert.ok(monthlyReport, "monthlyReport missing from unmapped test context");
  assert.equal(monthlyReport.mappingKind, "none");
  assert.ok(codingAgents.codingAgentsWhy.changeContext.capture.output.includes('"mappingKind": "none"'));
  assert.equal(
    codingAgents.codingAgentsWhy.missingNote,
    "No mapped test was found for monthlyReport. Ledgerful reports that gap instead of hiding it.",
  );

  const checkResult = JSON.parse(checkParts.stdout.join("\n"));
  assert.equal(check.check.violationCount, checkResult.violations.length);
  assert.equal(check.check.violationCount, 1);
  assert.equal(check.check.violationRuleId, checkResult.violations[0].ruleId);
  assert.equal(check.check.violationRuleId, codingAgents.codingAgentsRule.id);
  assert.equal(check.check.violationRuleId, evaluated.ruleId);

  const verifyResult = JSON.parse(verifyParts.stdout.join("\n"));
  assert.deepEqual(check.verify.steps, verifyResult.steps);
  assert.equal(check.verify.steps.length, 4);
  for (const step of check.verify.steps) {
    assert.equal(step.exitCode, 0);
    assert.equal(step.status, "pass");
  }
  for (const field of ["plannedSteps", "recordedSteps", "passedSteps", "failedSteps"]) {
    assert.equal(check.verify.totals[field], verifyResult.executionAssurance[field], field);
  }
  assert.equal(check.verify.totals.plannedSteps, 4);
  assert.equal(check.verify.totals.recordedSteps, 4);
  assert.equal(check.verify.totals.passedSteps, 4);
  assert.equal(check.verify.totals.failedSteps, 0);

  const planResult = mcpJson(await fixtureText("13-mcp-verify_plan.json"));
  const plan = codingAgents.codingAgentsAnswers.verifyPlan;
  for (const field of ["plannedSteps", "recordedSteps"]) {
    assert.equal(plan[field], planResult.executionAssurance[field], field);
  }
  assert.equal(plan.plannedSteps, 4);
  assert.equal(plan.recordedSteps, 0);
});
