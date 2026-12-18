/**
 * Builder for the inspectable change example on /docs/change-review (0673).
 *
 * Pure function: takes the published capture receipt, the executed
 * verification JSON and the SHA-256 of that file, checks every revision
 * binding from the 0673 spec, and returns one example built only from those
 * inputs. A failed binding throws with the field name so a hosted build fails
 * instead of combining two revisions. Missing optional facts become explicit
 * unavailable states with a reason.
 */

export type ChangeExampleFactSource = "invoice-capture.json" | "verify-executed.json";

export type ChangeExampleAvailable<T> = {
  state: "available";
  value: T;
  sourceFile: ChangeExampleFactSource;
  sourceField: string;
  recordedValue: string;
  command: string | null;
};

export type ChangeExampleUnavailable = {
  state: "unavailable";
  reason: string;
};

export type ChangeExampleFact<T> =
  | ChangeExampleAvailable<T>
  | ChangeExampleUnavailable;

export type ChangeExampleEditedFile = {
  path: string;
  role: "Edited file" | "Edited test file";
  sourceField: string;
  recordedValue: string;
};

export type ChangeExampleCaller = {
  path: string;
  sourceField: string;
  recordedValue: string;
};

export type ChangeExampleAddedDependency = {
  from: string;
  to: string;
  className: string;
  sourceField: string;
  recordedValue: string;
};

export type ChangeExampleCoupling = {
  strength: string;
  fileA: string;
  fileB: string;
  sourceField: string;
  recordedValue: string;
};

export type ChangeExampleEvidence = {
  command: string;
  sourceFile: ChangeExampleFactSource;
  sourceField: string;
  recordedValue: string;
  meaning: string;
};

export type ChangeExamplePathRow = {
  path: string;
  roles: string[];
  roleLabel: string;
  evidence: ChangeExampleEvidence[];
};

export type ChangeExampleVerificationTotals = {
  planned: number;
  recorded: number;
  passed: number;
  failed: number;
  command: string;
  sourceField: string;
  recordedValue: string;
};

export type ChangeExamplePlannedStep = {
  command: string;
  state: "planned";
  statusLabel: "Planned";
  sourceField: string;
  recordedValue: string;
};

export type ChangeExamplePlannedCommands = {
  command: string;
  steps: ChangeExamplePlannedStep[];
  sourceField: string;
  recordedValue: string;
};

export type ChangeExampleRecordedStep = {
  command: string;
  exitCode: number;
  status: string;
  statusLabel: string;
  sourceField: string;
  recordedValue: string;
};

export type ChangeExampleRecordedResults = {
  command: string;
  steps: ChangeExampleRecordedStep[];
  sourceField: string;
  recordedValue: string;
};

