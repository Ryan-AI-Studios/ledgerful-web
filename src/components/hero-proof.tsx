import { ArtifactPreview } from "./artifact-preview";
import { captureDashboardUrl, captureDate, captureTag } from "./captured-evidence";

export function HeroProof() {
  return (
    <div className="hero-proof" aria-label="Invoice fixture verification and Change Evidence">
      <div className="hero-proof-action">
        <ArtifactPreview id="verificationPlan" />
      </div>
      <div className="hero-proof-receipt">
        <figure className="evidence-frame">
          <picture>
            <source srcSet="/product/dashboard-risk-summary.avif" type="image/avif" />
            <source srcSet="/product/dashboard-risk-summary.webp" type="image/webp" />
            <img
              loading="lazy"
              decoding="async"
              className="evidence-frame-media"
              src="/product/dashboard-risk-summary.webp"
              alt="Ledgerful Changes page with the selected invoice revision, its first-parent comparison, and separate dry-run and executed attempts"
              width={1440}
              height={2640}
            />
          </picture>
          <figcaption className="evidence-frame-meta">
            <span className="evidence-frame-caption">
              {captureTag} dashboard · Synthetic invoice fixture · {captureDate}
            </span>
            <span className="evidence-frame-url">{captureDashboardUrl}</span>
          </figcaption>
        </figure>
      </div>
    </div>
  );
}
