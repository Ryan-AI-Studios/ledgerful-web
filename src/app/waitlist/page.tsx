import type { Metadata } from "next";
import Link from "next/link";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { WaitlistForm } from "@/components/waitlist-form";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";

export const metadata: Metadata = {
  title: "Product updates — Ledgerful",
  description: pageDescriptions.waitlist,
  alternates: { canonical: "/waitlist" },
  openGraph: {
    url: "/waitlist",
    images: [homeOgImage],
  },
  twitter: {
    images: [homeOgImage],
  },
};

export default function WaitlistPage() {
  return (
    <PageShell>
      <section className="page-hero compact">
        <p className="hero-kicker">Product updates</p>
        <h1>Get product updates</h1>
        <p>
          Ledgerful is available now. You do not need to sign up to use it.
          Leave your email for product updates and changelog announcements.
          Nothing else.
        </p>
      </section>

      <section className="content-band">
        <WaitlistForm />
      </section>

      <section className="content-band">
        <SectionHeading title="What you are signing up for">
          An email when we ship a notable update or changelog entry. Nothing
          else. Your email is sent to Kit, our email provider, solely to deliver
          product updates and changelog announcements. We do not sell it or use
          it for anything beyond that. Double opt-in means you confirm from your
          inbox before we add you.
        </SectionHeading>
      </section>

      <section className="content-band">
        <p>
          How we handle your email is documented on the{" "}
          <Link href="/trust" className="inline-link">
            trust page
          </Link>
          .
        </p>
      </section>
    </PageShell>
  );
}
