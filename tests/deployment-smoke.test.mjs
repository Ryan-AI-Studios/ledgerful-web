import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile, readdir, rm, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inspectDocument, sha256, verifyDocumentCsp } from "../scripts/lib/deployment-document.mjs";
import { anonymousDeploymentUrl, deploymentFetch } from "../scripts/lib/deployment-requests.mjs";
import { expectedIndexing, robotsHeaderBlocks, robotsMetaMatches, robotsTxtMatches } from "../scripts/lib/deployment-robots.mjs";
import { deploymentRequest, githubGet, isMainAncestor, isReviewedPreview, repository, repositoryApi, requireReviewedPrebuilt, requireReviewedPreview, resolveDeployment, resolvePrebuiltDeployment, verifyDeployment } from "../scripts/lib/deployment-target.mjs";
import { platformEnvironment, runDeploymentSmoke, smokeEnvironment } from "../scripts/lib/deployment-execution.mjs";
import { readAliasAssignment } from "../scripts/lib/vercel-deployment.mjs";

const sha = "07c7bf15dcaaca517f20f971eba376ef8603e776";
const origin = "https://ledgerful-ocm3vqgb3-ryan-bourgoin-s-projects.vercel.app";
const publicAlias = "https://www.ledgerful.dev";
const deploymentId = 7978569970;
const statusId = 22852403334;
const deploymentUrl = `${repositoryApi}/deployments/${deploymentId}`;
const creator = { login: "vercel[bot]", id: 35613825, type: "Bot" };
const repo = { full_name: repository, fork: false };
const openPull = { state: "open", head: { sha, repo }, base: { ref: "main", repo } };
const reviewedStatus = {
  context: "ai-reviewed", state: "success", url: `${repositoryApi}/statuses/${sha}`,
  creator: { login: "Ryan-AI-Studios", id: 156494218, type: "User" },
};
const deployment = {
  id: deploymentId, sha, creator, task: "deploy",
  environment: "Production", original_environment: "Production", production_environment: false,
  url: deploymentUrl, statuses_url: `${deploymentUrl}/statuses`, repository_url: repositoryApi,
};
const status = {
  id: statusId, creator, environment: "Production", state: "success", created_at: "2026-01-01T00:00:00Z",
  environment_url: origin, target_url: origin,
  url: `${deploymentUrl}/statuses/${statusId}`, deployment_url: deploymentUrl, repository_url: repositoryApi,
};

function dispatch(target = "immutable", id = String(deploymentId)) {
  return deploymentRequest("workflow_dispatch", {
    repository: repo,
    ref: "refs/heads/main",
    inputs: { deployment_id: id, status_id: String(statusId), target },
  });
}

test("a dispatch is refused unless it comes from refs/heads/main", () => {
  assert.throws(() => deploymentRequest("workflow_dispatch", {
    repository: repo,
    inputs: {
      deployment_id: String(deploymentId), status_id: String(statusId), target: "immutable",
    },
  }), /refs\/heads\/main/);
});

test("event and dispatch resolve the exact incident Production tuple", () => {
  const event = deploymentRequest("deployment_status", {
    repository: repo, deployment, deployment_status: status,
  });
  const target = verifyDeployment(event, deployment, status);
  assert.deepEqual(target, verifyDeployment(dispatch(), deployment, status));
  assert.equal(target.expect_indexing, "true");
  assert.equal(target.base_url, origin);
  assert.equal(target.sha, sha);
  assert.equal(verifyDeployment(dispatch("public-alias"), deployment, status).base_url, publicAlias);
});

test("a superseded deployment status is refused", () => {
  const accepted = { id: statusId, created_at: "2026-01-01T00:00:00Z" };
  const older = { id: 22852403333, created_at: "2025-12-31T00:00:00Z" };
  assert.deepEqual(
    verifyDeployment(dispatch(), deployment, status, [status, accepted, older]).deployment_id,
    String(deploymentId),
  );
  assert.throws(
    () => verifyDeployment(dispatch(), deployment, status, [
      { id: 22852409999, created_at: "2026-01-02T00:00:00Z" },
      status,
    ]),
    /superseded/,
  );
  assert.throws(
    () => verifyDeployment(dispatch(), deployment, status, [{ id: 1, created_at: "2025-12-01T00:00:00Z" }]),
    /not in the deployment's status history/,
  );
  assert.throws(() => verifyDeployment(dispatch(), deployment, status, []), /history is unavailable/);
});

test("resolveDeployment reads the status history and refuses a newer status", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.endsWith(`/deployments/${deploymentId}`)) return Response.json(deployment);
    if (url.endsWith(`/deployments/${deploymentId}/statuses/${statusId}`)) return Response.json(status);
    if (url.endsWith(`/deployments/${deploymentId}/statuses?per_page=100`)) {
      return Response.json([
        { id: 22852409999, created_at: "2026-01-02T00:00:00Z" },
        status,
      ]);
    }
    throw new Error(`unexpected URL ${url}`);
  };
  await assert.rejects(
    () => resolveDeployment(dispatch(), "dummy-token", fetchImpl),
    /superseded/,
  );
  assert.ok(calls.some((url) => url.endsWith("/statuses?per_page=100")));

  const cleanFetch = async (url) => {
    if (url.endsWith(`/deployments/${deploymentId}`)) return Response.json(deployment);
    if (url.endsWith(`/deployments/${deploymentId}/statuses/${statusId}`)) return Response.json(status);
    if (url.endsWith(`/deployments/${deploymentId}/statuses?per_page=100`)) return Response.json([status]);
    throw new Error(`unexpected URL ${url}`);
  };
  assert.equal((await resolveDeployment(dispatch(), "dummy-token", cleanFetch)).status_id, String(statusId));
});

test("Preview requires its own matching environment and immutable target", () => {
  const preview = { ...deployment, environment: "Preview", original_environment: "Preview" };
  const previewStatus = { ...status, environment: "preview" };
  assert.equal(verifyDeployment(dispatch(), preview, previewStatus).expect_indexing, "false");
  assert.throws(() => verifyDeployment(dispatch("public-alias"), preview, previewStatus), /only verify Production/);
  assert.throws(() => verifyDeployment(dispatch(), preview, status), /environment metadata conflicts/);
  assert.throws(() => verifyDeployment(dispatch(), { ...preview, production_environment: true }, previewStatus), /environment metadata conflicts/);
  assert.throws(() => verifyDeployment(dispatch(), { ...deployment, original_environment: "Preview" }, status), /environment metadata conflicts/);
  assert.throws(() => verifyDeployment(dispatch(), { ...deployment, environment: "Development" }, status), /Expected Vercel Preview or Production/);
});

