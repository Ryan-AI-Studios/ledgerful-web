export function ConceptIllustration() {
  return (
    <figure className="concept-figure">
      <picture>
        <source srcSet="/illustrations/change-reach.avif" type="image/avif" />
        <source srcSet="/illustrations/change-reach.webp" type="image/webp" />
        <img
          loading="lazy"
          decoding="async"
          className="concept-figure-media"
          src="/illustrations/change-reach.webp"
          alt="Abstract illustration of rounded blocks on a dark background. One larger outlined block has faint rings spreading toward the blocks around it."
          width={1400}
          height={700}
        />
      </picture>
      <figcaption className="concept-figure-caption">
        <strong>Conceptual illustration, not Ledgerful output.</strong> A change in one module can reach other modules.
      </figcaption>
    </figure>
  );
}
