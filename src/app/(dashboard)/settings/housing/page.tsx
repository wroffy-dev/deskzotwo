import { isModuleEnabled } from "@/actions/module";
import { settingsHousing } from "@/actions/housing";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { SettingsPage } from "@/components/settings/settings-page";
import { HousingSettings } from "@/components/settings/housing-settings";
import { countryFeatureAvailable } from "@/lib/modules-access";
import { tenantOrigin } from "@/lib/tenancy/resolve";

export const metadata = { title: "Housing.com" };
export const dynamic = "force-dynamic";

/**
 * Settings › Housing.com (owner, 4 Dec 2026 — src/lib/housing): the ID and API key, the push address, who enquiries go
 * to, and a read on demand. `settings.manage` (the catalogue's gate) opens it, in India, where Leads is on.
 */
export default async function Page() {
  if (!(await countryFeatureAvailable("housing"))) {
    return (
      <div className="max-w-md">
        <h1 className="text-xl font-semibold text-text">Housing.com</h1>
        <p className="mt-2 text-sm text-muted">Housing.com is India&apos;s, and this workspace is set up for another country.</p>
      </div>
    );
  }
  if (!(await isModuleEnabled("leads"))) return <ModuleDisabledNotice moduleKey="leads" />;
  return (
    <SettingsPage
      settingsKey="housing"
      description="Your Housing.com account. Every enquiry on your projects and listings comes into Leads on its own — matched to a company, assigned and scored as a website enquiry is."
    >
      <Overview />
    </SettingsPage>
  );
}

async function Overview() {
  const [view, origin] = await Promise.all([settingsHousing(), tenantOrigin()]);
  if (!view.ok) return <p className="text-sm text-danger">{view.error}</p>;
  return <HousingSettings view={view.data} origin={origin} />;
}
