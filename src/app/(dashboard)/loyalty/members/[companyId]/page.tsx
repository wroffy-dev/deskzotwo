import { isModuleEnabled } from "@/actions/module";
import { listLoyaltyOffers, loyaltyMember } from "@/actions/loyalty";
import { viewerHas } from "@/actions/permission";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { MemberDetail } from "@/components/loyalty/member-detail";

export const metadata = { title: "Customer's points" };

/** One customer's points: balance, ledger, codes, birthday and anniversary, and who referred them (Phase 0 C). */
export default async function LoyaltyMemberPage({ params }: { params: Promise<{ companyId: string }> }) {
  if (!(await isModuleEnabled("loyalty"))) return <ModuleDisabledNotice moduleKey="loyalty" />;
  const { companyId } = await params;
  const [view, offers, manage, redeem] = await Promise.all([loyaltyMember(companyId), listLoyaltyOffers(), viewerHas("loyalty.manage"), viewerHas("loyalty.redeem")]);
  if (!view.ok) return <p className="text-sm text-danger">{view.error}</p>;
  const giveable = offers.ok ? offers.data.offers.filter((o) => o.active).map((o) => ({ id: o.id, name: `${o.name} — ${o.summary}` })) : [];
  return <MemberDetail view={view.data} offers={giveable} manage={manage} redeem={redeem} />;
}
