import { isModuleEnabled } from "@/actions/module";
import { loyaltyProgramSettings } from "@/actions/loyalty";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { ProgramSettings } from "@/components/loyalty/program-settings";

export const metadata = { title: "Loyalty settings" };

/** How points are earned, what they are worth, when they expire, referrals and the occasion offers (Phase 0 C). */
export default async function LoyaltySettingsPage() {
  if (!(await isModuleEnabled("loyalty"))) return <ModuleDisabledNotice moduleKey="loyalty" />;
  const view = await loyaltyProgramSettings();
  if (!view.ok) return <p className="text-sm text-danger">{view.error}</p>;
  return <ProgramSettings view={view.data} />;
}
