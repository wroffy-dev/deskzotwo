import { isModuleEnabled } from "@/actions/module";
import { settingsMagicbricks } from "@/actions/magicbricks";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { SettingsPage } from "@/components/settings/settings-page";
import { MagicbricksSettings } from "@/components/settings/magicbricks-settings";
import { countryFeatureAvailable } from "@/lib/modules-access";
import { tenantOrigin } from "@/lib/tenancy/resolve";

export const metadata = { title: "MagicBricks" };
export const dynamic = "force-dynamic";

/**
 * Settings › MagicBricks (owner, 4 Dec 2026 — src/lib/magicbricks): the Pull API key, the push address, who enquiries go
 * to, and a read on demand. `settings.manage` (the catalogue's gate) opens it, in India, where Leads is on.
 */
export default async function Page() {
  if (!(await countryFeatureAvailable("magicbricks"))) {
    return (
      <div className="max-w-md">
        <h1 className="text-xl font-semibold text-text">MagicBricks</h1>
        <p className="mt-2 text-sm text-muted">MagicBricks is India&apos;s, and this workspace is set up for another country.</p>
      </div>
    );
  }
  if (!(await isModuleEnabled("leads"))) return <ModuleDisabledNotice moduleKey="leads" />;
  return (
    <SettingsPage
      settingsKey="magicbricks"
      description="Your MagicBricks account. Every enquiry on your listings and projects comes into Leads on its own — matched to a company, assigned and scored as a website enquiry is."
    >
      <Overview />
    </SettingsPage>
  );
}

async function Overview() {
  const [view, origin] = await Promise.all([settingsMagicbricks(), tenantOrigin()]);
  if (!view.ok) return <p className="text-sm text-danger">{view.error}</p>;
  return <MagicbricksSettings view={view.data} origin={origin} />;
}
