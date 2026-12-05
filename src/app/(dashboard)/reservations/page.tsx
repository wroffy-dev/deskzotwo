import Link from "next/link";
import { notFound } from "next/navigation";
import { ListChecks, SlidersHorizontal } from "lucide-react";
import { isModuleEnabled } from "@/actions/module";
import { reservationDay } from "@/actions/reservations";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { ReservationDayView } from "@/components/reservations/reservation-day";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

/**
 * Reservations (src/lib/reservations): the desk's day — tables and rooms, who is booked where, the waitlist and the
 * covers. The "reservations" module, installed from Settings › Marketplace; `reservations.view` opens it.
 */
export default async function ReservationsPage({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  if (!(await isModuleEnabled("reservations"))) return <ModuleDisabledNotice moduleKey="reservations" />;
  const { day } = await searchParams;
  const data = await reservationDay(day);
  if (data === null) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted">This workspace is still being updated. Come back in a few minutes.</CardContent>
      </Card>
    );
  }
  if (!data) notFound();
  return (
    <div className="animate-fade-rise space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-text">Reservations</h1>
          <p className="mt-1 text-sm text-muted">Who is coming, to which table, and when. Click an empty part of a table&apos;s row to book it.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/reservations/list">
            <Button variant="secondary">
              <ListChecks className="mr-1.5 h-3.5 w-3.5" />
              All reservations
            </Button>
          </Link>
          {data.canSetup && (
            <Link href="/reservations/setup">
              <Button variant="secondary">
                <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" />
                Tables &amp; pages
              </Button>
            </Link>
          )}
        </div>
      </div>
      <ReservationDayView data={data} />
    </div>
  );
}
