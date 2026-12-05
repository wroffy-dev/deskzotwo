import { notFound } from "next/navigation";
import { isModuleEnabled } from "@/actions/module";
import { reservationSetup } from "@/actions/reservations";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { ReservationSetupScreen } from "@/components/reservations/reservation-setup";
import { workspaceClock } from "@/lib/time/workspace";

/**
 * Tables & pages (src/actions/reservations.ts): the tables, rooms and other things guests reserve, and the pages they
 * reserve them on. `reservations.setup` opens it.
 */
export default async function ReservationSetupPage() {
  if (!(await isModuleEnabled("reservations"))) return <ModuleDisabledNotice moduleKey="reservations" />;
  const [setup, clock] = await Promise.all([reservationSetup(), workspaceClock()]);
  if (!setup) notFound();
  return (
    <div className="animate-fade-rise space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-text">Tables &amp; reservation pages</h1>
        <p className="mt-1 text-sm text-muted">What guests can reserve, and the pages they reserve it on. A page offers only the tables you give it, in its own hours.</p>
      </div>
      <ReservationSetupScreen setup={setup} zone={clock.zone} />
    </div>
  );
}
