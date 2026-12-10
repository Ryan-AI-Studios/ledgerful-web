import { spawnSync } from "node:child_process";
import { appendFile, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { immutableOrigin, publicOrigin } from "./deployment-target.mjs";
import { anonymousDeploymentUrl } from "./deployment-requests.mjs";
import { readAliasAssignment, requireSameAssignment } from "./vercel-deployment.mjs";
import { outcomeCode } from "./smoke-receipt.mjs";

// Each subprocess gets only the platform settings and inputs it needs.
const platformVariables = new Set([
  "PATH", "PATHEXT", "COMSPEC", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR",
  "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "CI", "PLAYWRIGHT_BROWSERS_PATH",
]);

export function platformEnvironment(env) {
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => platformVariables.has(name.toUpperCase())),
  );
}

export function smokeEnvironment(target, env) {
  const preview = target.environment === "Preview";
  if (preview && (target.target !== "immutable" || target.expect_indexing !== "false")) {
    throw new Error("Preview smoke requires the immutable target with indexing disabled");
  }
  const origin = immutableOrigin(target.immutable_origin);
  const alias = target.target === "public-alias";
  const prebuilt = /^dpl_[A-Za-z0-9]+$/.test(target.deployment_id ?? "");
  const numericId = /^[1-9][0-9]*$/;
  if (!(target.target === "immutable" || alias) ||
      (!preview && target.environment !== "Production") ||
      (!preview && target.expect_indexing !== "true") ||
      target.base_url !== (alias ? publicOrigin : origin) ||
      !/^[0-9a-f]{40}$/.test(target.sha ?? "") ||
      (!prebuilt && !numericId.test(target.deployment_id ?? "")) ||
      (!prebuilt && !numericId.test(target.status_id ?? ""))) {
    throw new Error("Expected a resolved deployment tuple for smoke execution");
  }
  anonymousDeploymentUrl(target.base_url, {
    ...env,
    DEPLOYMENT_ENVIRONMENT: target.environment,
    DEPLOYMENT_TARGET: target.target,
  });

  // A protected immutable target is reached with the project's automation
  // bypass: always for Preview, and for Production only when this is a manual
  // smoke from trusted main. The header itself is scoped to the immutable
  // origin by the request layer and the Playwright fixture; a public-alias
  // probe never receives the secret.
  const trustedMain = env.DEPLOYMENT_TRUSTED_MAIN === "true";
  const bypass =
    Boolean(env.VERCEL_AUTOMATION_BYPASS_SECRET) &&
    target.target === "immutable" &&
    (preview || trustedMain);

  const child = {
    ...platformEnvironment(env),
    PLAYWRIGHT_BASE_URL: target.base_url,
    EXPECT_INDEXING: target.expect_indexing,
    DEPLOYMENT_SHA: target.sha,
    DEPLOYMENT_ID: target.deployment_id,
    DEPLOYMENT_STATUS_ID: target.status_id,
    DEPLOYMENT_IMMUTABLE_ORIGIN: origin,
    DEPLOYMENT_ENVIRONMENT: target.environment,
    DEPLOYMENT_TARGET: target.target,
    DEPLOYMENT_TRUSTED_MAIN: trustedMain ? "true" : "false",
  };
  for (const key of ["ENABLE_SOC2_MAPPING", "DEPLOYMENT_PACKAGE_DIR", "GITHUB_RUN_ID"]) {
    if (env[key] !== undefined) child[key] = env[key];
  }
  if (bypass) {
    child.VERCEL_AUTOMATION_BYPASS_SECRET = env.VERCEL_AUTOMATION_BYPASS_SECRET;
  }
  return child;
}

function resultReachedTheBrowser(result) {
  if (result?.status === "skipped") return false;
  const errors = Array.isArray(result?.errors) ? result.errors : [];
  // Playwright records a launch failure as a failed test. It is an
  // infrastructure failure, not evidence that the page was exercised.
  if (errors.some((error) =>
    /^(?:\w*Error:\s*)*browserType\.launch:/.test(String(error?.message ?? "")))) {
    return false;
  }
  return true;
}

export async function browserRan(reportPath) {
  try {
    const report = JSON.parse(await readFile(reportPath, "utf8"));
    const stats = report?.stats;
    if (!stats || typeof stats !== "object") return false;
    if ((stats.expected ?? 0) + (stats.unexpected ?? 0) + (stats.flaky ?? 0) === 0) return false;
    const results = [];
    const walk = (suite) => {
      for (const spec of suite?.specs ?? []) {
        for (const testCase of spec?.tests ?? []) {
          for (const result of testCase?.results ?? []) results.push(result);
        }
      }
      for (const nested of suite?.suites ?? []) walk(nested);
    };
    for (const suite of report?.suites ?? []) walk(suite);
    return results.length > 0 && results.some(resultReachedTheBrowser);
  } catch {
    return false;
  }
}

