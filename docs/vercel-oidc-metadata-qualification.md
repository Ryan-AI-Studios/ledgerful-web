# Vercel website metadata qualification trial

The trial verifies read-only access to the website deployment and alias.
Preview, Production deploy and the current monitor use their existing credentials.

## Proposed trust

Use a Vercel CLI policy on team ryan-bourgoin-s-projects with project
prj_hPZMXiFe9adD6YMuDQRNMIK9KLut as the sole project. Use exact conditions:

| Claim | Value |
| --- | --- |
| Issuer | https://token.actions.githubusercontent.com |
| Audience | https://vercel.com/ryan-bourgoin-s-projects/ledgerful-web/metadata-qualification |
| Subject | repo:Ryan-AI-Studios/ledgerful-web:ref:refs/heads/main |
| Repository | Ryan-AI-Studios/ledgerful-web |
| Repository ID | 1280786427 |
| Repository owner | Ryan-AI-Studios |
| Repository owner ID | 156494218 |
| Ref | refs/heads/main |
| Ref type | branch |
| Event name | workflow_dispatch |
| Workflow ref | Ryan-AI-Studios/ledgerful-web/.github/workflows/vercel-oidc-metadata-qualification.yml@refs/heads/main |
| Workflow SHA | Full protected commit carrying the reviewed workflow |
| Runner environment | github-hosted |

The current GitHub repo subject settings report use_default=true and
use_immutable_subject=false. The probe checks the exact subject and claims,
plus the workflow SHA, run ID and attempt, and requires a protected main ref
and no GitHub Environment. The Vercel token endpoint verifies the assertion
signature and applies the policy. The probe requests one assertion and sends
one official CLI token exchange, explicitly selecting the reviewed policy ID.

The policy uses the Vercel command labels `inspect` and `alias list`.
The provider derived `read:deployment` and `read:team` and returned a single
project ID for the website. Independently inspect the policy before activation.
Only activate it against the exact reviewed protected workflow commit. Require
both project read responses and the sibling denials before qualification.

    vercel oidc-policies list --app vercel-cli --scope ryan-bourgoin-s-projects --json
    vercel oidc-policies inspect pol_58277507-e6c8-45d8-8328-6395da655f23 --scope ryan-bourgoin-s-projects --json

## Verification

The website and dashboard sibling coordinates are pinned to the authenticated
owner-session observations. Reconfirm the current website alias shares the
pinned Production deployment and that the sibling resources still resolve
with the authorized owner credential immediately before the probe. A sibling
404 is evidence of scope only with this independent existence check.

The probe reuses the smoke's deployment and alias readers on the website,
then tries the exact sibling deployment and alias URLs in that same team.
Only 403 or 404 from both known-existing sibling resources counts as denial.
The access token exists only inside the Node process. The workflow measures
the website deployment, website alias, dashboard deployment and dashboard
alias separately. Each observation contains its fixed endpoint name, whether
it matched the expected result, and an HTTP status when one exists. A failure
at one metadata endpoint leaves the other observations available for diagnosis.
Every endpoint must match for the diagnostic to exit successfully. An error in
the GitHub context, claim check or token exchange stops before metadata reads.
The job does not record response bodies, headers, credentials or error text.

Local verification uses stubbed network transport:

    node --test scripts/qualify-vercel-oidc-metadata.test.mjs

The workflow embeds the verified policy, deployment ID, origin and source SHA.
After the independent review and protected main adoption, bind the policy to
that workflow commit, reconfirm the live assignment and dispatch:

    gh workflow run vercel-oidc-metadata-qualification.yml -R Ryan-AI-Studios/ledgerful-web --ref main

Restore the trial policy's inactive workflow SHA after the run. A passing run
establishes compatibility for the two metadata GETs. Verify protected smoke
separately with the monitor's current credentials.
[Official Vercel exchange and scopes](https://vercel.com/docs/cli/oidc)
[Policy CLI reference](https://vercel.com/docs/cli/oidc-policies)
