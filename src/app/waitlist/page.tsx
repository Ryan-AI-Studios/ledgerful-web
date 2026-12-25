import type { Metadata } from "next";
import Link from "next/link";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { WaitlistForm } from "@/components/waitlist-form";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";

export const metadata: Metadata = {
  title: "Product updates",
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
          You don&apos;t need to sign up to use Ledgerful. Leave your email if
          you want to hear about notable releases and changelog entries. We send
          nothing else.
        </p>
      </section>

      <section className="content-band">
        <WaitlistForm />
      </section>

      <section className="content-band">
        <SectionHeading title="What happens to your email">
          We send it to Kit, our email provider, only to deliver those messages.
          We do not sell it or use it for anything else. The{" "}
          <Link href="/docs/security#subprocessors" className="inline-link">
            security page
          </Link>{" "}
          lists the providers this site uses.
        </SectionHeading>
      </section>
    </PageShell>
  );
}
