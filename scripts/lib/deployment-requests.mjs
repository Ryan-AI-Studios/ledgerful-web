const browserHeaders = {
  Accept: "*/*",
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36",
};

// The automation bypass is a credential. It may be attached only to a request
// for the provider-verified immutable origin, and only when this run is allowed
// to use it:
//   - Preview: any immutable probe (the protected-Preview path), and
//   - Production: a manual smoke dispatched from trusted main, immutable only.
// A public-alias probe is always anonymous, so a production protection
// misconfiguration cannot be masked by the secret.
export function bypassPermitted(env = process.env) {
  if (!env.VERCEL_AUTOMATION_BYPASS_SECRET) return false;
  if (env.DEPLOYMENT_TARGET !== "immutable") return false;
  if (env.DEPLOYMENT_ENVIRONMENT === "Preview") return true;
  return env.DEPLOYMENT_ENVIRONMENT === "Production" && env.DEPLOYMENT_TRUSTED_MAIN === "true";
}

function immutableOriginOf(env) {
  try {
    return env.DEPLOYMENT_IMMUTABLE_ORIGIN
      ? new URL(env.DEPLOYMENT_IMMUTABLE_ORIGIN).origin
      : undefined;
  } catch {
    return undefined;
  }
}

export function anonymousDeploymentUrl(value, env = process.env) {
  if (env.VERCEL_AUTOMATION_BYPASS_SECRET && !bypassPermitted(env)) {
    throw new Error("Protected deployment access requires an independent verifier of the exact provider deployment");
  }

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Invalid deployment probe URL");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      [...url.searchParams.keys()].some((key) => key.toLowerCase() === "x-vercel-protection-bypass")) {
    throw new Error("Deployment probes require an anonymous HTTP(S) URL");
  }
  return url;
}

export function deploymentFetch({ env = process.env, fetchImpl = fetch } = {}) {
  const immutable = immutableOriginOf(env);
  return (value) => {
    const url = anonymousDeploymentUrl(value, env);
    const useBypass = bypassPermitted(env) && immutable !== undefined && url.origin === immutable;
    const headers = useBypass
      ? { ...browserHeaders, "x-vercel-protection-bypass": env.VERCEL_AUTOMATION_BYPASS_SECRET }
      : { ...browserHeaders };
    return fetchImpl(url, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
    });
  };
}