test("rejects mismatched metadata, non-success, forks, and arbitrary dispatch inputs", () => {
  assert.throws(() => dispatch("https://elsewhere.example"), /immutable or public-alias/);
  assert.throws(() => dispatch("immutable", "20/../../other"), /positive numeric/);
  assert.throws(() => deploymentRequest("workflow_dispatch", { repository: { ...repo, fork: true } }), /Ledgerful Web repository/);
  assert.throws(() => verifyDeployment(dispatch(), deployment, { ...status, deployment_url: repositoryApi }), /repository tuple/);
  assert.throws(() => verifyDeployment(dispatch(), deployment, { ...status, state: "pending" }), /successful deployment/);
  assert.throws(() => verifyDeployment(dispatch(), { ...deployment, sha: "07c7bf1" }, status), /full Git SHA/);
  assert.throws(() => verifyDeployment(dispatch(), deployment, { ...status, creator: { ...creator, id: 1 } }), /verified Vercel bot/);
  const event = deploymentRequest("deployment_status", {
    repository: repo, deployment: { ...deployment, sha: "0".repeat(40) }, deployment_status: status,
  });
  assert.throws(() => verifyDeployment(event, deployment, status), /conflicts with GitHub API/);
});

test("rejects anything other than a project-specific immutable HTTPS origin", () => {
  for (const other of [
    `${origin}?ref=preview`, `${origin}/page`, `${origin}:443`, `${origin}.`,
    origin.replace("https:", "http:"), origin.replace("https://", "https://name@"),
    origin.replace("ledgerful-", "other-project-"), origin.replace("ryan-bourgoin-s-projects", "another-team"),
    publicAlias,
  ]) {
    assert.throws(() => verifyDeployment(dispatch(), deployment, { ...status, environment_url: other }), /immutable HTTPS URL/);
  }
});

test("GitHub tuple reads authorize only the fixed API and never redirect", async () => {
  const paths = [`deployments/${deploymentId}`, `deployments/${deploymentId}/statuses/${statusId}`];
  for (const path of paths) {
    const result = await githubGet(path, "dummy-token", async (url, options) => {
      assert.equal(url, `${repositoryApi}/${path}`);
      assert.equal(options.redirect, "error");
      assert.equal(options.headers.Authorization, "Bearer dummy-token");
      return Response.json({ ok: true });
    });
    assert.deepEqual(result, { ok: true });
  }
});

test("Preview review requires the latest same-context success by the authorized issuer on the exact head", () => {
  assert.equal(isReviewedPreview(sha, [openPull], [reviewedStatus]), true);
  const fork = { ...openPull, head: { sha, repo: { ...repo, fork: true } } };
  assert.equal(isReviewedPreview(sha, [fork], [reviewedStatus]), false);
  assert.equal(isReviewedPreview(sha, [{ ...openPull, state: "closed" }], [reviewedStatus]), false);
  const wrongRevision = { ...reviewedStatus, url: `${repositoryApi}/statuses/${"0".repeat(40)}` };
  assert.equal(isReviewedPreview(sha, [openPull], [wrongRevision]), false);
  assert.equal(isReviewedPreview(sha, [openPull], []), false);
  assert.equal(isReviewedPreview(sha, [openPull], [{ ...reviewedStatus, creator: undefined }]), false);
  const unauthenticated = { ...reviewedStatus, creator: { ...reviewedStatus.creator, id: 10 } };
  assert.equal(isReviewedPreview(sha, [openPull], [unauthenticated, reviewedStatus]), false);
  assert.equal(isReviewedPreview(sha, [openPull], [{ ...reviewedStatus, state: "pending" }, reviewedStatus]), false);
});

test("Preview review verification reads issuer-bearing status history from the fixed exact GitHub SHA", async () => {
  const get = (statuses) => async (url, options) => {
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.Authorization, "Bearer dummy-review");
    if (url === `${repositoryApi}/commits/${sha}/pulls?per_page=100`) return Response.json([openPull]);
    assert.equal(url, `${repositoryApi}/commits/${sha}/statuses?per_page=100`);
    return Response.json(statuses);
  };
  await assert.doesNotReject(requireReviewedPreview(sha, "dummy-review", get([reviewedStatus])));
  const bot = { ...reviewedStatus, creator: { login: "github-actions[bot]", id: 41898282, type: "Bot" } };
  await assert.rejects(requireReviewedPreview(sha, "dummy-review", get([bot, reviewedStatus])), /authorized GitHub issuer/);
});

test("requires explicit hosted indexing and exact meta and robots.txt tokens", () => {
  assert.equal(expectedIndexing(undefined, undefined), false);
  assert.equal(expectedIndexing(origin, "false"), false);
  assert.equal(expectedIndexing(origin, "true"), true);
  assert.throws(() => expectedIndexing(origin, undefined), /explicit EXPECT_INDEXING/);
  assert.equal(robotsMetaMatches(["INDEX, Follow"], 200, true), true);
  assert.equal(robotsMetaMatches(["nofollow, noindex"], 200, false), true);
  assert.equal(robotsMetaMatches(["NOINDEX, nofollow, nocache"], 200, false), true);
  assert.equal(robotsMetaMatches(["NOINDEX, nofollow, nocache, nocache"], 200, false), false);
  assert.equal(robotsMetaMatches(["noindex, nofollow"], 200, true), false);
  assert.equal(robotsMetaMatches(["not-noindex, unfollow, xnofollow"], 200, false), false);
  assert.equal(robotsMetaMatches(["index, follow, noindex"], 200, true), false);
  assert.equal(robotsMetaMatches(["noindex, nofollow", "index, follow"], 200, false), false);
  assert.equal(robotsMetaMatches(["noindex, nofollow", "noindex, nofollow"], 200, false), false);
  assert.equal(robotsMetaMatches(["noindex", "index, follow"], 404, true), true);
  assert.equal(robotsMetaMatches(["noindex, nofollow"], 404, false), false);
  assert.equal(robotsHeaderBlocks("googlebot: NOINDEX, follow"), true);
  assert.equal(robotsHeaderBlocks("somebot: unindex, nofollow-ish"), false);
  assert.equal(robotsTxtMatches("User-agent: *\nDisallow: /\n", false), true);
  assert.equal(robotsTxtMatches("User-agent: *\nAllow: /\n", true), true);
  assert.equal(robotsTxtMatches("User-agent: lookalike\nDisallow: /\n", false), false);
  assert.equal(robotsTxtMatches("User-agent: *\nDisallow: /partial\n", false), false);
  assert.equal(robotsTxtMatches("User-agent: *\nDisallow: /\nAllow: /private\n", false), false);
});

const fixture = `<meta name="application-name" content="Ledgerful"><h1>Ledgerful</h1>
<script> first();\r\n second();  </script><script src="/external.js">ignored()</script>
<script type="application/ld+json">{"name":"A &amp; B"}</script>
<script>self.__next_f.push(${JSON.stringify([1, `0:{"b":"${sha}"}\n`])})</script>`;
const policy = (sources) =>
  `default-src 'self'; script-src 'self' ${sources}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`;