export function runCommand(command, args, cwd, env) {
  const result = spawnSync(command, args, { cwd, env, stdio: "inherit" });
  if (result.error || result.status !== 0) {
    throw new Error(`${command} ${args[0] ?? ""} failed (${result.status ?? result.error?.code ?? "signal"})`);
  }
}

export async function runDeploymentSmoke({
  target, env, cwd, transport, fetchImpl = fetch, run = runCommand,
}) {
  const child = smokeEnvironment(target, env);
  const alias = target.target === "public-alias";
  const output = path.join(cwd, "output", "deploy-smoke");
  await mkdir(output, { recursive: true });
  const directory = await mkdtemp(path.join(output, "run-"));
  const httpPath = path.join(directory, "deployed-documents.json");
  const receiptPath = path.join(directory, "deployment-smoke.json");
  const receipt = {
    target, transport, workflowRunId: child.GITHUB_RUN_ID,
    access: child.VERCEL_AUTOMATION_BYPASS_SECRET ? "protected-preview-bypass" : "anonymous",
    eventDispatchEquivalence: "unverified",
    browserRun: false,
    outcome: "failed",
  };
  const aliasAssignment = () => readAliasAssignment(
    target.immutable_origin, env.VERCEL_DEPLOYMENT_READ_TOKEN, fetchImpl,
  );

  try {
    if (alias) receipt.aliasBefore = await aliasAssignment();
    try {
      await run(process.execPath, ["scripts/check-subresource-integrity.mjs"], cwd, child);
      await run(process.execPath, ["scripts/check-deployed-documents.mjs"], cwd, { ...child, DEPLOYMENT_RECEIPT: httpPath });
      const documentsBytes = await readFile(httpPath);
      receipt.documentsSha256 = createHash("sha256").update(documentsBytes).digest("hex");
      const { styleMode } = JSON.parse(documentsBytes);
      if (styleMode !== "strict" && styleMode !== "legacy") {
        throw new Error("Document receipt did not establish the package stylesheet policy");
      }
      receipt.styleMode = styleMode;
      const reportPath = path.join(directory, "playwright-report.json");
      try {
        await run(process.execPath, [
          "node_modules/@playwright/test/cli.js", "test", "tests/e2e/public-site.spec.ts",
          "--grep", "loads without runtime", "--reporter=json",
        ], cwd, { ...child, PLAYWRIGHT_JSON_OUTPUT_NAME: reportPath });
        // A run where every test was skipped must not claim a browser run,
        // and must not pass either.
        receipt.browserRun = await browserRan(reportPath);
        if (!receipt.browserRun) {
          throw new Error("Playwright reported no executed browser test");
        }
      } catch (error) {
        // A failed assertion means the browser ran; a spawn or launch failure
        // does not. The report is the only evidence that separates them.
        receipt.browserRun = await browserRan(reportPath);
        throw error;
      }
      if (styleMode === "strict") {
        const styleReport = path.join(directory, "style-policy-report.json");
        await run(process.execPath, [
          "node_modules/@playwright/test/cli.js", "test", "tests/e2e/style-enforcement.spec.ts",
          "--reporter=json",
        ], cwd, { ...child, DEPLOYMENT_STYLE_POLICY: styleMode, PLAYWRIGHT_JSON_OUTPUT_NAME: styleReport });
        const { stats } = JSON.parse(await readFile(styleReport, "utf8"));
        if (stats?.expected !== 6 ||
            stats.skipped !== 0 || stats.unexpected !== 0 || stats.flaky !== 0 ||
            !await browserRan(styleReport)) {
          throw new Error("Playwright did not execute and pass all strict stylesheet cases");
        }
        receipt.styleBrowserCases = stats.expected;
      }
    } finally {
      if (alias) {
        receipt.aliasAfter = await aliasAssignment();
        requireSameAssignment(receipt.aliasBefore, receipt.aliasAfter);
      }
    }
    receipt.outcome = "passed";
  } catch (error) {
    receipt.code = outcomeCode(error, "smoke-check-failed");
    receipt.failure = error instanceof Error ? error.message : "Deployment checks failed";
    if (error && typeof error === "object") error.receiptWritten = true;
    throw error;
  } finally {
    await writeFile(receiptPath, JSON.stringify(receipt, null, 2) + "\n");
    if (process.env.GITHUB_STEP_SUMMARY) {
      const line = `deployment smoke runtime: ${receipt.outcome}` +
        (receipt.code ? ` (${receipt.code})` : "") +
        ` browserRun=${receipt.browserRun}\n`;
      await appendFile(process.env.GITHUB_STEP_SUMMARY, line).catch(() => {});
    }
    console.log(`Deployment smoke receipt: ${receiptPath}`);
  }
  return receipt;
}
