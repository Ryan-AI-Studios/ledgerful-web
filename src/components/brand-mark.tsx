import Link from "next/link";

/**
 * Header/footer wordmark. Both theme variants are in the DOM; CSS shows only
 * the active one via [data-theme] (next-themes image pattern).
 *
 * Why not React state / MutationObserver:
 * - Pure CSS works before hydration and when client JS is delayed
 * - Avoids dual next/image wrappers that ignored display:none
 * - Avoids defaulting to the dark asset when the FOUC script already set light
 *
 * The header serves a compact, individually cropped wordmark below 900px via
 * <picture>, so the phone mark reads larger without growing the 56px box. The
 * footer keeps the plain full-width 960 banner.
 */
type ThemeName = "dark" | "light";

function WordmarkImage({ theme, footer }: { theme: ThemeName; footer: boolean }) {
  const image = (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- plain img so display:none works */}
      <img
        src={`/brand/banner-${theme}-960.webp`}
        alt=""
        width={960}
        // The banner's real ratio; CSS sets the painted height.
        height={406}
        decoding="async"
        // Both theme variants stay in the DOM and CSS hides one. A hidden
        // loading="lazy" image has no box to intersect, so the browser does
        // not fetch the hidden variant; the shown mark is in view at layout.
        // Without script browsers ignore lazy loading and fetch both. The
        // preload links in layout.tsx request the header file of the system
        // theme early; a saved choice against the system loads its own file
        // after the stylesheets.
        loading="lazy"
        className={`brand-banner-img brand-banner-img--${theme}`}
      />
    </>
  );

  if (footer) return image;

  return (
    <picture>
      <source
        media="(max-width: 900px)"
        srcSet={`/brand/banner-${theme}-compact.webp`}
        type="image/webp"
        width={396}
        height={168}
      />
      {image}
    </picture>
  );
}

export function BrandMark({
  className = "",
  footer = false,
  onClick,
}: {
  className?: string;
  footer?: boolean;
  onClick?: () => void;
}) {
  return (
    <Link
      href="/"
      className={footer ? `footer-brand ${className}`.trim() : `brand-mark ${className}`.trim()}
      aria-label="Ledgerful home"
      onClick={onClick}
    >
      <span className={footer ? "brand-banner brand-banner--footer" : "brand-banner"}>
        <WordmarkImage theme="dark" footer={footer} />
        <WordmarkImage theme="light" footer={footer} />
      </span>
    </Link>
  );
}
