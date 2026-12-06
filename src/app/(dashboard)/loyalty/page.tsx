import Link from "next/link";
import { isModuleEnabled } from "@/actions/module";
import { loyaltyOverview } from "@/actions/loyalty";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { Card } from "@/components/ui/card";
import { ListHeader } from "@/components/ui/list-header";
import { ToolbarSearch } from "@/components/ui/filter-toolbar";
import { FindLoyaltyCustomer } from "@/components/loyalty/find-customer";

export const metadata = { title: "Loyalty" };

/**
 * Loyalty & offers (Phase 0 C — src/lib/loyalty): customers' points, most first, and the programme's month at a glance.
 * A customer joins when they first earn, or when somebody notes their birthday or who referred them.
 */
export default async function LoyaltyPage({ searchParams }: { searchParams: Promise<{ search?: string }> }) {
  if (!(await isModuleEnabled("loyalty"))) return <ModuleDisabledNotice moduleKey="loyalty" />;
  const { search = "" } = await searchParams;
  const overview = await loyaltyOverview(search);
  if (!overview.ok) return <p className="text-sm text-danger">{overview.error}</p>;
  const { totals, members } = overview.data;
  const n = (v: number) => v.toLocaleString("en-IN");

  return (
    <div className="animate-fade-rise space-y-5">
      <ListHeader title="Loyalty" search={<ToolbarSearch paramName="search" placeholder="Search" label="Customer name or phone" />} />
      <p className="max-w-2xl text-sm text-muted">
        Points are earned when a bill is paid in full and redeemed on a draft invoice, before tax. Coupons and rewards are under{" "}
        <Link className="underline underline-offset-2" href="/loyalty/offers">
          Coupons &amp; rewards
        </Link>
        ; birthday and anniversary offers go out through Automate.
      </p>

      <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-5">
        {[
          ["Members", n(totals.members)],
          ["Points to spend", n(totals.outstanding)],
          ["Earned, 30 days", n(totals.earned30)],
          ["Redeemed, 30 days", n(totals.redeemed30)],
          ["Live coupons & rewards", n(totals.liveOffers)],
        ].map(([label, value]) => (
          <Card key={label} className="px-4 py-3">
            <p className="text-xs text-muted">{label}</p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-text">{value}</p>
          </Card>
        ))}
      </div>

      <FindLoyaltyCustomer />

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-line text-left text-xs text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">Customer</th>
              <th className="px-4 py-2 text-right font-medium">Points</th>
              <th className="px-4 py-2 text-right font-medium">Earned in all</th>
              <th className="px-4 py-2 font-medium">Birthday</th>
              <th className="px-4 py-2 font-medium">Member since</th>
            </tr>
          </thead>
          <tbody>
            {members.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-muted">
                  {search ? "Nobody matches." : "No members yet — a customer joins with their first paid bill."}
                </td>
              </tr>
            )}
            {members.map((m) => (
              <tr key={m.companyId} className="border-b border-line last:border-0 hover:bg-surface-sunken">
                <td className="px-4 py-2">
                  <Link href={`/loyalty/members/${m.companyId}`} className="font-medium text-text hover:underline">
                    {m.name}
                  </Link>
                </td>
                <td className="px-4 py-2 text-right tabular-nums">{n(m.balance)}</td>
                <td className="px-4 py-2 text-right tabular-nums text-muted">{n(m.earned)}</td>
                <td className="px-4 py-2 text-muted">{m.birthday ? m.birthday.slice(5) : "—"}</td>
                <td className="px-4 py-2 text-muted">{m.joined.slice(0, 10)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
