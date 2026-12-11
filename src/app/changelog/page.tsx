import type { Metadata } from "next";
import { CalendarClock } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { LaunchPill } from "@/components/launch-pill";
import { changelogEntries } from "@/lib/content/changelog";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";

export const metadata: Metadata = {
  title: { absolute: "Changelog — Ledgerful release and surface milestones" },
  description: pageDescriptions.changelog,
  alternates: {
    canonical: "/changelog",
    types: {
      "application/atom+xml": "/changelog/feed.xml",
    },
  },
  openGraph: {
    url: "/changelog",
    images: [homeOgImage],
  },
  twitter: {
    images: [homeOgImage.url],
  },
};

export default function ChangelogPage() {
  return (
    <PageShell>
      <section className="page-hero compact">
        <p className="hero-kicker">Milestones</p>
        <h1>Public, local, dashboard, and hosted work are tracked separately.</h1>
        <p>
          This changelog follows public site and product surface milestones.
          For shipped CLI and dashboard changes, read the{" "}
          <a href="https://github.com/Ryan-AI-Studios/Ledgerful/releases" className="inline-link">
            engine release notes
          </a>.
        </p>
      </section>
      <section className="content-band">
        <SectionHeading title="Current entries" />
        <div className="timeline">
          {changelogEntries.map((entry) => (
            <article key={entry.slug} id={entry.slug}>
              <CalendarClock size={22} aria-hidden="true" />
              <div>
                <div className="timeline-meta">
                  <span>{entry.date}</span>
                  <span>{entry.area}</span>
                  <LaunchPill status={entry.state} />
                </div>
                <h3>{entry.title}</h3>
                <p>{entry.details}</p>
              </div>
            </article>
          ))}
        </div>
      </section>
    </PageShell>
  );
}
