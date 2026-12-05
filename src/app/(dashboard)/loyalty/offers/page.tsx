import { isModuleEnabled } from "@/actions/module";
import { listLoyaltyOffers } from "@/actions/loyalty";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { OffersManager } from "@/components/loyalty/offers-manager";

export const metadata = { title: "Coupons & rewards" };

/** Coupons quoted at the counter and rewards bought with points, with their dates and limits (Phase 0 C). */
export default async function LoyaltyOffersPage() {
  if (!(await isModuleEnabled("loyalty"))) return <ModuleDisabledNotice moduleKey="loyalty" />;
  const result = await listLoyaltyOffers();
  if (!result.ok) return <p className="text-sm text-danger">{result.error}</p>;
  return <OffersManager offers={result.data.offers} manage={result.data.manage} />;
}
