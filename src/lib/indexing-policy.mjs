/**
 * Search indexing is fail-safe. Crawling requires both the exact opt-in value
 * and Vercel's production deployment context. Preview and development
 * deployments remain hidden even if the opt-in is accidentally scoped to them.
 */
export function isIndexingAllowed(value, deploymentEnvironment) {
  return value === "true" && deploymentEnvironment === "production";
}

/**
 * The indexing policy a deployment target is *supposed* to ship, independent of
 * whatever the build environment happened to contain.
 *
 * Why this is separate from `isIndexingAllowed`: the 2026-12-10 Production
 * attempt baked `Disallow: /` and `noindex, nofollow, nocache` into a
 * `target=production` artifact because the prebuilt CI build never set
 * `VERCEL_ENV`, so `isIndexingAllowed` returned false and the self-referential
 * check asserted the wrong output and passed. Intent has to come from the
 * trusted dispatch target; the build environment is then *verified against*
 * it, never used to define it.
 *
 * Source of the intent: `conductor/0027-WebLaunchGate/spec.md` (public canonical
 * Production pages indexable; Preview/development and deliberate route-level
 * exclusions stay noindex).
 */
const TARGET_POLICIES = {
  production: {
    allowed: true,
    reason:
      "public canonical Production pages must be indexable (0027-WebLaunchGate, flipped 2026-07-13)",
  },
  preview: {
    allowed: false,
    reason:
      "Preview and non-Production deployments must stay noindex (0027-WebLaunchGate fail-safe default)",
  },
};

export function expectedIndexingPolicy(target) {
  const policy = Object.prototype.hasOwnProperty.call(TARGET_POLICIES, target)
    ? TARGET_POLICIES[target]
    : undefined;
  if (!policy) {
    throw new Error(
      `unknown deployment target ${JSON.stringify(target)}; expected one of ${Object.keys(TARGET_POLICIES).join(", ")}`,
    );
  }
  return { target, allowed: policy.allowed, reason: policy.reason };
}

/**
 * Compare the environment a build actually ran with against the target's
 * intent. This is the guard that would have refused the 2026-12-10 artifact:
 * with `VERCEL_ENV` unset it reports a failure instead of accepting the
 * fail-safe noindex that the build produced.
 *
 * Returns failures rather than throwing so the caller can print every reason
 * at once; `ok` is the gate.
 */
export function buildContextVerdict({ target, vercelEnv, allowIndexing }) {
  const expected = expectedIndexingPolicy(target);
  const observed = {
    vercelEnv: vercelEnv ?? null,
    allowIndexing: allowIndexing ?? null,
    indexingAllowed: isIndexingAllowed(allowIndexing, vercelEnv),
  };
  const failures = [];
  if (observed.vercelEnv !== target) {
    failures.push(
      `VERCEL_ENV=${JSON.stringify(observed.vercelEnv)} but the artifact target is ${target}; an unset or mismatched value bakes the fail-safe noindex policy into the artifact`,
    );
  }
  if (observed.indexingAllowed !== expected.allowed) {
    failures.push(
      `indexing resolves to ${observed.indexingAllowed} with NEXT_PUBLIC_ALLOW_INDEXING=${JSON.stringify(observed.allowIndexing)} but ${target} requires ${expected.allowed}`,
    );
  }
  return { ok: failures.length === 0, expected, observed, failures };
}

export const indexingAllowed = isIndexingAllowed(
  process.env.NEXT_PUBLIC_ALLOW_INDEXING,
  process.env.VERCEL_ENV,
);
