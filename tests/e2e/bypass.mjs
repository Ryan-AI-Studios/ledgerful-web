// Preview-access headers, scoped to the deployment origin.
//
// A protected Vercel Preview is reached with the project's automation bypass.
// The header is a credential: it must only be attached to requests whose origin
// is the deployment under test, never to redirects or third-party requests that
// candidate code or the page can trigger.

export function bypassHeaderFor(requestUrl, origin, secret) {
  if (typeof secret !== "string" || secret.length === 0) return undefined;
  if (typeof origin !== "string" || origin.length === 0) return undefined;
  let url;
  try {
    url = new URL(requestUrl);
  } catch {
    return undefined;
  }
  if (url.origin !== origin) return undefined;
  return {
    "x-vercel-protection-bypass": secret,
    "x-vercel-set-bypass-cookie": "true",
    "x-vercel-skip-toolbar": "1",
  };
}
