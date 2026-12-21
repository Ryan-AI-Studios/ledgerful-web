import { launchTruth } from "@/lib/content/launch-facts";

/**
 * Concise executive summary (1-screen target) for /trust.
 *
 * No new claims — every line restates something already in `trustDataFlows`,
 * `readsLocally` / `writesLocally`, `networkOutbound`, `telemetrySchema`, and
 * the launch-facts telemetry fact. Boundary answer first (default = local).
 *
 * Renders as a single contained card with a 2-col dl-style list; the whole
 * thing fits in roughly one viewport on a 1280×800 desktop and stacks
 * naturally on smaller widths.
 */
export function TrustSummary() {
  const releaseTag = launchTruth.facts.release.tag;
  return (
    <aside className="trust-summary" aria-labelledby="trust-summary-title">
      <p className="trust-summary-kicker">Five-minute executive summary</p>
      <h2 id="trust-summary-title">
        Core analysis and evidence storage run on your machine.
      </h2>
      <dl className="trust-summary-list">
        <div>
          <dt>Default boundary</dt>
          <dd>
            Local-first engine on your machine. Reads git state and project
            structure; writes ledger, reports, and an Ed25519 signing key to
            <code> .ledgerful/</code> and <code>~/.ledgerful/keys/</code>. By
            default, the dashboard daemon binds to loopback and writes its
            generated token to a local file. The browser keeps the session
            bearer token in memory.
          </dd>
        </div>
        <div>
          <dt>What reads / writes / uploads</dt>
          <dd>
            Reads: git history, project files, <code>.ledgerful/state/ledger.db</code>,
            config, and selected model settings. Writes: ledger, reports, and
            signing keys. The running dashboard daemon also writes a token file
            by default. Sync bundles are written only after opt-in using a{" "}
            <code>dir://</code> directory you choose. Model requests,
            opt-in telemetry, and release requests have separate flows in the
            boundary table below.
          </dd>
        </div>
        <div>
          <dt>Opt-in telemetry</dt>
          <dd>
            Excluded from Cargo default features. A <code>usage-metrics</code> build
            sends a fixed aggregate JSON payload (command counts, platform,
            version, features, anonymous ID) to the documented Supabase
            ingest only after <code>ledgerful usage enable</code>. No source,
            paths, diff text, query text, or commit messages.
          </dd>
        </div>
        <div>
          <dt>Model network access</dt>
          <dd>
            Ask, semantic extraction, embedding, and reranking can send
            feature-specific inputs to configured model origins. Set{" "}
            <code>LEDGERFUL_NO_NETWORK=1</code> to disable model requests,
            including loopback. The commit hook drafts intent only with a
            plain HTTP loopback model.
          </dd>
        </div>
        <div>
          <dt>Signing &amp; key storage</dt>
          <dd>
            Ed25519 key pair at <code>~/.ledgerful/keys/private.key</code>{" "}
            (Windows: <code>%USERPROFILE%\.ledgerful\keys\</code>). Each SOC 2-style
            evidence ZIP embeds a manifest hash, an Ed25519 signature, and a
            verifying key for offline tamper verification.
          </dd>
        </div>
        <div>
          <dt>Release verification</dt>
          <dd>
            The {releaseTag} release is publicly available with SHA-256 checksums
            for each binary archive. Supply chain attestation (SBOM, cosign
            signing, SLSA provenance) shipped since v0.1.8 and continues in{" "}
            {releaseTag} — see the supply chain attestation section below. OS code
            signing (Windows Authenticode, macOS notarization) is planned.
            Release checks and updates can request GitHub release metadata
            and assets.
          </dd>
        </div>
        <div>
          <dt>Where evidence export lives</dt>
          <dd>
            The local evidence export (manifest, signed ZIP, sample row
            preview) is published ungated further down this page — no form,
            no signup, no email gate.
          </dd>
        </div>
        <div>
          <dt>Subprocessors</dt>
          <dd>
            Vercel hosts the public marketing site only and does not process
            project data. See the product and public site provider lists below.
          </dd>
        </div>
      </dl>
      <p className="trust-summary-foot">
        See the data-flow and release verification sections below for the
        conditions that apply to each outbound request.
      </p>
    </aside>
  );
}