test("derives the literal build identity and hashes part of the same parsed HTML", () => {
  const doc = inspectDocument(fixture);
  assert.equal(doc.applicationName, "Ledgerful");
  assert.equal(doc.buildId, sha);
  assert.equal(doc.headingCount, 1);
  assert.deepEqual(doc.externalScripts, ["/external.js"]);
  assert.equal(doc.inlineHashes.length, 3);
  assert.equal(doc.inlineHashes[0], `sha256-${sha256(" first();\n second();  ")}`);
  assert.equal(doc.inlineHashes[1], `sha256-${sha256('{"name":"A &amp; B"}')}`);
  assert.equal(inspectDocument(`<!-- ${sha} --><p>same content</p>`).buildId, null);
});

test("requires every actual inline script and preserves the policy grammar", () => {
  const document = inspectDocument(fixture);
  const expected = document.inlineHashes.map((hash) => `'${hash}'`).join(" ");
  const valid = policy(expected);
  const check = (policyValue, extra = {}) => verifyDocumentCsp({
    policies: [policyValue], reportOnly: [], document, ...extra,
  });
  assert.doesNotThrow(() => check(valid));
  assert.throws(() => check(policy("")), /missing 3 actual inline/);
  assert.throws(() => check(valid, { document: inspectDocument(fixture.replace("first()", "changed()")) }), /missing 1 actual inline/);
  assert.throws(() => check(valid, { reportOnly: [valid] }), /report-only/);
  assert.throws(() => check(`${valid}, ${valid}`), /one enforced CSP/);
  assert.throws(() => check(valid, { policies: [], reportOnly: [valid] }), /one enforced CSP/);
  assert.throws(() => check(`${valid}; script-src 'self'`), /Duplicate CSP directive/);
  assert.throws(() => check(`${valid}; script-src-attr 'unsafe-inline'`), /Non-script CSP directives/);
  assert.throws(() => check(valid.replace("script-src 'self'", "script-src\u00a0'self'")), /non-ASCII/);
  assert.throws(() => check(policy(`${expected} https://third-party.invalid`)), /canonical SHA-256/);
  assert.throws(() => check(policy(`${expected} 'sha256-${"A".repeat(42)}B='`)), /canonical SHA-256/);
  const goodFallback = `sha256-${sha256("documented error")}`;
  const wrongFallback = `sha256-${sha256("other route")}`;
  assert.doesNotThrow(() => check(policy(`${expected} '${goodFallback}'`), { additionalHashes: [goodFallback] }));
  assert.throws(() => check(policy(`${expected} '${wrongFallback}'`), { additionalHashes: [goodFallback] }), /documented fallback/);
});

