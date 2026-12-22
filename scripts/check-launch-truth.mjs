/**
 * Launch-truth baseline and optional live publication drift check.
 *
 * Exit taxonomy (fixed; used by CI launch-truth-drift):
 *   0 — pass (internal baseline OK; when live, published state matches register)
 *   1 — drift / assert fail (claims wrong, required asset missing, …)
 *   2 — UNVERIFIED (transport: timeout, DNS/network error, HTTP 429, HTTP 5xx)
 *   3 — STALE (invalid, future, or older than 30 UTC days)
 *
 * Live network is OFF by default so PR `check:truth` stays offline.
 * Enable live:  LAUNCH_TRUTH_LIVE=1  (or `npm run check:launch-truth:live`)
 * Offline escape when something else set LIVE: LAUNCH_TRUTH_LIVE=0
 *
 * Test hook (DoD-2 transport proof): LAUNCH_TRUTH_API_BASE
 *   When set, rewrites https://api.github.com → this base for GitHub API URLs only.
 *   Example (force UNVERIFIED): LAUNCH_TRUTH_API_BASE=https://198.51.100.1
 *   npm registry URLs are never rewritten by this override.
 */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import ts from "typescript";

async function loadLaunchFacts() {
  const sourceUrl = new URL("../src/lib/content/launch-facts.ts", import.meta.url);
  const source = await readFile(sourceUrl, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const contentModule = await import(
    `data:text/javascript;base64,${Buffer.from(compiled.outputText).toString("base64")}`
  );
  return contentModule;
}

const USER_AGENT = "ledgerful-web-launch-truth-check/1.0";
const GH_API_ORIGIN = "https://api.github.com";

/** Transport / environment failure — must exit 2, never silent 0. */
class UnverifiedError extends Error {
  constructor(reason) {
    super(reason);
    this.name = "UnverifiedError";
  }
}

function isTransportHttpStatus(status, headers) {
  if (status === 429 || status >= 500) return true;
  // GitHub answers an exhausted *anonymous* rate limit with 403 and
  // x-ratelimit-remaining: 0. That means "we could not see the state", not
  // "the claim is false" — treating it as drift reds main for an hour at a
  // time. A 403 WITHOUT an exhausted budget still means the repository stopped
  // being publicly readable, which is a real truth-gate failure.
  if (status === 403) {
    try {
      return headers?.get?.("x-ratelimit-remaining") === "0";
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Optional override for GitHub API base (DoD-2 / local transport tests).
 * Only rewrites urls that start with https://api.github.com.
 */
function resolveRequestUrl(url) {
  const override = process.env.LAUNCH_TRUTH_API_BASE?.trim();
  if (!override) return url;
  if (!url.startsWith(GH_API_ORIGIN)) return url;
  const base = override.replace(/\/$/, "");
  return `${base}${url.slice(GH_API_ORIGIN.length)}`;
}

async function request(url, fetchResponse) {
  try {
    return await fetchResponse(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(15_000),
      headers: {
        Accept: "application/vnd.github+json, application/json;q=0.9, */*;q=0.8",
        "User-Agent": USER_AGENT,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new UnverifiedError(`request failed for ${url}: ${message}`);
  }
}

/**
 * Publication-state assertion.
 * - Transport (429/5xx, 403 with an exhausted anonymous rate limit) → UnverifiedError (exit 2)
 * - expectedPublished true + non-ok (incl. 404) → assert fail (exit 1 / drift)
 * - expectedPublished false → only 404 is OK; other non-transport statuses fail assert
 */
function assertPublishedState(response, expectedPublished, label) {
  if (isTransportHttpStatus(response.status, response.headers)) {
    throw new UnverifiedError(
      `${label}: transport HTTP ${response.status}`,
    );
  }
  if (expectedPublished) {
    assert.ok(
      response.ok,
      `${label} became unavailable (HTTP ${response.status})`,
    );
    return;
  }
  assert.equal(
    response.status,
    404,
    `${label} could not be verified as unpublished/private (expected HTTP 404, received ${response.status})`,
  );
}

export function evaluateStaleness(verifiedAt, now) {
  if (typeof verifiedAt !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(verifiedAt)) {
    return { staleReason: "Verification date must be YYYY-MM-DD." };
  }
  const verifiedDate = new Date(`${verifiedAt}T00:00:00Z`);
  if (!Number.isFinite(verifiedDate.getTime()) ||
      verifiedDate.toISOString().slice(0, 10) !== verifiedAt) {
    return { staleReason: `Verification date ${verifiedAt} is not a valid UTC calendar date.` };
  }
  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);
  const ageDays = (today.getTime() - verifiedDate.getTime()) / 86_400_000;
  if (ageDays < 0) {
    return { ageDays, staleReason: `Verification date ${verifiedAt} is in the future.` };
  }
  if (ageDays > 30) {
    return { ageDays, staleReason: `Verification date ${verifiedAt} is older than 30 days.` };
  }
  return { ageDays };
}

function assertInternalBaseline(launchTruth, launchFacts) {
  assert.equal(
    launchTruth.schemaVersion,
    1,
    "Update the drift checker when the launch-truth schema changes",
  );
  assert.equal(
    launchFacts.length,
    Object.keys(launchTruth.facts).length,
    "Every launch-truth fact must render through launchFacts",
  );
  assert.equal(
    launchTruth.facts.telemetry.enabledByDefault,
    false,
    "Telemetry must remain disabled by default",
  );
  assert.equal(
    launchTruth.facts.telemetry.inDefaultBuild,
    false,
    "usage-metrics must stay out of Cargo's default feature set (telemetry.inDefaultBuild=false); whether a prebuilt release includes the feature is a separate, separately verified public claim",
  );
  assert.equal(
    launchTruth.facts.license.status,
    "resolved",
    "The public license state must be resolved (license is in force)",
  );
  assert.equal(
    launchTruth.facts.license.legalLaunchReviewComplete,
    true,
    "Legal launch review must be complete (LLC formed, IP assigned, counsel-reviewed)",
  );
  assert.deepEqual(
    launchTruth.facts.telemetry.payloadFields,
    [
      "schema_version",
      "anonymous_id",
      "client_version",
      "platform",
      "sent_at",
      "window_start",
      "window_end",
      "command_counts",
      "features_enabled",
      "active_days_in_window",
    ],
    "Telemetry launch truth must match the engine UsagePayload",
  );
  assert.equal(
    typeof launchTruth.facts.repository.anonymousAccess,
    "boolean",
    "Repository publication state must be explicit",
  );
  assert.equal(
    typeof launchTruth.facts.release.publiclyAvailable,
    "boolean",
    "Release publication state must be explicit",
  );
  assert.equal(
    typeof launchTruth.facts.mcpPackage.publiclyAvailable,
    "boolean",
    "MCP package publication state must be explicit",
  );
  assert.deepEqual(
    launchTruth.facts.release.requiredAssets.filter((asset) =>
      asset.includes("windows-msvc"),
    ),
    [
      "ledgerful-x86_64-pc-windows-msvc.zip",
      "ledgerful-x86_64-pc-windows-msvc.zip.sha256",
    ],
    "Windows release truth must match the ZIP artifacts emitted by release.yml",
  );
}

/** Checks every source, so one that does not answer cannot hide drift at another. */
async function checkPublishedState(launchTruth, fetchResponse) {
  const errors = [];
  for (const check of [checkRepository, checkRelease, checkMcpPackage]) {
    try {
      await check(launchTruth, fetchResponse);
    } catch (err) {
      errors.push(err);
    }
  }
  const drift = errors.find((err) => !(err instanceof UnverifiedError));
  if (errors.length > 0) throw drift ?? errors[0];
}

async function checkRepository(launchTruth, fetchResponse) {
  const repository = await request(launchTruth.facts.repository.apiUrl, fetchResponse);
  assertPublishedState(
    repository,
    launchTruth.facts.repository.anonymousAccess,
    "Anonymous repository state",
  );
}

async function checkRelease(launchTruth, fetchResponse) {
  const release = await request(launchTruth.facts.release.apiUrl, fetchResponse);
  assertPublishedState(
    release,
    launchTruth.facts.release.publiclyAvailable,
    "Published release state",
  );
  if (release.ok) {
    let data;
    try {
      data = await release.json();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new UnverifiedError(
        `Published release state: response body not JSON (${message})`,
      );
    }
    assert.equal(
      data.tag_name,
      launchTruth.facts.release.tag,
      `Published release tag drifted from ${launchTruth.facts.release.tag} to ${data.tag_name}`,
    );
    const assetNames = new Set(
      (data.assets ?? []).map((asset) => asset.name),
    );
    for (const requiredAsset of launchTruth.facts.release.requiredAssets) {
      assert.ok(
        assetNames.has(requiredAsset),
        `Published release is missing required asset ${requiredAsset}`,
      );
    }
  }
}

async function checkMcpPackage(launchTruth, fetchResponse) {
  const npmPackage = await request(launchTruth.facts.mcpPackage.registryUrl, fetchResponse);
  assertPublishedState(
    npmPackage,
    launchTruth.facts.mcpPackage.publiclyAvailable,
    "Published MCP package state",
  );
  if (npmPackage.ok) {
    let data;
    try {
      data = await npmPackage.json();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new UnverifiedError(
        `Published MCP package state: response body not JSON (${message})`,
      );
    }
    assert.equal(
      data.version,
      launchTruth.facts.mcpPackage.version,
      `Published MCP package version drifted from ${launchTruth.facts.mcpPackage.version} to ${data.version}`,
    );
    // ledgerfulEngineTag is a top-level field on the registry document (0101).
    assert.equal(
      data.ledgerfulEngineTag,
      launchTruth.facts.mcpPackage.engineTag,
      `Published MCP ledgerfulEngineTag drifted from ${launchTruth.facts.mcpPackage.engineTag} to ${data.ledgerfulEngineTag}`,
    );
  }
}

function structuralHeadFields(source, label) {
  assert.ok(source && typeof source === "object", `${label} must be an object`);
  assert.equal(
    typeof source.latest_entry_hash,
    "string",
    `${label}.latest_entry_hash must be a string`,
  );
  assert.ok(
    source.latest_entry_hash.length > 0,
    `${label}.latest_entry_hash must be non-empty`,
  );
  assert.equal(
    typeof source.genesis,
    "string",
    `${label}.genesis must be a string`,
  );
  assert.ok(source.genesis.length > 0, `${label}.genesis must be non-empty`);
  assert.equal(
    typeof source.length,
    "number",
    `${label}.length must be a number`,
  );
  assert.ok(
    Number.isFinite(source.length) && source.length > 0,
    `${label}.length must be a positive finite number`,
  );
  return {
    latest_entry_hash: source.latest_entry_hash,
    genesis: source.genesis,
    length: source.length,
  };
}

function assertPublicLedgerBundle(output) {
  const bundleDir = new URL("../public/ledger/", import.meta.url);
  const ndjsonPath = new URL("entries.ndjson", bundleDir);
  const manifestPath = new URL("manifest.json", bundleDir);
  const chainHeadPath = new URL("chain_head.json", bundleDir);
  assert.ok(
    existsSync(ndjsonPath),
    "Public ledger bundle missing: public/ledger/entries.ndjson — run npm run generate:ledger",
  );
  const ndjson = readFileSync(ndjsonPath, "utf8");
  const lines = ndjson.split("\n").filter(Boolean);
  assert.ok(
    lines.length > 0,
    "Public ledger bundle is empty: public/ledger/entries.ndjson has no entries",
  );
  assert.ok(
    existsSync(manifestPath),
    "Public ledger manifest missing: public/ledger/manifest.json",
  );
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  assert.equal(
    manifest.entryCount,
    lines.length,
    `Public ledger manifest entryCount (${manifest.entryCount}) does not match entries.ndjson line count (${lines.length})`,
  );

  // Thin signed chain head (track 0120) — required public artifact.
  assert.ok(
    existsSync(chainHeadPath),
    "Public ledger thin head missing: public/ledger/chain_head.json",
  );
  const chainHead = JSON.parse(readFileSync(chainHeadPath, "utf8"));
  const headStruct = structuralHeadFields(chainHead, "chain_head.json");
  // Prefer signed heads when the publish path claims signatures.
  if (chainHead.head_signature != null) {
    assert.equal(
      typeof chainHead.head_signature,
      "string",
      "chain_head.json.head_signature must be a string when present",
    );
    assert.ok(
      chainHead.head_signature.length > 0,
      "chain_head.json.head_signature must be non-empty when present",
    );
  }
  if (chainHead.head_public_key != null) {
    assert.equal(
      typeof chainHead.head_public_key,
      "string",
      "chain_head.json.head_public_key must be a string when present",
    );
    assert.ok(
      chainHead.head_public_key.length > 0,
      "chain_head.json.head_public_key must be non-empty when present",
    );
  }

  // DoD-2/DoD-5: thin head and manifest.chainHead must both exist and match.
  assert.ok(
    manifest.chainHead,
    "Public ledger manifest missing chainHead — must match chain_head.json",
  );
  const manifestHead = structuralHeadFields(
    manifest.chainHead,
    "manifest.chainHead",
  );
  assert.equal(
    manifestHead.length,
    headStruct.length,
    `manifest.chainHead.length (${manifestHead.length}) does not match chain_head.json.length (${headStruct.length})`,
  );
  assert.equal(
    manifestHead.latest_entry_hash,
    headStruct.latest_entry_hash,
    "manifest.chainHead.latest_entry_hash does not match chain_head.json",
  );
  assert.equal(
    manifestHead.genesis,
    headStruct.genesis,
    "manifest.chainHead.genesis does not match chain_head.json",
  );

  // Signed publish path: dual-file bot signature must accompany the manifest
  // when the manifest embeds signature material (export-public --sign).
  const claimsSigned =
    Boolean(manifest.signature) ||
    Boolean(manifest.publicKey) ||
    Boolean(manifest.publicKeyFingerprint);
  if (claimsSigned) {
    const sigPath = new URL("manifest.sig", bundleDir);
    const pubPath = new URL("manifest.pub", bundleDir);
    assert.ok(
      existsSync(sigPath),
      "Public ledger claims signed but missing public/ledger/manifest.sig",
    );
    assert.ok(
      existsSync(pubPath),
      "Public ledger claims signed but missing public/ledger/manifest.pub",
    );
    assert.ok(
      readFileSync(sigPath).length > 0,
      "public/ledger/manifest.sig must be non-empty",
    );
    assert.ok(
      readFileSync(pubPath).length > 0,
      "public/ledger/manifest.pub must be non-empty",
    );
  }

  output.log(
    `Public ledger bundle: ${lines.length} entries, chain_head.length=${headStruct.length}, manifest verified.`,
  );
}

// GitHub Actions renders `::warning::` / `::error::` workflow commands as
// annotations. Percent, CR and LF must be escaped inside the message.
function escapeAnnotation(message) {
  return String(message).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

export function actionsOutput(base = console, annotate = (line) => console.log(line)) {
  return {
    log: (message) => base.log(message),
    warn: (message) => {
      base.warn(message);
      annotate(`::warning::${escapeAnnotation(message)}`);
    },
    error: (message) => {
      base.error(message);
      annotate(`::error::${escapeAnnotation(message)}`);
    },
  };
}

export async function checkLaunchTruth({ launchTruth, launchFacts, now, live, fetchResponse, output = console }) {
  const { ageDays, staleReason } = evaluateStaleness(launchTruth.verifiedAt, now);
  if (ageDays > 14) {
    output.warn(
      `Launch truth baseline is older than 14 days (verified ${launchTruth.verifiedAt}). Consider refreshing with current verified evidence.`,
    );
  }
  if (staleReason) {
    output.error(`Launch truth: STALE — ${staleReason} Update launch-facts.ts with current verified evidence.`);
    return 3;
  }

  try {
    assertInternalBaseline(launchTruth, launchFacts);
    assertPublicLedgerBundle(output);

    if (live) {
      await checkPublishedState(launchTruth, fetchResponse);
      output.log(
        `Launch truth baseline matches anonymous published state (verified ${launchTruth.verifiedAt}).`,
      );
    } else {
      output.log(
        "Launch truth: live network drift-check skipped (set LAUNCH_TRUTH_LIVE=1 to enable; LAUNCH_TRUTH_LIVE=0 forces offline).",
      );
    }
    return 0;
  } catch (err) {
    if (err instanceof UnverifiedError) {
      // No answer is not a mismatch. The workflow reporter decides whether it fails the run.
      output.warn(`Launch truth: UNVERIFIED — ${err.message}`);
      return 2;
    }
    output.error(err instanceof Error ? err.message : err);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const facts = await loadLaunchFacts();
  process.exitCode = await checkLaunchTruth({
    ...facts,
    now: new Date(),
    live: process.env.LAUNCH_TRUTH_LIVE === "1",
    fetchResponse: (url, options) => fetch(resolveRequestUrl(url), options),
    // Offline truth used to print a plain stale message while the live workflow
    // also produced an Actions annotation. Emit the annotation from the CLI too,
    // so a required offline run is as visible as the live one.
    output: process.env.GITHUB_ACTIONS === "true" ? actionsOutput() : console,
  });
}
