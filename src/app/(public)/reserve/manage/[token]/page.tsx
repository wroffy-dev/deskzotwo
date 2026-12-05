import type { Metadata } from "next";
import { myReservation } from "@/actions/reservations-public";
import { Card } from "@/components/ui/card";
import { ManageReservation } from "@/components/reservations/manage-reservation";

/**
 * The guest's own link to their reservation (src/lib/reservations/manage.ts): see it, move it, change how many are
 * coming, cancel it, pay the deposit. The address is the secret, so it is never indexed and never listed.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Your reservation", robots: { index: false, follow: false } };

export default async function ManageReservationPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams?: Promise<{ cancel?: string }> }) {
  const [{ token }, query] = await Promise.all([params, searchParams]);
  const reservation = await myReservation(token);
  if (!reservation) {
    return (
      <Card className="mx-auto max-w-lg px-6 py-12 text-center">
        <h1 className="text-lg font-semibold text-text">This link doesn&apos;t open a reservation</h1>
        <p className="mt-2 text-sm text-muted">Check it against the message we sent, or call us to change your booking.</p>
      </Card>
    );
  }
  return <ManageReservation token={token} reservation={reservation} start={query?.cancel === "1" ? "cancel" : null} />;
}
