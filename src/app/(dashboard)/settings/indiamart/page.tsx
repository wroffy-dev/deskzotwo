import { isModuleEnabled } from "@/actions/module";
import { indiamartSettings } from "@/actions/indiamart";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { SettingsPage } from "@/components/settings/settings-page";
import { IndiamartSettings } from "@/components/settings/indiamart-settings";
import { countryFeatureAvailable } from "@/lib/modules-access";
import { tenantOrigin } from "@/lib/tenancy/resolve";

export const metadata = { title: "IndiaMART" };
export const dynamic = "force-dynamic";

/**
 * Settings › IndiaMART (owner, 4 Dec 2026 — src/lib/indiamart): the company's Lead Manager key, who its enquiries go to,
 * and the push address. `settings.manage` (the catalogue's gate) opens it, in India, where Leads is on.
 */
export default async function Page() {
  if (!(await countryFeatureAvailable("indiamart"))) {
    return (
      <div className="max-w-md">
        <h1 className="text-xl font-semibold text-text">IndiaMART</h1>
        <p className="mt-2 text-sm text-muted">IndiaMART is India&apos;s, and this workspace is set up for another country.</p>
      </div>
    );
  }
  if (!(await isModuleEnabled("leads"))) return <ModuleDisabledNotice moduleKey="leads" />;
  return (
    <SettingsPage
      settingsKey="indiamart"
      description="Your IndiaMART Lead Manager. Every buyer enquiry — direct enquiries, buy-leads, calls and WhatsApp enquiries — comes into Leads on its own, matched to a company, assigned and scored as a website enquiry is."
    >
      <Overview />
    </SettingsPage>
  );
}

async function Overview() {
  const [view, origin] = await Promise.all([indiamartSettings(), tenantOrigin()]);
  if (!view.ok) return <p className="text-sm text-danger">{view.error}</p>;
  return <IndiamartSettings view={view.data} origin={origin} />;
}
