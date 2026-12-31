import Link from "next/link";
import { breadcrumbJsonLd, docsTrail, type Crumb } from "@/lib/breadcrumbs";
import { siteUrl } from "@/lib/content/navigation";

/** Visible trail for a page, under Docs unless it gives its own, with the matching BreadcrumbList data. */
export function Breadcrumbs({ name, href, trail = docsTrail(name, href) }: { name: string; href: string; trail?: Crumb[] }) {
  return (
    <>
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <ol>
          {trail.map((crumb, index) => (
            <li key={crumb.href}>
              {index < trail.length - 1 ? (
                <Link className="inline-link" href={crumb.href}>
                  {crumb.name}
                </Link>
              ) : (
                <span aria-current="page">{crumb.name}</span>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(breadcrumbJsonLd(trail, siteUrl)).replace(/</g, "\\u003c"),
        }}
      />
    </>
  );
}
