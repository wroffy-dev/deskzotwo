import type { Metadata } from "next";
import { reservationTimes } from "@/actions/reservations-public";
import { Card } from "@/components/ui/card";
import { ReserveWidget } from "@/components/reservations/reserve-widget";

/**
 * A reservation page (src/lib/reservations), at /reserve/<slug> on the workspace's address: the tables (or rooms) free
 * for a party, and reserving one. Its address is a name chosen to be shared, not a secret, so it may be found.
 *
 * `?embed=1`: inside a website's frame (session D's booking block) — no card around it, and the page told its height and
 * when it is made. `?party=4`: how many, to start with. `?date=2026-12-12`: the day to open on, when it has times.
 * `?nights=2`: for rooms, how many nights.
 */

export const dynamic = "force-dynamic";

const number = (v: string | undefined) => (v && /^\d{1,3}$/.test(v) ? Number(v) : undefined);

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const page = await reservationTimes(slug);
  return { title: page ? (page.ourName ? `${page.title} — ${page.ourName}` : page.title) : "Not available" };
}

export default async function ReservationPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ embed?: string; party?: string; date?: string; nights?: string }>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const page = await reservationTimes(slug, number(query?.party), number(query?.nights));
  if (!page) {
    return (
      <Card className="mx-auto max-w-lg px-6 py-12 text-center">
        <h1 className="text-lg font-semibold text-text">This page isn&apos;t taking reservations</h1>
        <p className="mt-2 text-sm text-muted">It may have been switched off. Call us to book.</p>
      </Card>
    );
  }
  const day = query?.date && /^\d{4}-\d{2}-\d{2}$/.test(query.date) ? query.date : undefined;
  return <ReserveWidget key={`${page.party}:${page.nights}`} initial={page} embedded={query?.embed === "1"} prefill={{ day }} />;
}