test("deployed document CLI distinguishes response checks from package fallback evidence", async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), "ledgerful-documents-fixture-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const put = async (relative, contents) => {
    const file = path.join(cwd, relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, contents);
  };

  const page = `<meta name="robots" content="index, follow">${fixture}`;
  const notFound = `<meta name="robots" content="noindex">${page.replace("first()", "notFound()")}`;
  const globalError = "<script>globalError()</script>";
  const verifier = '<script src="/ledger/verifier.js"></script>';
  const packagedVerifier = '<link rel="stylesheet" href="verifier.css">' + verifier;
  const publicFiles = {
    index: page, architecture: page, ledger: page, "ledger/detail": page, "docs/soc2-mapping": notFound,
  };
  const packageFunctions = { ...publicFiles, "_global-error": globalError };
  for (const [file, html] of Object.entries(packageFunctions)) {
    await put(`package/functions/${file}.prerender-fallback.html`, html);
    // A local rebuild carries the same Git SHA, but generates different fallback bytes.
    await put(`.next/server/app/${file}.html`, file === "_global-error" ? "<script>otherGlobalError()</script>" : html);
  }
  await put("package/static/404.html", notFound);
  await put("package/static/ledger/verifier.html", packagedVerifier);
  await put(".next/server/app/_not-found.html", notFound.replace("notFound()", "otherNotFound()"));
  await put(".next/BUILD_ID", sha);
  await put(".next/prerender-manifest.json", JSON.stringify({
    routes: Object.fromEntries(Object.keys({ ...packageFunctions, "_not-found": notFound })
      .map((file) => [file === "index" ? "/" : `/${file}`, { dataRoute: `/${file}.rsc` }])),
  }));
  await put("public/ledger/verifier.html", verifier);
  const strictPolicy = (value) => value.replace("style-src 'self' 'unsafe-inline'", "style-src 'self'");
  const writePackageStyle = (csp) => put("package/config.json", JSON.stringify({
    routes: [{ src: "/.*", continue: true, headers: { "content-security-policy": csp } }],
  }));
  await writePackageStyle(policy(""));

  const cspFor = (...documents) => policy([...new Set(documents.flatMap((html) => inspectDocument(html).inlineHashes))]
    .map((hash) => `'${hash}'`).join(" "));
  const htmlResponse = (body, status, csp) => ({
    body, status, headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": csp },
  });
  const fallbackResponse = htmlResponse(notFound, 404, cspFor(notFound, globalError));
  const responses = {
    "/": htmlResponse(page, 200, cspFor(page, globalError)),
    "/architecture": htmlResponse(page, 200, cspFor(page, globalError)),
    "/ledger": htmlResponse(page, 200, cspFor(page, globalError)),
    "/ledger/detail": htmlResponse(page, 200, cspFor(page, globalError)),
    "/docs/soc2-mapping": fallbackResponse,
    "/0609-csp-parity-missing": fallbackResponse,
    "/ledger/00000000-0000-0000-0000-000000000000": fallbackResponse,
    "/ledger/verifier.html": htmlResponse(verifier, 200, cspFor(notFound, globalError)),
    "/robots.txt": { body: "User-agent: *\nAllow: /\n", status: 200, headers: { "content-type": "text/plain" } },
    "/pricing": { status: 301, headers: { location: "/editions" } },
    "/architecture/": { status: 308, headers: { location: "/architecture" } },
  };
  await put("mock-fetch.mjs", `
    import assert from "node:assert/strict";
    import { readFile } from "node:fs/promises";
    const responses = JSON.parse(await readFile(new URL("./responses.json", import.meta.url)));
    globalThis.fetch = async (url, options) => {
      assert.equal(url.origin, ${JSON.stringify(origin)});
      assert.equal(options.redirect, "manual");
      assert.ok(Object.hasOwn(responses, url.pathname), url.pathname);
      const { body, status, headers } = responses[url.pathname];
      return Object.defineProperty(new Response(body, { status, headers }), "url", { value: url.href });
    };
  `);
  const preload = pathToFileURL(path.join(cwd, "mock-fetch.mjs")).href;
  const script = fileURLToPath(new URL("../scripts/check-deployed-documents.mjs", import.meta.url));
  const run = async (name, packageDir, overrides = {}) => {
    const selectedResponses = packageDir ? {
      ...responses,
      "/ledger/verifier.html": htmlResponse(packagedVerifier, 200, cspFor(notFound, globalError)),
    } : responses;
    await put("responses.json", JSON.stringify({ ...selectedResponses, ...overrides }));
    const receiptFile = path.join(cwd, `${name}.json`);
    const env = {
      ...platformEnvironment(process.env), PLAYWRIGHT_BASE_URL: origin, EXPECT_INDEXING: "true",
      DEPLOYMENT_SHA: sha, DEPLOYMENT_RECEIPT: receiptFile,
    };
    if (packageDir) env.DEPLOYMENT_PACKAGE_DIR = path.join(cwd, "package");
    const child = spawnSync(process.execPath, ["--import", preload, script], {
      cwd, env, encoding: "utf8", timeout: 10_000,
    });
    assert.ifError(child.error);
    const receipt = await readFile(receiptFile, "utf8").catch((error) => {
      throw new Error(`${name} receipt missing: ${child.stderr || child.stdout}`, { cause: error });
    });
    return { child, receipt: JSON.parse(receipt) };
  };

  await t.test("checks matching fallback hashes from the supplied package", async () => {
    const { child, receipt } = await run("matching-package", true);
    assert.equal(child.status, 0, child.stderr);
    assert.equal(receipt.outcome, "supplied-package-check-passed");
    assert.equal(receipt.styleMode, "legacy");
    assert.equal(receipt.inventory.source, "supplied-package");
    assert.deepEqual(receipt.fallbackEvidence, {
      source: "supplied-package", deploymentBinding: "requires-independent-verification",
    });
    assert.match(child.stdout, /Deployment binding requires independent verification/);
  });

  await t.test("requires verifier HTML from the supplied package when the checkout differs", async () => {
    const { child, receipt } = await run("verifier-checkout-mismatch", true, {
      "/ledger/verifier.html": responses["/ledger/verifier.html"],
    });
    assert.notEqual(child.status, 0, child.stdout);
    assert.equal(receipt.outcome, "observation-failed");
    const failures = receipt.results.filter((result) => result.failure);
    assert.equal(failures.length, 1);
    assert.equal(failures[0].route, "/ledger/verifier.html");
    assert.match(failures[0].failure, /Static ledger verifier does not match/);
  });

  await t.test("does not use same-SHA rebuild fallback hashes when the package is unavailable", async () => {
    const { child, receipt } = await run("missing-package", false);
    assert.notEqual(child.status, 0, child.stdout);
    assert.match(child.stderr, /Deployment package evidence is unavailable/);
    assert.equal(receipt.outcome, "package-evidence-unavailable");
    assert.equal(receipt.inventory.source, "local-rebuild");
    assert.equal(receipt.fallbackEvidence.source, "unavailable");
    assert.equal(receipt.before.buildId, sha);
    assert.equal(receipt.after.buildId, sha);
    const failures = [receipt.before, ...receipt.results, receipt.after].filter((result) => result.failure);
    assert.deepEqual(failures, []);
  });

  await t.test("preserves actual response failures without a package", async () => {
    const { child, receipt } = await run("response-failures", false, {
      "/ledger": htmlResponse(page.replace("first()", "changed()"), 200, cspFor(page, globalError)),
      "/0609-csp-parity-missing": { ...fallbackResponse, status: 200 },
    });
    assert.notEqual(child.status, 0, child.stdout);
    assert.match(child.stderr, /failed 2\/13 observations/);
    assert.equal(receipt.outcome, "observation-failed");
    assert.equal(receipt.fallbackEvidence.source, "unavailable");
    assert.match(receipt.results.find(({ route }) => route === "/ledger").failure, /missing 1 actual inline/);
    assert.match(receipt.results.find(({ route }) => route === "/0609-csp-parity-missing").failure, /Expected HTTP 404/);
  });

  await t.test("rejects missing or extra fallback hashes when the package is supplied", async () => {
    const { child, receipt } = await run("fallback-mismatch", true, {
      "/ledger": htmlResponse(page, 200, cspFor(page)),
      "/ledger/verifier.html": htmlResponse(packagedVerifier, 200, cspFor(notFound, globalError, "<script>other()</script>")),
    });
    assert.notEqual(child.status, 0, child.stdout);
    assert.match(child.stderr, /failed 2\/13 observations/);
    assert.equal(receipt.outcome, "observation-failed");
    for (const route of ["/ledger", "/ledger/verifier.html"]) {
      assert.match(receipt.results.find((result) => result.route === route).failure, /documented fallback/);
    }
  });

  await t.test("strict smoke binds the live style policy and verifier assets to its package", async () => {
    const css = "body { margin: 2rem; }";
    const js = "console.log('verifier fixture');";
    await put("package/static/ledger/verifier.css", css);
    await put("package/static/ledger/verifier.js", js);
    await writePackageStyle(strictPolicy(policy("")));
    try {
      const strictResponses = Object.fromEntries(Object.entries(responses)
        .filter(([, response]) => response.headers["content-security-policy"])
        .map(([route, response]) => [route, {
          ...response,
          headers: {
            ...response.headers,
            "content-security-policy": strictPolicy(response.headers["content-security-policy"]),
          },
        }]));
      strictResponses["/ledger/verifier.html"].body = packagedVerifier;
      strictResponses["/ledger/verifier.css"] = {
        body: css, status: 200, headers: { "content-type": "text/css" },
      };
      strictResponses["/ledger/verifier.js"] = {
        body: js, status: 200, headers: { "content-type": "application/javascript; charset=utf-8" },
      };
      const matching = await run("strict-matching-package", true, strictResponses);
      assert.equal(matching.child.status, 0, matching.child.stderr);
      assert.equal(matching.receipt.styleMode, "strict");
      assert.equal(matching.receipt.results.find(({ route }) => route === "/ledger/verifier.css").bodySha256, sha256(css, "hex"));

      const mismatch = await run("strict-package-mismatch", true, {
        ...strictResponses,
        "/architecture": responses["/architecture"],
        "/ledger/verifier.css": { ...strictResponses["/ledger/verifier.css"], body: "body { margin: 1rem; }" },
      });
      assert.notEqual(mismatch.child.status, 0, mismatch.child.stdout);
      assert.equal(mismatch.receipt.outcome, "observation-failed");
      const failed = mismatch.receipt.results.filter((result) => result.failure);
      assert.deepEqual(failed.map(({ route }) => route), ["/architecture", "/ledger/verifier.css"]);
      assert.match(failed[1].failure, /asset bytes differ from the retained package/);
    } finally {
      await writePackageStyle(policy(""));
    }
  });

  await t.test("records a missing packaged verifier without falling back to the checkout", async () => {
    await unlink(path.join(cwd, "package", "static", "ledger", "verifier.html"));
    const { child, receipt } = await run("missing-packaged-verifier", true, {
      "/ledger/verifier.html": responses["/ledger/verifier.html"],
    });
    assert.notEqual(child.status, 0, child.stdout);
    assert.equal(receipt.outcome, "observation-failed");
    const failures = receipt.results.filter((result) => result.failure);
    assert.equal(failures.length, 1);
    assert.equal(failures[0].route, "/ledger/verifier.html");
    assert.match(failures[0].failure, /ENOENT.*verifier\.html/);
  });
});

