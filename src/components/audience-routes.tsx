import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

// Real navigation paths, not invented personas or quotes. Each row states
// what that reader will find and where. The teams row also carries the
// editions, Beta, and planned availability sentence.
const routes: Array<{
  id?: string;
  role: string;
  body: ReactNode;
  href: string;
  cta: string;
}> = [
  {
    role: "Developer",
    body: "Install the CLI and run a scan against a real repository on your own machine.",
    href: "/install",
    cta: "Go to install steps",
  },
  {
    id: "capabilities",
    role: "Teams",
    body: (
      <>
        Use the{" "}
        <Link href="/docs/github-action" className="inline-link">
          GitHub Action
        </Link>{" "}
        and{" "}
        <Link href="/docs/policy-check" className="inline-link">
          policy checks
        </Link>{" "}
        in CI. Compare{" "}
        <Link href="/editions#commercial-license" className="inline-link">
          editions and commercial licensing
        </Link>
        : team sync is Beta and hosted features are planned.
      </>
    ),
    href: "/editions",
    cta: "Compare editions",
  },
  {
    role: "Engineering manager",
    body: "Compare available, beta, and planned editions before committing a team to one.",
    href: "/editions",
    cta: "See editions",
  },
  {
    role: "Security or compliance reviewer",
    body: "Read the trust posture: what runs locally, what is opt-in, and what evidence exports contain.",
    href: "/trust",
    cta: "Read the trust page",
  },
];

export function AudienceRoutes() {
  return (
    <div className="audience-routes" aria-label="Where to start by role">
      {routes.map((route) => (
        <article className="audience-row" id={route.id} key={route.role}>
          <div>
            <h3>{route.role}</h3>
            <p>{route.body}</p>
          </div>
          <Link className="next-action" href={route.href}>
            {route.cta}
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </article>
      ))}
    </div>
  );
}
