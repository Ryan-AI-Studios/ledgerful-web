import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { StatusPill } from "@/components/status-pill";
import { WindowBar } from "@/components/window-bar";
import { ScrollableTable } from "@/components/scrollable-table";
import {
  policyCheckBaseBranchConstraint,
  policyCheckHonestLimit,
  policyCiPermissions,
  policyCiWorkflowYaml,
  policyJsonExample,
  policyRules,
  policyTomlCiSafe,
  policyTomlFull,
} from "@/lib/content/policy-check";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";
import { launchTruth } from "@/lib/content/launch-facts";

export const metadata: Metadata = {
  title: "Policy check for CI",
  description: pageDescriptions.docsPolicyCheck,
  alternates: { canonical: "/docs/policy-check" },
  openGraph: { url: "/docs/policy-check", images: [homeOgImage] },
  twitter: { images: [homeOgImage.url] },
};

export default function DocsPolicyCheckPage() {
  return (
    <PageShell>
      <section className="page-hero compact">
        <Breadcrumbs name="Policy check for CI" href="/docs/policy-check" />
        <h1>Gate merges on declared policy.</h1>
        <StatusPill maturity="available" deployment="runs-locally" />
        <p>
          <code>ledgerful policy check</code> evaluates a flat, named rule set
          against PR, diff and ledger state. In enforce mode it exits nonzero on a
          violation; in observe mode it reports the violation and exits 0. It
          is deterministic and runs offline.
        </p>
      </section>

      <section className="content-band" id="honest-limit">
        <SectionHeading title="What it does not prove" />
        <div className="disclosure-notice">
          <p>{policyCheckHonestLimit}</p>
        </div>
      </section>

      <section className="content-band" id="availability">
        <SectionHeading title="Availability" />
        <div className="disclosure-notice">
          <p>
            Prebuilt {launchTruth.facts.release.tag} release binaries include{" "}
            <code>ledgerful policy check</code>. Older releases may not, so
            check with <code>ledgerful policy check --help</code>. To build from
            source instead, follow the{" "}
            <Link href="/docs/cli#cargo-source" className="inline-link">
              Cargo source-build steps
            </Link>
            .
          </p>
        </div>
      </section>

      <section className="content-band" id="base-branch">
        <SectionHeading title="Base-branch policy constraint">
          Read this before wiring CI.
        </SectionHeading>
        <div className="disclosure-notice">
          <p>
            <strong>Base-branch rule:</strong> {policyCheckBaseBranchConstraint}
          </p>
          <p className="u-space-top-12">
            When you run{" "}
            <code>ledgerful policy check --pr origin/main...HEAD</code>,
            Ledgerful loads <code>.ledgerful/policy.toml</code> via{" "}
            <code>git show &lt;base_ref&gt;:.ledgerful/policy.toml</code>. A
            policy change only takes effect after it is merged to the base
            branch. To pin an org-level file instead, pass{" "}
            <code>--policy /path/to/org-policy.toml</code> (trusted path).
          </p>
        </div>
      </section>

      <section className="content-band" id="invocation">
        <SectionHeading title="Invocation">
          Human report by default; machine JSON for CI wrappers.
        </SectionHeading>
        <div className="terminal-window">
          <div className="terminal-bar">
            <span />
            <span />
            <span />
          </div>
          <pre>
            <code>
              {`ledgerful policy check
ledgerful policy check --pr origin/main...HEAD
ledgerful policy check --pr origin/main...HEAD --fail-on high
ledgerful policy check --policy .ledgerful/policy.toml
ledgerful policy check --pr origin/main...HEAD --format json`}
            </code>
          </pre>
        </div>
        <ScrollableTable
          label="policy check flags, horizontally scrollable"
          variant="wrapper"
          spacing="u-space-top-20"
        >
          <table className="trust-table" aria-label="policy check flags">
            <thead>
              <tr>
                <th scope="col">Flag</th>
                <th scope="col">Description</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">
                  <code>--pr &lt;range&gt;</code>
                </th>
                <td>
                  PR-style range (<code>base...head</code>, <code>base..head</code>
                  , or bare <code>base</code>). Evaluates the{" "}
                  <strong>committed range</strong> only.
                </td>
              </tr>
              <tr>
                <th scope="row">
                  <code>--fail-on &lt;level&gt;</code>
                </th>
                <td>
                  Override config <code>rules.fail_on</code> for this run:{" "}
                  <code>off</code> | <code>low</code> | <code>medium</code> |{" "}
                  <code>high</code>.
                </td>
              </tr>
              <tr>
                <th scope="row">
                  <code>--policy &lt;path&gt;</code>
                </th>
                <td>
                  Trusted policy file (org/CI). Skips base-branch and
                  working-tree resolution.
                </td>
              </tr>
              <tr>
                <th scope="row">
                  <code>--format json|text</code>
                </th>
                <td>
                  Machine contract (<code>json</code>) or human report (
                  <code>text</code>, default).
                </td>
              </tr>
            </tbody>
          </table>
        </ScrollableTable>
      </section>

      <section className="content-band" id="evaluation-target">
        <SectionHeading title="Evaluation target">
          Local mode predicts CI for committed content and still catches
          pending work before push.
        </SectionHeading>
        <ScrollableTable
          label="policy evaluation targets, horizontally scrollable"
          variant="wrapper"
        >
          <table className="trust-table" aria-label="policy evaluation targets">
            <thead>
              <tr>
                <th scope="col">Mode</th>
                <th scope="col">What is inspected</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">
                  <code className="web-nowrap">--pr</code>
                </th>
                <td>
                  Committed range only: risk from the PR diff, committed ledger
                  signatures and bound verification runs when a ledger database
                  is supplied. Does not inspect pending DB transactions or the
                  sidecar.
                </td>
              </tr>
              <tr>
                <th scope="row">Local / default</th>
                <td>
                  Pending ledger txs, the <code>pending_hook_tx</code> sidecar,
                  and working-tree risk when evaluable.
                </td>
              </tr>
            </tbody>
          </table>
        </ScrollableTable>
        <div className="disclosure-notice u-space-top-20">
          <p>
            <strong>Git-only vs ledger-backed:</strong>{" "}
            <code className="web-nowrap">.ledgerful/</code> is gitignored (state stays local). Force-add{" "}
            <code>policy.toml</code> for CI. Clean runners have no{" "}
            <code>ledger.db</code> unless your pipeline presents one. Use
            CI-safe rules (git-evaluable only) on the base branch unless you
            restore a ledger artifact.
          </p>
        </div>
      </section>

      <section className="content-band" id="rules">
        <SectionHeading title="Built-in rules">
          Named, parameterized rules in a flat TOML config. No expression-language
          DSL.
        </SectionHeading>
        <ScrollableTable
          label="built-in policy rules, horizontally scrollable"
          variant="wrapper"
        >
          <table className="trust-table" aria-label="built-in policy rules">
            <thead>
              <tr>
                <th scope="col">Rule id</th>
                <th scope="col">Default in local mode</th>
                <th scope="col">Behavior</th>
              </tr>
            </thead>
            <tbody>
              {policyRules.map((rule) => (
                <tr key={rule.id}>
                  <th scope="row">
                    <code>{rule.id}</code>
                  </th>
                  <td>{rule.defaultLocal}</td>
                  <td>{rule.behavior}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollableTable>
      </section>

      <section className="content-band" id="config">
        <SectionHeading title="Config examples">
          Flat <code>.ledgerful/policy.toml</code>. Force-add it so the base
          branch can serve it via <code>git show</code>.
        </SectionHeading>
        <h3
          className="web-section-heading-compact"
        >
          CI-safe (recommended base branch)
        </h3>
        <div className="web-code-frame" role="region" aria-label="CI-safe policy.toml example" tabIndex={0}>
          <WindowBar />
          <pre className="web-code-surface">
            <code>{policyTomlCiSafe}</code>
          </pre>
        </div>
        <h3
          className="web-section-heading-compact"
        >
          Full local / ledger-backed
        </h3>
        <div className="web-code-frame" role="region" aria-label="Full local policy.toml example" tabIndex={0}>
          <WindowBar />
          <pre className="web-code-surface">
            <code>{policyTomlFull}</code>
          </pre>
        </div>
        <div className="disclosure-notice u-space-top-20">
          <p>
            <strong>Presets:</strong> <code>observe</code> evaluates and warns
            but always exits 0. <code>enforce</code> blocks (nonzero exit) on
            violations. The presets replace <code>gate.mode</code> (observe /
            enforce) without a breaking change. Changing mode still writes a
            signed MAINTENANCE ledger entry. Policy and mode are not part of the
            Ed25519 signing basis.
          </p>
        </div>
      </section>

      <section className="content-band" id="json-contract">
        <SectionHeading title="JSON machine contract">
          <code>--format json</code> is the machine contract for CI wrappers
          (including the GitHub Action surface). Versioned; camelCase.
        </SectionHeading>
        <div className="terminal-window">
          <div className="terminal-bar">
            <span />
            <span />
            <span />
          </div>
          <pre className="terminal-output" role="region" aria-label="policy check JSON output" tabIndex={0}>
            <code>{policyJsonExample}</code>
          </pre>
        </div>
        <p className="doc-caption">
          Output captured from Ledgerful 0.2.27 for{" "}
          <code>ledgerful policy check --pr origin/main...HEAD --format json</code>.
          The list in <code>evaluation.rules</code> is cut.
        </p>
        <p className="web-note-muted-top-16">
          Per violation: <code>ruleId</code>, <code>file</code>,{" "}
          <code>line</code>, <code>message</code>, <code>severity</code>.{" "}
          <code>passed</code> is true only when there are zero violations.{" "}
          <code>status</code> is the result. <code>evaluation</code> holds the
          rule counts and the list of rules.
          Optional <code>notes</code> is omitted when empty.
        </p>
      </section>

      <section className="content-band" id="ci">
        <SectionHeading title="CI usage and permissions">
          Pairs with the GitHub Action surface: <code>policy check</code> only
          evaluates and exits; posting comments or check-runs stays in the Action
          wrapper.
        </SectionHeading>
        <ScrollableTable
          label="CI permissions for policy check, horizontally scrollable"
          variant="wrapper"
          spacing="u-space-bottom-24"
        >
          <table className="trust-table" aria-label="CI permissions for policy check">
            <thead>
              <tr>
                <th scope="col">Permission</th>
                <th scope="col">Why</th>
              </tr>
            </thead>
            <tbody>
              {policyCiPermissions.map((row) => (
                <tr key={row.permission}>
                  <th scope="row">
                    <code>{row.permission}</code>
                  </th>
                  <td>{row.why}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollableTable>
        <p className="doc-caption">
          Replace <code>VERSION</code> in the example with the Rust version referenced in{" "}
          <Link href="/docs/cli#cargo-source" className="inline-link">
            the source-build guide
          </Link>
          .
        </p>
        <div className="web-code-frame" role="region" aria-label="CI workflow example" tabIndex={0}>
          <WindowBar />
          <pre className="web-code-surface">
            <code>{policyCiWorkflowYaml}</code>
          </pre>
        </div>
        <div className="disclosure-notice u-space-top-20">
          <ul className="web-notice-bullet-list">
            <li>
              Prefer a committed base-branch <code>policy.toml</code> with{" "}
              <code>preset = &quot;enforce&quot;</code> and CI-safe rules. If
              the base has no policy file, <code className="web-nowrap">--pr</code> synthesizes the
              same CI-safe enforce defaults (
              <code>policySource: &quot;synthesized&quot;</code>).
            </li>
            <li>
              <code>fetch-depth: 0</code> (or an explicit fetch of the base ref)
              is required so <code>git show</code> can resolve the base policy.
            </li>
            <li>
              To enforce ledger-backed rules in CI, present a ledger artifact
              and enable those rules on the base branch.
            </li>
          </ul>
        </div>
        <p className="u-space-top-20">
          Related:{" "}
          <Link href="/docs/github-action" className="inline-link">
            GitHub Action docs
          </Link>{" "}
          and the{" "}
          <Link href="/trust#policy-as-code" className="inline-link">
            Trust policy-as-code summary
          </Link>
          .
        </p>
      </section>
    </PageShell>
  );
}
