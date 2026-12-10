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
    "x-vercel-skip-toolbar": "1",
  };
}

export async function routeWithDeploymentBypass(route, origin, secret) {
  const request = route.request();
  const bypassHeaders = bypassHeaderFor(request.url(), origin, secret);
  if (!bypassHeaders || request.redirectedFrom()) {
    await route.continue();
    return;
  }

  // The browser receives the response without any request-header overrides.
  // Playwright's API fetch makes only the original protected request.
  let response;
  try {
    response = await route.fetch({
      headers: { ...request.headers(), ...bypassHeaders },
      maxRedirects: 0,
    });
    await route.fulfill({ response });
  } catch {
    // Playwright fetch errors can include request headers. Fail the network
    // request without forwarding the credential-bearing error to the report.
    await route.abort("blockedbyclient").catch(() => {});
  } finally {
    await response?.dispose().catch(() => {});
  }
}
