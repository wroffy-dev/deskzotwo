import { notFound } from "next/navigation";
import { isModuleEnabled } from "@/actions/module";
import { reservationCovers, reservationDay, reservationList } from "@/actions/reservations";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { ReservationList } from "@/components/reservations/reservation-list";

/** Every reservation, searched and filtered, with the covers for the days it spans (src/actions/reservations.ts). */
export default async function ReservationListPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; status?: string; q?: string; page?: string }> }) {
  if (!(await isModuleEnabled("reservations"))) return <ModuleDisabledNotice moduleKey="reservations" />;
  const sp = await searchParams;
  const [list, today] = await Promise.all([reservationList({ from: sp.from, to: sp.to, status: sp.status, q: sp.q, page: Number(sp.page) || 1 }), reservationDay()]);
  if (!list || !today) notFound();
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const from = sp.from && day.test(sp.from) ? sp.from : today.today;
  const to = sp.to && day.test(sp.to) ? sp.to : from;
  const covers = (await reservationCovers(from, to)) ?? [];
  return (
    <div className="animate-fade-rise space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-text">All reservations</h1>
        <p className="mt-1 text-sm text-muted">Search by guest, phone or reference; narrow by days and status.</p>
      </div>
      <ReservationList list={list} filters={{ from: sp.from ?? "", to: sp.to ?? "", status: sp.status ?? "", q: sp.q ?? "" }} covers={covers} resources={today.resources} zone={today.zone} today={today.today} />
    </div>
  );
}