test("deployment HTTP probes are anonymous and cannot follow a redirect", async () => {
  let calls = 0;
  const get = deploymentFetch({ env: {}, fetchImpl: async (url, options) => {
    calls++;
    assert.equal(url.origin, origin);
    assert.deepEqual(Object.keys(options.headers), ["Accept", "User-Agent"]);
    assert.equal(options.redirect, "manual");
    return new Response(null, { status: 302, headers: { location: "https://example.invalid/" } });
  } });
  const response = await get(`${origin}/_next/static/a.js`);
  assert.equal(response.status, 302);
  assert.throws(() => get(`${origin}/?%78-vercel-protection-bypass=dummy-bypass`), /anonymous HTTP\(S\) URL/);
  assert.throws(() => get(`${origin}/?X-Vercel-Protection-Bypass=dummy-bypass`), /anonymous HTTP\(S\) URL/);
  assert.throws(() => get(origin.replace("https://", "https://user:dummy-password@")), /anonymous HTTP\(S\) URL/);
  assert.equal(calls, 1);
});

test("the bypass is sent only to the provider-verified immutable origin", async () => {
  const immutable = "https://ledgerful-ocm3vqgb3-ryan-bourgoin-s-projects.vercel.app";
  const seen = [];
  const env = {
    DEPLOYMENT_ENVIRONMENT: "Production",
    DEPLOYMENT_TARGET: "immutable",
    DEPLOYMENT_TRUSTED_MAIN: "true",
    DEPLOYMENT_IMMUTABLE_ORIGIN: immutable,
    VERCEL_AUTOMATION_BYPASS_SECRET: "dummy-bypass",
  };
  const get = deploymentFetch({
    env,
    fetchImpl: async (url, options) => {
      seen.push({ origin: url.origin, headers: options.headers });
      return new Response(null, { status: 200 });
    },
  });
  await get(`${immutable}/`);
  assert.equal(seen[0].headers["x-vercel-protection-bypass"], "dummy-bypass");
  // A different origin (the public alias, a redirect target, a third party)
  // gets the browser headers only.
  await get(`${publicAlias}/`);
  assert.equal(Object.hasOwn(seen[1].headers, "x-vercel-protection-bypass"), false);
  await get("https://example.invalid/third-party.js");
  assert.equal(Object.hasOwn(seen[2].headers, "x-vercel-protection-bypass"), false);

  // A public-alias probe refuses a bypass outright.
  const aliasGet = deploymentFetch({
    env: { ...env, DEPLOYMENT_TARGET: "public-alias" },
    fetchImpl: async () => new Response(null),
  });
  assert.throws(() => aliasGet(`${publicAlias}/`), /independent verifier/);
});

