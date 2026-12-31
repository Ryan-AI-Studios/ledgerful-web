import { indexableRoutes } from "../../src/lib/content/routes";

/** Browser e2e coverage list — derived from the single route registry (0097). */
export const publicRoutes = indexableRoutes;

export const primaryNavigation = [
  { href: "/product", label: "Product" },
  { href: "/demo", label: "Demo" },
  { href: "/architecture", label: "How it works" },
  { href: "/docs", label: "Docs" },
  { href: "/editions", label: "Editions" },
  { href: "/trust", label: "Trust" },
] as const;
