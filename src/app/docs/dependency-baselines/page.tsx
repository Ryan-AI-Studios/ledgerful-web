import type { Metadata } from "next";
import Link from "next/link";
import { StatusPill } from "@/components/status-pill";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { homeOgImage } from "@/lib/content/navigation";
import { WindowBar } from "@/components/window-bar";

const description = "Compare dependency baselines, inspect architecture boundaries and cycles, and check the scope of the local index before merging.";

export const metadata: Metadata = {
  title: "Dependency baselines and architecture checks",
  description,
  alternates: { canonical: "/docs/dependency-baselines" },
  openGraph: { description, url: "/docs/dependency-baselines", images: [homeOgImage] },
  twitter: { images: [homeOgImage.url] },
};

export default function DependencyBaselinesPage() {
  return (
    <PageShell>
      <section className="page-hero compact">
        <Breadcrumbs name="Dependency baselines and architecture checks" href="/docs/dependency-baselines" />
        <h1>Review dependency changes before merging.</h1>
        <StatusPill maturity="available" deployment="runs-locally" />
        <p>Save the observed dependency graph before an edit, then compare the updated graph and inspect configured boundaries and cycles.</p>
      </section>

      <section className="content-band">
        <SectionHeading title="Start from an indexed baseline">
          Use a standalone Git checkout with conventional project-local state.
          On the clean pre-edit commit, refresh the index and inspect coverage
          before creating a named baseline.
        </SectionHeading>
        <div className="web-code-frame" role="region" aria-label="Baseline setup commands" tabIndex={0}>
          <WindowBar />
          <pre className="web-code-surface"><code>{`ledgerful index --full
ledgerful index --check --dependency-evidence --json
ledgerful baseline create before-edit --json`}</code></pre>
        </div>
        <p className="doc-caption">
          The dependency-evidence check reads a bounded snapshot of the stored
          index. Inspect its readiness and coverage before relying on the
          observed calls. It leaves unobserved, ambiguous and unresolved
          relationships outside the demonstrated graph.
        </p>
      </section>

      <section className="content-band">
        <SectionHeading title="Check the actual edit">
          Put your component assignments and boundary rules in{" "}
          <code>.ledgerful/architecture.toml</code>. This example forbids a
          resolved cross-file call from core to UI.
        </SectionHeading>
        <div className="web-code-frame" role="region" aria-label="Architecture configuration example" tabIndex={0}>
          <WindowBar />
          <pre className="web-code-surface"><code>{`schema_version = 1

[[components]]
name = "core"
paths = ["src/core/**"]

[[components]]
name = "ui"
paths = ["src/ui/**"]

[[rules]]
id = "core-to-ui"
effect = "forbid"
from = "core"
to = "ui"`}</code></pre>
        </div>
        <p className="doc-caption">
          After making and committing the change, refresh and compare the same scope.
          For a complete worked example from edit to signed record, see{" "}
          <Link href="/docs/change-review" className="inline-link">
            review one change
          </Link>.
        </p>
        <div className="web-code-frame" role="region" aria-label="Commands to compare the edited repository" tabIndex={0}>
          <WindowBar />
          <pre className="web-code-surface"><code>{`ledgerful index --full
ledgerful baseline compare before-edit --json
ledgerful architecture check --baseline before-edit --json`}</code></pre>
        </div>
        <p className="doc-caption">
          Inspect the comparison status and regression field and the
          architecture boundary and cycle findings. A zero exit without a
          failure flag means the command completed. An incomparable or
          unavailable result needs investigation. Cycle checks cover
          observed, resolved calls among uniquely assigned components.
        </p>
      </section>

      <section className="content-band">
        <SectionHeading title="Estimate a proposed call">
          Before making the edit, use <code>architecture propose</code> to
          model one additional directional cross-file call between existing
          files in distinct components. Replace the sample paths and{" "}
          <code>HEAD_SHA</code> with your paths and full indexed commit SHA.
        </SectionHeading>
        <div className="web-code-frame" role="region" aria-label="Dependency proposal commands" tabIndex={0}>
          <WindowBar />
          <pre className="web-code-surface"><code>{`ledgerful architecture propose --from src/core/a.rs --to src/ui/b.rs --kind fileCall --head HEAD_SHA --json
ledgerful architecture propose --from src/core/a.rs --to src/ui/b.rs --kind fileCall --head HEAD_SHA --context RETURNED_TOKEN --json`}</code></pre>
        </div>
        <p className="doc-caption">
          Use the token returned in <code>observedContext</code> with identical
          inputs. Start again if the context changed. The result is advisory
          and reports permission as unknown. Commit and index the actual
          edit, then check it before merging. The{" "}
          <Link href="/docs/coding-agents" className="inline-link">
            coding agents guide
          </Link>{" "}
          shows a recorded <code>architecture_propose</code> call against a boundary rule and the
          check that follows the edit.
        </p>
        <div className="doc-nav">
          <Link href="/docs/cli">← CLI guide</Link>
          <Link href="/docs/dashboard#change-evidence">Dashboard Change Evidence walkthrough →</Link>
        </div>
      </section>
    </PageShell>
  );
}