test("the smoke workflow releases the bypass only for an immutable probe from main", async () => {
  const text = await readFile(".github/workflows/deploy-smoke.yml", "utf8");
  assert.match(
    text,
    /VERCEL_AUTOMATION_BYPASS_SECRET: \$\{\{ needs\.resolve\.outputs\.target == 'immutable' && \(needs\.resolve\.outputs\.environment == 'Preview' \|\| \(github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main'\)\) && secrets\.VERCEL_AUTOMATION_BYPASS_SECRET \|\| '' \}\}/,
  );
  assert.doesNotMatch(
    text,
    /VERCEL_AUTOMATION_BYPASS_SECRET: \$\{\{ needs\.resolve\.outputs\.environment == 'Preview' &&/,
  );
});

test("the smoke workflow admits only trusted manual dispatches and external successful deployment events", async () => {
  const workflow = (await readFile(".github/workflows/deploy-smoke.yml", "utf8")).replace(/\r\n/g, "\n");
  const resolveJob = workflow.match(/(?:^|\n)  resolve:\n([\s\S]*?)(?=\n  [A-Za-z0-9_-]+:|\s*$)/)?.[1];
  assert.ok(resolveJob, "resolve job must exist");
  const predicate = resolveJob.match(/^    if: >-\n((?:^      .*\n)+)/m)?.[1]
    .split("\n").map((line) => line.trim()).filter(Boolean).join(" ");
  assert.ok(predicate, "resolve.if must be a folded workflow expression");
  assert.match(predicate, /^github\.repository == 'Ryan-AI-Studios\/ledgerful-web' && \(\(github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main'\) \|\| \(github\.event_name == 'deployment_status' &&/);
  assert.match(predicate, /github\.event\.deployment_status\.state == 'success' && github\.event\.deployment\.environment != 'vercel-web'\)\)$/);
  assert.doesNotMatch(predicate, /github\.event\.deployment\.environment != 'vercel-web'.*workflow_dispatch/);

  // Parse the workflow's known folded predicate shape into source atoms. This
  // keeps fixture evaluation tied to the actual expression without eval.
  const parsed = predicate.match(/^\s*(github\.[A-Za-z0-9_.]+\s*(?:==|!=)\s*'[^']*')\s*&&\s*\(\(([^()]*)\)\s*\|\|\s*\(([^()]*)\)\)\s*$/);
  assert.ok(parsed, "resolve.if must have one repository clause and two grouped branches");
  const parseAtom = (source) => {
    const match = source.trim().match(/^(github\.[A-Za-z0-9_.]+)\s*(==|!=)\s*'([^']*)'$/);
    assert.ok(match, `unsupported resolve.if atom: ${source}`);
    return { path: match[1], operator: match[2], expected: match[3] };
  };
  const repositoryClause = parseAtom(parsed[1]);
  const branches = [parsed[2], parsed[3]].map((branch) => branch.split(/\s+&&\s+/).map(parseAtom));
  const lookup = {
    "github.repository": "repository",
    "github.event_name": "event_name",
    "github.ref": "ref",
    "github.event.deployment_status.state": "deploymentStatus",
    "github.event.deployment.environment": "environment",
  };
  const matches = (atom, context) => {
    const actual = String(context[lookup[atom.path]] ?? "").toLowerCase();
    const equal = actual === atom.expected.toLowerCase();
    return atom.operator === "==" ? equal : !equal;
  };
  const evaluate = (context) => {
    return matches(repositoryClause, context) && branches.some((branch) => branch.every((atom) => matches(atom, context)));
  };
  const repository = "Ryan-AI-Studios/ledgerful-web";
  const cases = [
    ["canonical successful external deployment", { repository, event_name: "deployment_status", deploymentStatus: "success", environment: "Preview" }, true],
    ["internal vercel-web success", { repository, event_name: "deployment_status", deploymentStatus: "success", environment: "vercel-web" }, false],
    ["non-success deployment status", { repository, event_name: "deployment_status", deploymentStatus: "failure", environment: "Preview" }, false],
    ["wrong repository", { repository: "someone/else", event_name: "deployment_status", deploymentStatus: "success", environment: "Preview" }, false],
    ["manual main dispatch", { repository, event_name: "workflow_dispatch", ref: "refs/heads/main" }, true],
    ["manual non-main dispatch", { repository, event_name: "workflow_dispatch", ref: "refs/heads/topic" }, false],
  ];
  for (const [name, fields, expected] of cases) {
    assert.equal(evaluate({ repository: "", event_name: "", ref: "", deploymentStatus: "", environment: "", ...fields }), expected, name);
  }
});

test("an immutable Preview mislabeled Production cannot release a bypass through the wrapper or direct checks", async () => {
  const previewOrigin = "https://ledgerful-8hcb0waf2-ryan-bourgoin-s-projects.vercel.app";
  const target = {
    ...verifyDeployment(dispatch(), deployment, status),
    base_url: previewOrigin,
    immutable_origin: previewOrigin,
  };
  const env = {
    DEPLOYMENT_ENVIRONMENT: "Production",
    DEPLOYMENT_IMMUTABLE_ORIGIN: previewOrigin,
    VERCEL_AUTOMATION_BYPASS_SECRET: "dummy-bypass",
  };
  const blocked = /independent verifier of the exact provider deployment/;
  const forbidden = () => assert.fail("Unverified protected deployment started a network request or child process");
  const get = deploymentFetch({ env, fetchImpl: forbidden });
  assert.throws(() => get(previewOrigin), blocked);
  assert.throws(() => get(`${previewOrigin}/_next/static/app.js`), blocked);
  assert.throws(() => anonymousDeploymentUrl(previewOrigin, env), blocked);
  assert.throws(() => smokeEnvironment(target, env), blocked);
  await assert.rejects(runDeploymentSmoke({
    target, env, transport: "workflow_dispatch", fetchImpl: forbidden, run: forbidden,
  }), blocked);
  assert.equal(anonymousDeploymentUrl(previewOrigin, {}).origin, previewOrigin);
});

const projectId = "prj_hPZMXiFe9adD6YMuDQRNMIK9KLut";
const vercelId = "dpl_exact";
const hostname = new URL(origin).hostname;
const providerToken = "dummy-provider";
const localEnv = {
  GH_TOKEN: "dummy-review", VERCEL_DEPLOYMENT_READ_TOKEN: providerToken,
  NODE_OPTIONS: "--require=arbitrary-code.js", ENV: "arbitrary-startup-script", PATH: "/tools",
};
const aliasBody = {
  alias: "www.ledgerful.dev", projectId, uid: "alias-1", updatedAt: 1,
  deploymentId: vercelId, deployment: { id: vercelId, url: hostname, meta: { githubCommitSha: sha } },
  protectionBypass: { dummy: "do-not-save" },
};

test("prebuilt Preview review accepts a reviewed head that contains the deployed SHA", async () => {
  const head = "b".repeat(40);
  const pull = {
    state: "open", base: { ref: "main", repo },
    head: { sha: head, repo: { full_name: repository, fork: false } },
  };
  const review = {
    context: "ai-reviewed", state: "success", url: `${repositoryApi}/statuses/${head}`,
    created_at: "2026-12-09T15:00:00Z",
    creator: { login: "Ryan-AI-Studios", id: 156494218, type: "User" },
  };
  const run = (compareStatus) => async (url) => {
    if (url.includes("/pulls?")) return Response.json([pull]);
    if (url.endsWith(`/commits/${head}/statuses?per_page=100`)) return Response.json([review]);
    if (url.includes(`/compare/${sha}...${head}`)) return Response.json({ status: compareStatus });
    if (url.endsWith("/compare/" + sha + "...refs/heads/main")) return Response.json({ status: "behind" });
    throw new Error(`unexpected URL ${url}`);
  };
  await requireReviewedPrebuilt(head, "token", run("identical"));
  await requireReviewedPrebuilt(sha, "token", run("ahead"));
  await assert.rejects(() => requireReviewedPrebuilt(sha, "token", run("behind")), /reviewed same-repository PR head/);

  // After the merge the PR is closed; a merged reviewed head still authorizes
  // the deployment it produced, an abandoned one does not.
  const merged = { ...pull, state: "closed", merged_at: "2026-12-09T16:00:00Z" };
  const mergedRun = async (url) => {
    if (url.includes("/pulls?")) return Response.json([merged]);
    if (url.endsWith(`/commits/${head}/statuses?per_page=100`)) return Response.json([review]);
    if (url.includes(`/compare/${sha}...${head}`)) return Response.json({ status: "ahead" });
    if (url.endsWith("/compare/" + sha + "...refs/heads/main")) return Response.json({ status: "behind" });
    throw new Error(`unexpected URL ${url}`);
  };
  await requireReviewedPrebuilt(sha, "token", mergedRun);
  const abandoned = { ...pull, state: "closed", merged_at: null };
  const abandonedRun = async (url) => {
    if (url.includes("/pulls?")) return Response.json([abandoned]);
    if (url.endsWith(`/commits/${head}/statuses?per_page=100`)) return Response.json([review]);
    if (url.includes(`/compare/${sha}...${head}`)) return Response.json({ status: "ahead" });
    if (url.endsWith("/compare/" + sha + "...refs/heads/main")) return Response.json({ status: "behind" });
    throw new Error(`unexpected URL ${url}`);
  };
  await assert.rejects(() => requireReviewedPrebuilt(sha, "token", abandonedRun), /reviewed same-repository PR head/);

  // A merged PR whose tip moved and was re-reviewed after the merge is not
  // evidence for the deployment that PR produced.
  const drifted = { ...merged, merged_at: "2026-12-09T14:00:00Z" };
  const driftedRun = async (url) => {
    if (url.includes("/pulls?")) return Response.json([drifted]);
    if (url.endsWith(`/commits/${head}/statuses?per_page=100`)) return Response.json([review]);
    if (url.includes(`/compare/${sha}...${head}`)) return Response.json({ status: "ahead" });
    if (url.endsWith("/compare/" + sha + "...refs/heads/main")) return Response.json({ status: "behind" });
    throw new Error(`unexpected URL ${url}`);
  };
  await assert.rejects(() => requireReviewedPrebuilt(sha, "token", driftedRun), /reviewed same-repository PR head/);
  // A status with no parseable timestamp cannot prove it predates the merge.
  const undated = { ...merged, merged_at: "2026-12-09T16:00:00Z" };
  const undatedReview = { ...review, created_at: undefined };
  const undatedRun = async (url) => {
    if (url.includes("/pulls?")) return Response.json([undated]);
    if (url.endsWith(`/commits/${head}/statuses?per_page=100`)) return Response.json([undatedReview]);
    if (url.includes(`/compare/${sha}...${head}`)) return Response.json({ status: "ahead" });
    if (url.endsWith("/compare/" + sha + "...refs/heads/main")) return Response.json({ status: "behind" });
    throw new Error(`unexpected URL ${url}`);
  };
  await assert.rejects(() => requireReviewedPrebuilt(sha, "token", undatedRun), /reviewed same-repository PR head/);
  const unreviewed = async (url) => {
    if (url.includes("/pulls?")) return Response.json([pull]);
    if (url.endsWith(`/commits/${head}/statuses?per_page=100`)) return Response.json([]);
    if (url.endsWith("/compare/" + head + "...refs/heads/main")) return Response.json({ status: "behind" });
    throw new Error(`unexpected URL ${url}`);
  };
  await assert.rejects(() => requireReviewedPrebuilt(head, "token", unreviewed), /reviewed same-repository PR head/);

  // A commit on protected main needs no PR: a Preview built from main is
  // covered by ancestry, and a commit that is not on main is not.
  const mainLane = (compare, seen = []) => async (url, options) => {
    if (url.includes("/pulls?")) return Response.json([]);
    if (url !== `${repositoryApi}/compare/${sha}...refs/heads/main`) {
      throw new Error(`unexpected URL ${url}`);
    }
    seen.push(options);
    return compare;
  };
  await requireReviewedPrebuilt(sha, "token", mainLane(Response.json({ status: "ahead" })));
  await requireReviewedPrebuilt(sha, "token", mainLane(Response.json({ status: "identical" })));
  await assert.rejects(
    () => requireReviewedPrebuilt(sha, "token", mainLane(Response.json({ status: "diverged" }))),
    /commit on protected main/,
  );
  await assert.rejects(
    () => requireReviewedPrebuilt(sha, "token", mainLane(new Response("missing", { status: 404 }))),
    /commit on protected main/,
  );
  const seen = [];
  await requireReviewedPrebuilt(sha, "token", mainLane(Response.json({ status: "ahead" }), seen));
  assert.equal(seen[0].redirect, "error");
  assert.equal(seen[0].headers.Authorization, "Bearer token");
  await assert.rejects(
    () => requireReviewedPrebuilt(sha, "token", mainLane(new Response("boom", { status: 500 }))),
    /HTTP 500/,
  );
  await assert.rejects(
    () => isMainAncestor("abc1234", "token", mainLane(Response.json({ status: "ahead" }))),
    /full SHA/,
  );
});
test("prebuilt dispatch resolves a CLI deployment by dpl id and origin", async () => {
  const host = "ledgerful-abc123456-ryan-bourgoin-s-projects.vercel.app";
  const prebuiltOrigin = `https://${host}`;
  const body = { id: "dpl_exact", url: host, projectId: "prj_1", readyState: "READY", target: null, meta: { githubCommitSha: sha } };
  const fetchImpl = async (url, options) => {
    assert.equal(new URL(url).origin, "https://api.vercel.com");
    assert.equal(new URL(url).pathname, `/v13/deployments/${host}`);
    assert.equal(new URL(url).searchParams.get("teamId"), "team_1");
    assert.equal(options.headers.Authorization, "Bearer provider-token");
    return Response.json(body);
  };
  const target = await resolvePrebuiltDeployment({
    vercelDeploymentId: "dpl_exact", origin: prebuiltOrigin, sha, environment: "preview",
    target: "immutable", token: "provider-token", teamId: "team_1", projectId: "prj_1", fetchImpl,
  });
  assert.equal(target.deployment_id, "dpl_exact");
  assert.equal(target.expect_indexing, "false");
  assert.equal(target.base_url, prebuiltOrigin);
  assert.equal(smokeEnvironment(target, {}).DEPLOYMENT_ID, "dpl_exact");
  for (const [bad, code] of [
    [{ vercelDeploymentId: "dpl_other" }, "deployment-id-mismatch"],
    [{ sha: "f".repeat(40) }, "source-sha-mismatch"],
    [{ environment: "preview", target: "public-alias" }, undefined],
    [{ token: "" }, undefined],
  ]) {
    await assert.rejects(() => resolvePrebuiltDeployment({
      vercelDeploymentId: "dpl_exact", origin: prebuiltOrigin, sha, environment: "preview",
      target: "immutable", token: "provider-token", teamId: "team_1", projectId: "prj_1", fetchImpl, ...bad,
    }), (error) => {
      assert.equal(error.code, code, JSON.stringify(bad));
      return true;
    });
  }
  await assert.rejects(() => resolvePrebuiltDeployment({
    vercelDeploymentId: "dpl_exact", origin: prebuiltOrigin, sha, environment: "preview",
    target: "immutable", token: "provider-token", teamId: "team_1", projectId: "prj_1",
    fetchImpl: async () => new Response("no", { status: 403 }),
  }), /HTTP 403/);
  // A different immutable host for the same origin is an id mismatch, and the
  // tolerant fetch proves the code comes from the tuple check, not the lookup.
  await assert.rejects(() => resolvePrebuiltDeployment({
    vercelDeploymentId: "dpl_exact",
    origin: "https://ledgerful-otherhost-ryan-bourgoin-s-projects.vercel.app",
    sha, environment: "preview", target: "immutable", token: "provider-token",
    teamId: "team_1", projectId: "prj_1", fetchImpl: async () => Response.json(body),
  }), (error) => {
    assert.equal(error.code, "deployment-id-mismatch");
    return true;
  });


});
test("Preview resolves and launches only on the immutable target with indexing disabled", async () => {
  const preview = { ...deployment, environment: "Preview", original_environment: "Preview" };
  const target = verifyDeployment(dispatch(), preview, { ...status, environment: "Preview" });
  assert.equal(target.expect_indexing, "false");
  assert.throws(
    () => smokeEnvironment({ ...target, expect_indexing: "true" }, localEnv),
    /indexing disabled/,
  );
  assert.throws(
    () => smokeEnvironment({ ...target, target: "public-alias" }, localEnv),
    /indexing disabled/,
  );
  // The owner-authorized protected Preview carries the bypass only for Preview.
  const previewChild = smokeEnvironment(target, {
    ...localEnv,
    DEPLOYMENT_ENVIRONMENT: "Preview",
    VERCEL_AUTOMATION_BYPASS_SECRET: "dummy-bypass",
  });
  assert.equal(previewChild.VERCEL_AUTOMATION_BYPASS_SECRET, "dummy-bypass");
  // An immutable Production probe may use the bypass only from trusted main.
  const productionImmutable = verifyDeployment(dispatch(), deployment, status);
  const trusted = smokeEnvironment(productionImmutable, {
    ...localEnv,
    VERCEL_AUTOMATION_BYPASS_SECRET: "dummy-bypass",
    DEPLOYMENT_TRUSTED_MAIN: "true",
  });
  assert.equal(trusted.VERCEL_AUTOMATION_BYPASS_SECRET, "dummy-bypass");
  assert.equal(trusted.DEPLOYMENT_TARGET, "immutable");
  assert.throws(
    () => smokeEnvironment(productionImmutable, {
      ...localEnv,
      VERCEL_AUTOMATION_BYPASS_SECRET: "dummy-bypass",
    }),
    /independent verifier/,
  );
  // The public alias never inherits it, even from trusted main.
  assert.throws(
    () => smokeEnvironment(verifyDeployment(dispatch("public-alias"), deployment, status), {
      ...localEnv,
      VERCEL_AUTOMATION_BYPASS_SECRET: "dummy-bypass",
      DEPLOYMENT_TRUSTED_MAIN: "true",
    }),
    /independent verifier/,
  );
});

test("anonymous Production probe children receive no credentials or startup hooks", () => {
  const target = verifyDeployment(dispatch(), deployment, status);
  assert.deepEqual(platformEnvironment(localEnv), { PATH: "/tools" });
  const child = smokeEnvironment(target, localEnv);
  for (const unavailable of ["GH_TOKEN", "VERCEL_DEPLOYMENT_READ_TOKEN", "VERCEL_AUTOMATION_BYPASS_SECRET", "NODE_OPTIONS", "ENV"]) {
    assert.equal(Object.hasOwn(child, unavailable), false);
  }
  assert.throws(() => smokeEnvironment({ ...target, base_url: "https://elsewhere.example" }, localEnv), /resolved deployment tuple/);
});

test("Vercel metadata reads use fixed API authority and discard protection metadata", async () => {
  const checkRequest = (url, options) => {
    assert.equal(new URL(url).origin, "https://api.vercel.com");
    assert.equal(options.headers.Authorization, `Bearer ${providerToken}`);
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
  };
  const alias = await readAliasAssignment(origin, providerToken, async (url, options) => {
    checkRequest(url, options);
    assert.equal(new URL(url).pathname, "/v4/aliases/www.ledgerful.dev");
    return Response.json(aliasBody);
  });
  assert.equal(alias.immutableOrigin, origin);
  assert.equal(alias.deploymentId, vercelId);
  assert.equal(JSON.stringify(alias).includes("do-not-save"), false);
});

test("alias qualification brackets anonymous HTTP and Chromium, and detects reassignment on the same SHA", async (t) => {
  const target = verifyDeployment(dispatch("public-alias"), deployment, status);
  async function exercise(t, after, token = providerToken, styleMode = "legacy", skipStyle = false) {
    const cwd = await mkdtemp(path.join(tmpdir(), "ledgerful-alias-fixture-"));
    t.after(async () => {
      const { rm } = await import("node:fs/promises");
      await rm(cwd, { recursive: true, force: true });
    });
    const seen = [];
    const run = (_command, args, _cwd, child) => {
      assert.equal(child.PLAYWRIGHT_BASE_URL, publicAlias);
      assert.equal(Object.hasOwn(child, "VERCEL_DEPLOYMENT_READ_TOKEN"), false);
      assert.equal(Object.hasOwn(child, "VERCEL_AUTOMATION_BYPASS_SECRET"), false);
      assert.equal(Object.hasOwn(child, "GH_TOKEN"), false);
      seen.push(args[0]);
      if (child.DEPLOYMENT_RECEIPT) return writeFile(child.DEPLOYMENT_RECEIPT, JSON.stringify({ styleMode }));
      if (child.PLAYWRIGHT_JSON_OUTPUT_NAME) {
        const strict = args.includes("tests/e2e/style-enforcement.spec.ts");
        assert.equal(child.DEPLOYMENT_STYLE_POLICY, strict ? "strict" : undefined);
        const skipped = strict && skipStyle;
        const count = strict ? 6 : 1;
        const specs = Array.from({ length: count }, () => ({
          tests: [{ results: [{ status: skipped ? "skipped" : "passed", errors: [] }] }],
        }));
        return writeFile(child.PLAYWRIGHT_JSON_OUTPUT_NAME, JSON.stringify({
          stats: { expected: skipped ? 0 : count, unexpected: 0, flaky: 0, skipped: skipped ? count : 0 },
          suites: [{ specs }],
        }));
      }
    };
    let requests = 0;
    const fetchImpl = async (url, options) => {
      assert.equal(new URL(url).origin, "https://api.vercel.com");
      assert.equal(options.headers.Authorization, `Bearer ${providerToken}`);
      seen.push(requests ? "alias-after" : "alias-before");
      return Response.json(requests++ ? after : aliasBody);
    };
    const runSmoke = () => runDeploymentSmoke({
      target, env: { ...localEnv, VERCEL_DEPLOYMENT_READ_TOKEN: token },
      cwd, transport: "workflow_dispatch", fetchImpl, run,
    });
    const receipt = async () => {
      const directory = path.join(cwd, "output", "deploy-smoke");
      const [observation] = await readdir(directory);
      return JSON.parse(await readFile(path.join(directory, observation, "deployment-smoke.json"), "utf8"));
    };
    return { runSmoke, receipt, seen };
  }
  const stable = await exercise(t, aliasBody);
  const stableReceipt = await stable.runSmoke();
  assert.equal(stableReceipt.outcome, "passed");
  assert.equal(stableReceipt.browserRun, true);
  assert.equal((await stable.receipt()).access, "anonymous");
  assert.deepEqual(stable.seen, [
    "alias-before", "scripts/check-subresource-integrity.mjs", "scripts/check-deployed-documents.mjs",
    "node_modules/@playwright/test/cli.js", "alias-after",
  ]);
  assert.match((await stable.receipt()).documentsSha256, /^[0-9a-f]{64}$/);

  const strict = await exercise(t, aliasBody, providerToken, "strict");
  const strictReceipt = await strict.runSmoke();
  assert.equal(strictReceipt.styleMode, "strict");
  assert.equal(strictReceipt.styleBrowserCases, 6);
  assert.equal(strict.seen.filter((command) => command === "node_modules/@playwright/test/cli.js").length, 2);
  const skippedStyle = await exercise(t, aliasBody, providerToken, "strict", true);
  await assert.rejects(skippedStyle.runSmoke(), /did not execute and pass all strict stylesheet cases/);
  assert.equal((await skippedStyle.receipt()).outcome, "failed");

  const newId = "dpl_other";
  const moved = await exercise(t, {
    ...aliasBody, deploymentId: newId,
    deployment: { id: newId, url: hostname, meta: { githubCommitSha: sha } },
  });
  await assert.rejects(moved.runSmoke(), /assignment changed/);
  assert.equal((await moved.receipt()).outcome, "failed");

  const rolledBack = await exercise(t, { ...aliasBody, updatedAt: 2 });
  await assert.rejects(rolledBack.runSmoke(), /assignment changed/);
  const differentOrigin = await exercise(t, { ...aliasBody, deployment: { ...aliasBody.deployment, url: "other.example" } });
  await assert.rejects(differentOrigin.runSmoke(), /expected immutable deployment/);
  const unavailable = await exercise(t, aliasBody, "");
  await assert.rejects(unavailable.runSmoke(), /authorized Vercel metadata token/);
  assert.deepEqual(unavailable.seen, []);
});
