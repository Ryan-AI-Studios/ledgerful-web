import type { BreadcrumbList, WithContext } from "schema-dts";

export type Crumb = { name: string; href: string };

/** Docs pages sit one level under the docs index. */
export function docsTrail(name: string, href: string): Crumb[] {
  return [
    { name: "Docs", href: "/docs" },
    { name, href },
  ];
}

export function breadcrumbJsonLd(trail: Crumb[], siteUrl: string): WithContext<BreadcrumbList> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: `${siteUrl}${crumb.href}`,
    })),
  };
}
