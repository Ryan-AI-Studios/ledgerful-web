const browserHeaders = {
  Accept: "*/*",
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36",
};

export function anonymousDeploymentUrl(value, env = process.env) {
  const previewBypass =
    env.DEPLOYMENT_ENVIRONMENT === "Preview" && Boolean(env.VERCEL_AUTOMATION_BYPASS_SECRET);
  if (env.VERCEL_AUTOMATION_BYPASS_SECRET && !previewBypass) {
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
  const headers = env.DEPLOYMENT_ENVIRONMENT === "Preview" && env.VERCEL_AUTOMATION_BYPASS_SECRET
    ? { ...browserHeaders, "x-vercel-protection-bypass": env.VERCEL_AUTOMATION_BYPASS_SECRET }
    : { ...browserHeaders };
  return (value) => fetchImpl(anonymousDeploymentUrl(value, env), {
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(20_000),
  });
}
