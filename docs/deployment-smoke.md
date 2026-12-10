# Deployment smoke and the automation bypass

`deploy-smoke.yml` proves a deployed build at runtime. It is dispatched manually from
`main` and takes either the immutable deployment or the public alias:

```bash
gh workflow run deploy-smoke.yml --ref main \
  -f target=immutable \
  -f vercel_deployment_id=dpl_... \
  -f immutable_origin=https://ledgerful-...vercel.app \
  -f source_sha=<40-hex> \
  -f deployment_environment=production
```

```bash
gh workflow run deploy-smoke.yml --ref main \
  -f target=public-alias \
  -f vercel_deployment_id=dpl_... \
  -f immutable_origin=https://ledgerful-...vercel.app \
  -f source_sha=<40-hex> \
  -f deployment_environment=production
```

The run resolves the deployment, fetches the retained `deployment-manifest-<dpl_>` artifact,
verifies the archive, then runs the deployed HTTP and Chromium checks. A `deployment_status`
event is not a supported trigger for CLI prebuilt deployments; dispatch is.

## Environment: `vercel-web`

Both deploy workflows use the protected GitHub environment `vercel-web`:

| Name | Kind | Used for |
|---|---|---|
| `VERCEL_TOKEN` | secret | `vercel pull` / `vercel build` (prebuilt), deploy, provider reads |
| `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | variables | project coordinates, asserted by the workflows |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | secret | the immutable probe of a protected deployment |

## Bypass policy

The bypass is a credential, so it is scoped three ways:

1. **Target.** `deploy-smoke.yml` passes the secret only when `target == 'immutable'`. The
   public alias is always probed anonymously, so a production protection misconfiguration
   cannot be masked.
2. **Trigger.** For Production the secret is released only on a manual dispatch
   (`workflow_dispatch`) from `refs/heads/main`. Preview immutable probes keep their existing
   path.
3. **Origin.** The integrity and deployed-document checks share a client that sends the header
   only to `DEPLOYMENT_IMMUTABLE_ORIGIN` and stops at redirects. The Playwright fixture requires
   the same verified origin. It makes each protected request via `route.fetch()` with redirects
   disabled, then supplies the response to the browser. For an intentional protected redirect,
   verify the status and canonical location first, then open the canonical route directly.
   [Playwright request routing](https://playwright.dev/docs/api/class-page#page-route)

The deployment request layer rejects a smoke run that supplies the secret for a disallowed target.

## Incident response and spend controls

For a targeted attack on the public site, a Vercel project member can open the project's **Firewall** overview, choose **⋯ → Enable Attack Mode**, and select a duration. Visitors and unrecognized automated clients may receive a challenge, including public smoke checks. Disable the mode from the same menu or let it expire when the incident ends, then rerun the public smoke checks. [Attack Mode](https://vercel.com/docs/vercel-firewall/attack-mode)

On an eligible Pro or Enterprise Flexible Commitment plan, a team owner or member with the Billing role can select a project budget under team **Settings → Billing → Spend Management**. Budgets send alerts by default. The optional **Pause production** action makes the site unavailable until it is resumed. Vercel checks spend periodically, so usage can exceed the budget before the pause takes effect. [Spend Management](https://vercel.com/docs/spend-management)

## Configuring the bypass secret

Vercel (Member role or above): project → **Settings → Deployment Protection → Protection Bypass
for Automation → Create**, label it, copy the value. Vercel also exposes one bypass to builds as
the `VERCEL_AUTOMATION_BYPASS_SECRET` system environment variable; that is for the app's own
build-time use, not for this repository's workflows.

GitHub: repository → **Settings → Environments → `vercel-web` → Add secret**, name
`VERCEL_AUTOMATION_BYPASS_SECRET`, paste the value. Do not commit it or paste it into a receipt.

Rotating or revoking the secret invalidates every existing deployment that received the old value
as a build environment variable; redeploy if the application itself depends on it.
