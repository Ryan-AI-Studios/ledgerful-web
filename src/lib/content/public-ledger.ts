import { readFileSync } from "node:fs";
import path from "node:path";
import { newestLedgerEntries } from "../../../scripts/lib/ledger-entry-pages.mjs";
import ledgerEntryPages from "./ledger-entry-pages.json";

/**
 * Build-time content module for the public ledger pages.
 *
 * These functions read the generated bundle at build time (server component,
 * Node.js fs) and return plain data. No runtime fetch, no secrets, no
 * "use client".
 */

export type PublicLedgerEntry = {
  tx_id: string;
  category: string | null;
  summary: string | null;
  reason: string | null;
  committed_at: string | null;
  author_pseudonym: string | null;
  verification_result: string | null;
  verification_duration_ms: number | null;
  risk_level: string | null;
  signature: string | null;
  public_key: string | null;
  entry_hash: string | null;
  prev_hash: string | null;
  /**
   * Signature codec version from engine export allowlist v2+.
   * `1` / missing = version 1, five-field offline check;
   * `>=2` = version 2, cannot be fully checked from the public copy because
   * some signed fields are removed.
   */
  sig_version?: number;
};

/** Thin chain head shape (`export head` / manifest.chainHead / chain_head.json). */
export type PublicLedgerChainHead = {
  latest_entry_hash: string;
  genesis: string;
  length: number;
  head_signature?: string;
  head_public_key?: string;
  updated_at?: string;
};

export type PublicLedgerManifest = {
  publisher: string;
  entryCount: number;
  timeRange: {
    first: string | null;
    last: string | null;
  };
  generatedAt: string;
  allowlist: readonly string[];
  sigAlg: string;
  bundleType: string;
  chainHeadPresent: boolean;
  /** Structural head when present (length / hash / genesis + optional sig fields). */
  chainHead: PublicLedgerChainHead | null;
  files: readonly {
    name: string;
    sha256: string;
    size: number;
  }[];
  /** Present when exported by engine `ledger export-public --sign`. */
  honestCeiling?: string;
  publicKeyFingerprint?: string;
};

/** Raw engine export-public manifest (field names differ from the sample). */
type EngineExportManifest = {
  publisher?: string;
  entryCount?: number;
  generatedAt?: string;
  timeRange?: {
    first?: string | null;
    last?: string | null;
    earliest?: string | null;
    latest?: string | null;
  };
  signatureAlgorithm?: string;
  sigAlg?: string;
  allowlist?: readonly string[];
  allowlistVersion?: number;
  chainHead?: PublicLedgerChainHead | null;
  chainHeadPresent?: boolean;
  files?: PublicLedgerManifest["files"];
  bundleType?: string;
  honestCeiling?: string;
  publicKeyFingerprint?: string;
  entriesSha256?: string;
};

export const publicLedgerAllowlist = [
  "tx_id",
  "category",
  "summary",
  "reason",
  "committed_at",
  "author_pseudonym",
  "verification_result",
  "verification_duration_ms",
  "risk_level",
  "signature",
  "public_key",
  "entry_hash",
  "prev_hash",
  "sig_version",
] as const;

function bundlePath(relative: string): string {
  return path.join(process.cwd(), "public", "ledger", relative);
}

export function getPublicLedgerEntries(): PublicLedgerEntry[] {
  const ndjson = readFileSync(bundlePath("entries.ndjson"), "utf8");
  return ndjson
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parsed = JSON.parse(line) as PublicLedgerEntry;
      return parsed;
    });
}

/**
 * Normalize either the legacy sample manifest or a live
 * `ledger export-public` manifest into the shape the pages render.
 */
export function getPublicLedgerManifest(): PublicLedgerManifest {
  const raw = readFileSync(bundlePath("manifest.json"), "utf8");
  const parsed = JSON.parse(raw) as EngineExportManifest;

  const first =
    parsed.timeRange?.first ?? parsed.timeRange?.earliest ?? null;
  const last = parsed.timeRange?.last ?? parsed.timeRange?.latest ?? null;

  const files =
    parsed.files ??
    (parsed.entriesSha256
      ? [
          {
            name: "entries.ndjson",
            sha256: parsed.entriesSha256,
            size: 0,
          },
        ]
      : []);

  const chainHead =
    parsed.chainHead &&
    typeof parsed.chainHead === "object" &&
    typeof parsed.chainHead.length === "number" &&
    typeof parsed.chainHead.latest_entry_hash === "string" &&
    typeof parsed.chainHead.genesis === "string"
      ? parsed.chainHead
      : null;

  return {
    publisher: parsed.publisher ?? "ledgerful-ledger-bot",
    entryCount: parsed.entryCount ?? 0,
    timeRange: { first, last },
    generatedAt: parsed.generatedAt ?? "",
    allowlist: parsed.allowlist ?? publicLedgerAllowlist,
    sigAlg: parsed.sigAlg ?? parsed.signatureAlgorithm ?? "Ed25519",
    bundleType: parsed.bundleType ?? "public-ledger",
    chainHeadPresent:
      typeof parsed.chainHeadPresent === "boolean"
        ? parsed.chainHeadPresent
        : Boolean(chainHead),
    chainHead,
    files,
    honestCeiling: parsed.honestCeiling,
    publicKeyFingerprint: parsed.publicKeyFingerprint,
  };
}

/**
 * Thin public head at `/ledger/chain_head.json` (export-head shape).
 * Falls back to manifest.chainHead when the standalone file is absent.
 */
export function getPublicLedgerChainHead(): PublicLedgerChainHead | null {
  try {
    const raw = readFileSync(bundlePath("chain_head.json"), "utf8");
    const parsed = JSON.parse(raw) as PublicLedgerChainHead;
    if (
      typeof parsed.length === "number" &&
      typeof parsed.latest_entry_hash === "string" &&
      typeof parsed.genesis === "string"
    ) {
      return parsed;
    }
  } catch {
    // Fall through to manifest.
  }
  return getPublicLedgerManifest().chainHead;
}

export function getPublicLedgerEntryByTxId(txId: string): PublicLedgerEntry | undefined {
  return getPublicLedgerEntries().find((entry) => entry.tx_id === txId);
}

/** The entries that `/ledger` lists, newest first. */
export function getNewestPublicLedgerEntries(): PublicLedgerEntry[] {
  return newestLedgerEntries(getPublicLedgerEntries());
}

/** The entries with a page of their own; all others are in the download only. */
export function getPublicLedgerEntryPageIds(): string[] {
  return ledgerEntryPages;
}

/** Signature version used by the browser verifier (missing means version 1). */
export function publicLedgerEntryVersion(entry: PublicLedgerEntry): number {
  if (entry.sig_version == null) return 1;
  const version = Number(entry.sig_version);
  return Number.isFinite(version) ? version : 1;
}

/** Counts computed from the published entries at build time. */
export function getPublicLedgerVersionCounts(
  entries: PublicLedgerEntry[] = getPublicLedgerEntries(),
): { total: number; version1: number; version2: number } {
  let version1 = 0;
  let version2 = 0;
  for (const entry of entries) {
    if (publicLedgerEntryVersion(entry) >= 2) version2 += 1;
    else version1 += 1;
  }
  return { total: entries.length, version1, version2 };
}