export type ChangeExample = {
  revisions: { parentOid: string; childOid: string };
  verifyExecutedSha256: string;
  editedFiles: ChangeExampleFact<ChangeExampleEditedFile[]>;
  callers: ChangeExampleFact<ChangeExampleCaller[]>;
  addedDependency: ChangeExampleFact<ChangeExampleAddedDependency>;
  couplings: ChangeExampleFact<ChangeExampleCoupling[]>;
  observedPaths: ChangeExamplePathRow[];
  verificationTotals: ChangeExampleFact<ChangeExampleVerificationTotals>;
  plannedCommands: ChangeExampleFact<ChangeExamplePlannedCommands>;
  recordedResults: ChangeExampleFact<ChangeExampleRecordedResults>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function recordField(value: unknown, key: string): Record<string, unknown> | null {
  if (!isRecord(value)) return null;
  const child = value[key];
  return isRecord(child) ? child : null;
}

function arrayField(value: unknown, key: string): unknown[] | null {
  if (!isRecord(value)) return null;
  const child = value[key];
  return Array.isArray(child) ? child : null;
}

function stringValue(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function numberValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function unavailable<T>(reason: string): ChangeExampleFact<T> {
  return { state: "unavailable", reason };
}

function available<T>(
  value: T,
  sourceFile: ChangeExampleFactSource,
  sourceField: string,
  recordedValue: string,
  command: string | null,
): ChangeExampleAvailable<T> {
  return { state: "available", value, sourceFile, sourceField, recordedValue, command };
}

function requireBindingString(root: unknown, field: string, segments: string[]): string {
  let current: unknown = root;
  for (const segment of segments) {
    if (!isRecord(current) || !Object.prototype.hasOwnProperty.call(current, segment)) {
      throw new Error(`Change example binding failed: ${field} is missing.`);
    }
    current = current[segment];
  }
  if (typeof current !== "string" || current.length === 0) {
    throw new Error(`Change example binding failed: ${field} is missing or empty.`);
  }
  return current;
}

function assertBinding(
  field: string,
  actual: string,
  expectedField: string,
  expected: string,
): void {
  if (actual !== expected) {
    throw new Error(
      `Change example binding failed: ${field} (${JSON.stringify(actual)}) does not equal ${expectedField} (${JSON.stringify(expected)}).`,
    );
  }
}

function commandText(receipt: Record<string, unknown>, key: string): string | null {
  const commands = recordField(receipt, "commands");
  const entry = commands ? recordField(commands, key) : null;
  if (!entry) return null;
  const command = stringValue(entry.command);
  if (!command || command.trim().length === 0) return null;
  const argv: unknown = entry.argv;
  if (
    !Array.isArray(argv) ||
    argv.length === 0 ||
    !argv.every(
      (part): part is string => typeof part === "string" && part.trim().length > 0,
    )
  ) {
    return null;
  }
  const text = [command, ...argv.slice(1)].join(" ").trim();
  return text.length > 0 ? text : null;
}

function missingCommand(commandKey: string, subject: string): ChangeExampleUnavailable {
  return {
    state: "unavailable",
    reason: `commands.${commandKey} is missing or not readable, so ${subject} cannot be shown.`,
  };
}

function checkBindings(receipt: unknown, verifyExecutedSha256: string): {
  parentOid: string;
  childOid: string;
} {
  const childOid = requireBindingString(receipt, "fixture.child.oid", ["fixture", "child", "oid"]);
  const parentOid = requireBindingString(receipt, "fixture.parent.oid", [
    "fixture",
    "parent",
    "oid",
  ]);

  assertBinding(
    "scanImpact.head",
    requireBindingString(receipt, "scanImpact.head", ["scanImpact", "head"]),
    "fixture.child.oid",
    childOid,
  );
  for (const commandKey of [
    "scan-impact",
    "verify-dry-run",
    "verify-executed",
    "baseline-compare",
  ]) {
    const field = `commands.${commandKey}.head`;
    assertBinding(
      field,
      requireBindingString(receipt, field, ["commands", commandKey, "head"]),
      "fixture.child.oid",
      childOid,
    );
  }
  assertBinding(
    "dashboardApi.changeEvidence.head",
    requireBindingString(receipt, "dashboardApi.changeEvidence.head", [
      "dashboardApi",
      "changeEvidence",
      "head",
    ]),
    "fixture.child.oid",
    childOid,
  );
  assertBinding(
    "commands.baseline-create.head",
    requireBindingString(receipt, "commands.baseline-create.head", [
      "commands",
      "baseline-create",
      "head",
    ]),
    "fixture.parent.oid",
    parentOid,
  );
  assertBinding(
    "dashboardApi.changeEvidence.base",
    requireBindingString(receipt, "dashboardApi.changeEvidence.base", [
      "dashboardApi",
      "changeEvidence",
      "base",
    ]),
    "fixture.parent.oid",
    parentOid,
  );

  if (typeof verifyExecutedSha256 !== "string" || !/^[0-9a-f]{64}$/.test(verifyExecutedSha256)) {
    throw new Error(
      "Change example binding failed: verify-executed.json SHA-256 digest is missing or malformed.",
    );
  }
  const rawDigestField = 'rawFiles["verify-executed.json"].sha256';
  assertBinding(
    rawDigestField,
    requireBindingString(receipt, rawDigestField, [
      "rawFiles",
      "verify-executed.json",
      "sha256",
    ]),
    "verify-executed.json SHA-256",
    verifyExecutedSha256,
  );
  const stdoutDigestField = 'commands["verify-executed"].stdout.sha256';
  assertBinding(
    stdoutDigestField,
    requireBindingString(receipt, stdoutDigestField, [
      "commands",
      "verify-executed",
      "stdout",
      "sha256",
    ]),
    "verify-executed.json SHA-256",
    verifyExecutedSha256,
  );

  return { parentOid, childOid };
}

function isTestFilePath(filePath: string): boolean {
  const normalized = filePath.replaceAll("\\", "/").toLowerCase();
  return (
    /(^|\/)(__tests__|tests?)\//.test(normalized) ||
    /\.(test|spec)\.[^/]+$/.test(normalized)
  );
}

function buildEditedFiles(
  receipt: Record<string, unknown>,
  baselineCompareCommand: string | null,
): ChangeExampleFact<ChangeExampleEditedFile[]> {
  if (!baselineCompareCommand) {
    return missingCommand("baseline-compare", "the edited files");
  }
  const comparison = recordField(receipt, "comparison");
  if (!comparison) return unavailable("invoice-capture.json comparison is missing.");
  const changedFiles = arrayField(comparison, "changedFiles");
  if (!changedFiles || changedFiles.length === 0) {
    return unavailable("comparison.changedFiles is missing or empty.");
  }
  const files: ChangeExampleEditedFile[] = [];
  for (let index = 0; index < changedFiles.length; index += 1) {
    const path = stringValue(changedFiles[index]);
    if (!path) {
      return unavailable(`comparison.changedFiles[${index}] is missing or not a string.`);
    }
    files.push({
      path,
      role: isTestFilePath(path) ? "Edited test file" : "Edited file",
      sourceField: `comparison.changedFiles[${index}]`,
      recordedValue: JSON.stringify(path),
    });
  }
  return available(
    files,
    "invoice-capture.json",
    "comparison.changedFiles",
    JSON.stringify(changedFiles),
    baselineCompareCommand,
  );
}

function buildCallers(
  receipt: Record<string, unknown>,
  scanImpactCommand: string | null,
): ChangeExampleFact<ChangeExampleCaller[]> {
  if (!scanImpactCommand) {
    return missingCommand("scan-impact", "the callers");
  }
  const scanImpact = recordField(receipt, "scanImpact");
  if (!scanImpact) return unavailable("invoice-capture.json scanImpact is missing.");
  const paths = arrayField(scanImpact, "mustTouchFiles");
  if (!paths || paths.length === 0) {
    return unavailable("scanImpact.mustTouchFiles is missing or empty.");
  }
  const callers: ChangeExampleCaller[] = [];
  for (let index = 0; index < paths.length; index += 1) {
    const path = stringValue(paths[index]);
    if (!path) {
      return unavailable(`scanImpact.mustTouchFiles[${index}] is missing or not a string.`);
    }
    callers.push({
      path,
      sourceField: `scanImpact.mustTouchFiles[${index}]`,
      recordedValue: JSON.stringify(path),
    });
  }
  return available(
    callers,
    "invoice-capture.json",
    "scanImpact.mustTouchFiles",
    JSON.stringify(paths),
    scanImpactCommand,
  );
}

function buildAddedDependency(
  receipt: Record<string, unknown>,
  baselineCompareCommand: string | null,
): ChangeExampleFact<ChangeExampleAddedDependency> {
  if (!baselineCompareCommand) {
    return missingCommand("baseline-compare", "the added dependency");
  }
  const comparison = recordField(receipt, "comparison");
  if (!comparison) return unavailable("invoice-capture.json comparison is missing.");
  const items = arrayField(comparison, "items");
  if (!items) return unavailable("comparison.items is missing.");
  const addedIndexes: number[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (isRecord(item) && item.class === "added") addedIndexes.push(index);
  }
  if (addedIndexes.length === 0) {
    return unavailable("The comparison records no added dependency.");
  }
  if (addedIndexes.length > 1) {
    return unavailable(
      `The comparison records ${addedIndexes.length} added dependencies instead of one.`,
    );
  }
  const index = addedIndexes[0];
  const item = items[index];
  if (!isRecord(item)) return unavailable(`comparison.items[${index}] is not an object.`);
  const from = stringValue(item.srcPath);
  const to = stringValue(item.dstPath);
  const className = stringValue(item.class);
  if (!from || !to || !className) {
    return unavailable(`comparison.items[${index}] is missing srcPath, dstPath or class.`);
  }
  return available(
    {
      from,
      to,
      className,
      sourceField: `comparison.items[${index}]`,
      recordedValue: JSON.stringify(item),
    },
    "invoice-capture.json",
    `comparison.items[${index}]`,
    JSON.stringify(item),
    baselineCompareCommand,
  );
}

function buildCouplings(
  receipt: Record<string, unknown>,
  scanImpactCommand: string | null,
): ChangeExampleFact<ChangeExampleCoupling[]> {
  if (!scanImpactCommand) {
    return missingCommand("scan-impact", "the files that often changed together");
  }
  const scanImpact = recordField(receipt, "scanImpact");
  if (!scanImpact) return unavailable("invoice-capture.json scanImpact is missing.");
  const couplings = arrayField(scanImpact, "couplings");
  if (!couplings) {
    return unavailable("scanImpact.couplings is missing.");
  }
  if (couplings.length === 0) {
    return unavailable("The impact scan recorded no files that often changed together.");
  }
  const result: ChangeExampleCoupling[] = [];
  for (let index = 0; index < couplings.length; index += 1) {
    const raw = couplings[index];
    if (!isRecord(raw)) {
      return unavailable(`scanImpact.couplings[${index}] is not an object.`);
    }
    const strength = stringValue(raw.strength);
    const fileA = stringValue(raw.fileA);
    const fileB = stringValue(raw.fileB);
    if (!strength || !fileA || !fileB) {
      return unavailable(
        `scanImpact.couplings[${index}] is missing strength, fileA or fileB.`,
      );
    }
    result.push({
      strength,
      fileA,
      fileB,
      sourceField: `scanImpact.couplings[${index}]`,
      recordedValue: JSON.stringify(raw),
    });
  }
  return available(
    result,
    "invoice-capture.json",
    "scanImpact.couplings",
    JSON.stringify(couplings),
    scanImpactCommand,
  );
}

const MAIN_ROLE_ORDER = [
  "Edited file",
  "Edited test file",
  "Caller",
  "Added dependency target",
  "Often changed together",
] as const;

function mainRole(roles: string[]): string {
  for (const role of MAIN_ROLE_ORDER) {
    if (roles.includes(role)) return role;
  }
  return roles[0] ?? "";
}

function buildObservedPaths(
  editedFiles: ChangeExampleFact<ChangeExampleEditedFile[]>,
  callers: ChangeExampleFact<ChangeExampleCaller[]>,
  addedDependency: ChangeExampleFact<ChangeExampleAddedDependency>,
  couplings: ChangeExampleFact<ChangeExampleCoupling[]>,
  baselineCompareCommand: string | null,
  scanImpactCommand: string | null,
): ChangeExamplePathRow[] {
  const order: string[] = [];
  const rows = new Map<string, { roles: string[]; evidence: ChangeExampleEvidence[] }>();

  const add = (
    path: string,
    role: string,
    evidence: ChangeExampleEvidence,
  ): void => {
    let row = rows.get(path);
    if (!row) {
      row = { roles: [], evidence: [] };
      rows.set(path, row);
      order.push(path);
    }
    if (!row.roles.includes(role)) row.roles.push(role);
    const duplicate = row.evidence.some(
      (entry) =>
        entry.sourceField === evidence.sourceField &&
        entry.recordedValue === evidence.recordedValue &&
        entry.command === evidence.command &&
        entry.meaning === evidence.meaning,
    );
    if (!duplicate) row.evidence.push(evidence);
  };

  if (baselineCompareCommand && editedFiles.state === "available") {
    for (const file of editedFiles.value) {
      add(file.path, file.role, {
        command: baselineCompareCommand,
        sourceFile: "invoice-capture.json",
        sourceField: file.sourceField,
        recordedValue: file.recordedValue,
        meaning: "The comparison lists this as a changed file.",
      });
    }
  }
  if (scanImpactCommand && callers.state === "available") {
    for (const caller of callers.value) {
      add(caller.path, "Caller", {
        command: scanImpactCommand,
        sourceFile: "invoice-capture.json",
        sourceField: caller.sourceField,
        recordedValue: caller.recordedValue,
        meaning:
          "The scan lists this as a must-touch file. Its output names a function here that calls the edited code.",
      });
    }
  }
  if (baselineCompareCommand && addedDependency.state === "available") {
    const dependency = addedDependency.value;
    add(dependency.to, "Added dependency target", {
      command: baselineCompareCommand,
      sourceFile: "invoice-capture.json",
      sourceField: dependency.sourceField,
      recordedValue: dependency.recordedValue,
      meaning: `The comparison found a new call from ${dependency.from} to this file.`,
    });
  }
  if (scanImpactCommand && couplings.state === "available") {
    for (const coupling of couplings.value) {
      const shared = {
        command: scanImpactCommand,
        sourceFile: "invoice-capture.json" as const,
        sourceField: coupling.sourceField,
        recordedValue: coupling.recordedValue,
      };
      add(coupling.fileA, "Often changed together", {
        ...shared,
        meaning: `The scan reports ${coupling.strength} coupling with ${coupling.fileB}, based on past commits.`,
      });
      add(coupling.fileB, "Often changed together", {
        ...shared,
        meaning: `The scan reports ${coupling.strength} coupling with ${coupling.fileA}, based on past commits.`,
      });
    }
  }

  return order.map((path) => {
    const row = rows.get(path)!;
    return {
      path,
      roles: row.roles,
      roleLabel: mainRole(row.roles),
      evidence: row.evidence,
    };
  });
}

function stepOutcome(status: unknown, exitCode: unknown): "passed" | "failed" | null {
  const label = typeof status === "string" ? recordedStatusLabel(status) : null;
  if (label === "Passed" && exitCode === 0) return "passed";
  if (label === "Failed" && typeof exitCode === "number" && exitCode !== 0) return "failed";
  return null;
}

function buildVerificationTotals(
  verifyExecuted: unknown,
  verifyExecutedCommand: string | null,
): ChangeExampleFact<ChangeExampleVerificationTotals> {
  if (!verifyExecutedCommand) {
    return missingCommand("verify-executed", "the verification totals");
  }
  if (!isRecord(verifyExecuted)) {
    return unavailable("verify-executed.json is missing.");
  }
  const assurance = recordField(verifyExecuted, "executionAssurance");
  if (!assurance) {
    return unavailable("verify-executed.json executionAssurance is missing.");
  }
  const fields = [
    ["plannedSteps", "planned"],
    ["recordedSteps", "recorded"],
    ["passedSteps", "passed"],
    ["failedSteps", "failed"],
  ] as const;
  const values: Record<string, number> = {};
  for (const [sourceName, targetName] of fields) {
    const raw = assurance[sourceName];
    if (typeof raw !== "number" || !Number.isFinite(raw)) {
      return unavailable(
        `verify-executed.json executionAssurance.${sourceName} is missing or not a number.`,
      );
    }
    if (!Number.isSafeInteger(raw) || raw < 0) {
      return unavailable(
        `verify-executed.json executionAssurance.${sourceName} is not a nonnegative safe integer.`,
      );
    }
    values[targetName] = raw;
  }
  const rawSteps = arrayField(verifyExecuted, "steps");
  if (!rawSteps) {
    return unavailable(
      "verify-executed.json steps is missing or not an array, so executionAssurance does not match its recorded steps.",
    );
  }
  const outcomes = rawSteps.map((step) =>
    isRecord(step) ? stepOutcome(step.status, step.exitCode) : null,
  );
  if (outcomes.some((outcome) => outcome === null)) {
    return unavailable(
      "verify-executed.json executionAssurance does not match its recorded steps.",
    );
  }
  if (
    values.recorded !== outcomes.length ||
    values.passed !== outcomes.filter((outcome) => outcome === "passed").length ||
    values.failed !== outcomes.filter((outcome) => outcome === "failed").length ||
    values.passed + values.failed !== values.recorded ||
    values.planned < values.recorded
  ) {
    return unavailable(
      "verify-executed.json executionAssurance does not match its recorded steps.",
    );
  }
  return available(
    {
      planned: values.planned,
      recorded: values.recorded,
      passed: values.passed,
      failed: values.failed,
      command: verifyExecutedCommand,
      sourceField: "executionAssurance",
      recordedValue: JSON.stringify(assurance),
    },
    "verify-executed.json",
    "executionAssurance",
    JSON.stringify(assurance),
    verifyExecutedCommand,
  );
}

function hasRecordedDryRunResult(step: Record<string, unknown>): boolean {
  for (const field of ["exitCode", "durationMs"]) {
    if (
      Object.prototype.hasOwnProperty.call(step, field) &&
      step[field] !== null &&
      step[field] !== undefined
    ) {
      return true;
    }
  }
  if (step.recorded === true) return true;
  if (step.result !== null && step.result !== undefined) return true;
  const status = stringValue(step.status);
  return status !== null && status.toLowerCase() !== "planned";
}

function buildPlannedCommands(
  receipt: Record<string, unknown>,
  verifyDryRunCommand: string | null,
): ChangeExampleFact<ChangeExamplePlannedCommands> {
  if (!verifyDryRunCommand) {
    return missingCommand("verify-dry-run", "the planned commands");
  }
  const verification = recordField(receipt, "verification");
  if (!verification) return unavailable("invoice-capture.json verification is missing.");
  const dryRun = recordField(verification, "dryRun");
  if (!dryRun) return unavailable("verification.dryRun is missing.");
  if (dryRun.executed !== false) {
    const executed =
      dryRun.executed === undefined
        ? "verification.dryRun.executed is missing"
        : `verification.dryRun.executed is ${JSON.stringify(dryRun.executed)}`;
    return unavailable(
      `${executed}, not false, so the dry run is not shown as unexecuted.`,
    );
  }
  const rawSteps = arrayField(dryRun, "steps");
  if (!rawSteps || rawSteps.length === 0) {
    return unavailable("verification.dryRun.steps is missing or empty.");
  }
  const steps: ChangeExamplePlannedStep[] = [];
  for (let index = 0; index < rawSteps.length; index += 1) {
    const raw = rawSteps[index];
    if (!isRecord(raw)) {
      return unavailable(`verification.dryRun.steps[${index}] is not an object.`);
    }
    const command = stringValue(raw.command);
    if (!command) {
      return unavailable(`verification.dryRun.steps[${index}].command is missing.`);
    }
    if (hasRecordedDryRunResult(raw)) {
      return unavailable(
        `verification.dryRun.steps[${index}] has a recorded result, so the dry run is not shown as unexecuted.`,
      );
    }
    if (stringValue(raw.status)?.toLowerCase() !== "planned") {
      return unavailable(`verification.dryRun.steps[${index}].status is missing.`);
    }
    steps.push({
      command,
      state: "planned",
      statusLabel: "Planned",
      sourceField: `verification.dryRun.steps[${index}]`,
      recordedValue: JSON.stringify(raw),
    });
  }
  return available(
    {
      command: verifyDryRunCommand,
      steps,
      sourceField: "verification.dryRun.steps",
      recordedValue: JSON.stringify(rawSteps),
    },
    "invoice-capture.json",
    "verification.dryRun.steps",
    JSON.stringify(rawSteps),
    verifyDryRunCommand,
  );
}

function recordedStatusLabel(status: string): string {
  const lower = status.toLowerCase();
  if (lower === "planned") return "Planned";
  if (lower === "pass" || lower === "passed") return "Passed";
  if (lower === "fail" || lower === "failed") return "Failed";
  return status;
}

function buildRecordedResults(
  verifyExecuted: unknown,
  verifyExecutedCommand: string | null,
): ChangeExampleFact<ChangeExampleRecordedResults> {
  if (!verifyExecutedCommand) {
    return missingCommand("verify-executed", "the recorded results");
  }
  if (!isRecord(verifyExecuted)) {
    return unavailable("verify-executed.json is missing.");
  }
  const rawSteps = arrayField(verifyExecuted, "steps");
  if (!rawSteps || rawSteps.length === 0) {
    return unavailable("verify-executed.json records no executed command results.");
  }
  const steps: ChangeExampleRecordedStep[] = [];
  for (let index = 0; index < rawSteps.length; index += 1) {
    const raw = rawSteps[index];
    if (!isRecord(raw)) {
      return unavailable(`verify-executed.json steps[${index}] is not an object.`);
    }
    const command = stringValue(raw.command);
    if (!command) {
      return unavailable(`verify-executed.json steps[${index}].command is missing.`);
    }
    const exitCode = numberValue(raw.exitCode);
    if (exitCode === null) {
      return unavailable(`verify-executed.json steps[${index}].exitCode is missing.`);
    }
    const status = stringValue(raw.status);
    if (!status) {
      return unavailable(`verify-executed.json steps[${index}].status is missing.`);
    }
    if (stepOutcome(status, exitCode) === null) {
      return unavailable(
        `verify-executed.json steps[${index}] records status ${JSON.stringify(status)} with exit code ${exitCode}, which do not agree.`,
      );
    }
    steps.push({
      command,
      exitCode,
      status,
      statusLabel: recordedStatusLabel(status),
      sourceField: `steps[${index}]`,
      recordedValue: JSON.stringify(raw),
    });
  }
  return available(
    {
      command: verifyExecutedCommand,
      steps,
      sourceField: "steps",
      recordedValue: JSON.stringify(rawSteps),
    },
    "verify-executed.json",
    "steps",
    JSON.stringify(rawSteps),
    verifyExecutedCommand,
  );
}

export function buildChangeExample(
  receiptInput: unknown,
  verifyExecutedInput: unknown,
  verifyExecutedSha256: string,
): ChangeExample {
  if (!isRecord(receiptInput)) {
    throw new Error("Change example binding failed: invoice-capture.json receipt is missing.");
  }
  const { parentOid, childOid } = checkBindings(receiptInput, verifyExecutedSha256);
  const receipt = receiptInput;
  const baselineCompareCommand = commandText(receipt, "baseline-compare");
  const scanImpactCommand = commandText(receipt, "scan-impact");
  const verifyDryRunCommand = commandText(receipt, "verify-dry-run");
  const verifyExecutedCommand = commandText(receipt, "verify-executed");

  const editedFiles = buildEditedFiles(receipt, baselineCompareCommand);
  const callers = buildCallers(receipt, scanImpactCommand);
  const addedDependency = buildAddedDependency(receipt, baselineCompareCommand);
  const couplings = buildCouplings(receipt, scanImpactCommand);
  const observedPaths = buildObservedPaths(
    editedFiles,
    callers,
    addedDependency,
    couplings,
    baselineCompareCommand,
    scanImpactCommand,
  );
  const verificationTotals = buildVerificationTotals(
    verifyExecutedInput,
    verifyExecutedCommand,
  );
  const plannedCommands = buildPlannedCommands(receipt, verifyDryRunCommand);
  const recordedResults = buildRecordedResults(verifyExecutedInput, verifyExecutedCommand);

  return {
    revisions: { parentOid, childOid },
    verifyExecutedSha256,
    editedFiles,
    callers,
    addedDependency,
    couplings,
    observedPaths,
    verificationTotals,
    plannedCommands,
    recordedResults,
  };
}
