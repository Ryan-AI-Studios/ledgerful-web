import { immutableOrigin, publicOrigin } from "./deployment-target.mjs";

const browserHeaders = {
  Accept: "*/*",
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36",
};

export function deploymentAccess(baseUrl, env = process.env) {
  const origin = new URL(baseUrl).origin;
  if (origin === publicOrigin) return {};

  const secret = env.VERCEL_AUTOMATION_BYPASS_SECRET;
  if (!secret) return {};
  if (env.DEPLOYMENT_ENVIRONMENT !== "Production") {
    throw new Error("Preview bypass requires an independent, isolated verifier");
  }
  const approvedOrigin = immutableOrigin(env.DEPLOYMENT_IMMUTABLE_ORIGIN);
  if (origin !== approvedOrigin || immutableOrigin(baseUrl) !== approvedOrigin) {
    throw new Error("The bypass credential requires the resolved immutable deployment origin");
  }
  return { approvedOrigin, secret };
}

export function deploymentFetch(access, fetchImpl = fetch) {
  return (value, { setBrowserCookie = false } = {}) => {
    const url = new URL(value);
    if (
      url.username || url.password ||
      (access.secret && url.origin !== access.approvedOrigin) ||
      (setBrowserCookie && !access.secret)
    ) {
      throw new Error("Deployment request would use an unapproved credential destination");
    }

    const headers = { ...browserHeaders };
    if (access.secret) {
      headers["x-vercel-protection-bypass"] = access.secret;
      headers["x-vercel-skip-toolbar"] = "1";
    }
    if (setBrowserCookie) headers["x-vercel-set-bypass-cookie"] = "true";
    return fetchImpl(url, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
    });
  };
}

export async function protectedBrowserCookie(access, fetchImpl = fetch) {
  const origin = immutableOrigin(access.approvedOrigin);
  const response = await deploymentFetch(access, fetchImpl)(origin, { setBrowserCookie: true });
  const location = response.headers.get("location");
  await response.body?.cancel();
  if (![301, 302, 303, 307, 308].includes(response.status) || !location) {
    throw new Error("Vercel bypass did not return its cookie redirect");
  }

  const destination = new URL(location, origin);
  if (
    destination.origin !== origin ||
    destination.username || destination.password ||
    destination.searchParams.has("x-vercel-protection-bypass")
  ) {
    throw new Error("Vercel bypass returned a disallowed redirect location");
  }

  const cookies = response.headers.getSetCookie().filter((header) => header.startsWith("_vercel_jwt="));
  if (cookies.length !== 1) throw new Error("Vercel bypass must return a single protection cookie");
  const [pair, ...attributeFields] = cookies[0].split(";");
  const value = pair.slice("_vercel_jwt=".length);
  const attributes = new Map();
  for (const field of attributeFields) {
    const [key, ...parts] = field.trim().split("=");
    const name = key.toLowerCase();
    if (attributes.has(name)) throw new Error("Vercel bypass cookie repeats an attribute");
    attributes.set(name, parts.join("="));
  }
  if (
    !/^[A-Za-z0-9._~-]+$/.test(value) ||
    !attributes.has("secure") ||
    !attributes.has("httponly") ||
    attributes.get("path") !== "/" ||
    (attributes.has("domain") &&
      attributes.get("domain").toLowerCase() !== new URL(origin).hostname)
  ) {
    throw new Error("Vercel bypass returned a cookie with an unapproved scope");
  }

  return { name: "_vercel_jwt", value, url: origin, secure: true, httpOnly: true, sameSite: "Lax" };
}
