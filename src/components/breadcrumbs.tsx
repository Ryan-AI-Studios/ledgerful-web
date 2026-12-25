import Link from "next/link";
import { breadcrumbJsonLd, docsTrail } from "@/lib/breadcrumbs";
import { siteUrl } from "@/lib/content/navigation";

/** Visible trail for a /docs/* page, with the matching BreadcrumbList data. */
export function Breadcrumbs({ name, href }: { name: string; href: string }) {
  const trail = docsTrail(name, href);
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
      {/* JSON-LD is a non-executable script type, so the CSP hashes are unaffected. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(breadcrumbJsonLd(trail, siteUrl)),
        }}
      />
    </>
  );
}
