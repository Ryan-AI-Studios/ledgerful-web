import type { Metadata } from "next";
import Link from "next/link";
import { PageShell } from "@/components/page-shell";

export const metadata: Metadata = {
  title: "Page not found",
  description: "This address has no page on the Ledgerful website.",
};

export default function NotFound() {
  return (
    <PageShell>
      <section className="page-hero compact">
        <p className="hero-kicker">Page not found</p>
        <h1>This page does not exist.</h1>
        <p>
          The address may be mistyped, or the page has moved. The docs list
          every guide.
        </p>
        <Link className="button-primary" href="/docs">
          Back to docs
        </Link>
      </section>
    </PageShell>
  );
}
