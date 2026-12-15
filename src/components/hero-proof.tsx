import { ArtifactPreview } from "./artifact-preview";
import { captureDashboardUrl, captureDate, captureTag } from "./captured-evidence";

export function HeroProof() {
  return (
    <div className="hero-proof" aria-label="Synthetic invoice-service example change impact scan and dashboard receipt">
      <div className="hero-proof-action">
        <ArtifactPreview id="scanImpact" />
      </div>
      <div className="hero-proof-receipt">
        <figure className="evidence-frame">
          <picture>
            <source srcSet="/product/dashboard-hotspots.avif" type="image/avif" />
            <source srcSet="/product/dashboard-hotspots.webp" type="image/webp" />
            <img
              loading="lazy"
              decoding="async"
              className="evidence-frame-media"
              src="/product/dashboard-hotspots.webp"
              alt="Ledgerful local dashboard Hotspots page with file risk badges for the synthetic invoice-service example"
              width={1440}
              height={900}
            />
          </picture>
          <figcaption className="evidence-frame-meta">
            <span className="evidence-frame-caption">
              {captureTag} dashboard · synthetic invoice-service example · {captureDate}
            </span>
            <span className="evidence-frame-url">{captureDashboardUrl}</span>
          </figcaption>
        </figure>
      </div>
    </div>
  );
}
