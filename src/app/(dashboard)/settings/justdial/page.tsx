import { isModuleEnabled } from "@/actions/module";
import { justdialSettings } from "@/actions/justdial";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { SettingsPage } from "@/components/settings/settings-page";
import { JustdialSettings } from "@/components/settings/justdial-settings";
import { countryFeatureAvailable } from "@/lib/modules-access";
import { tenantOrigin } from "@/lib/tenancy/resolve";

export const metadata = { title: "JustDial" };
export const dynamic = "force-dynamic";

/**
 * Settings › JustDial (owner, 4 Dec 2026 — src/lib/justdial): the address the company's listing sends enquiries to, and
 * who they go to. `settings.manage` (the catalogue's gate) opens it, in India, where Leads is on.
 */
export default async function Page() {
  if (!(await countryFeatureAvailable("justdial"))) {
    return (
      <div className="max-w-md">
        <h1 className="text-xl font-semibold text-text">JustDial</h1>
        <p className="mt-2 text-sm text-muted">JustDial is India&apos;s, and this workspace is set up for another country.</p>
      </div>
    );
  }
  if (!(await isModuleEnabled("leads"))) return <ModuleDisabledNotice moduleKey="leads" />;
  return (
    <SettingsPage
      settingsKey="justdial"
      description="Your JustDial listing. Every enquiry on it comes into Leads the moment it's made — with what they looked for and where — matched to a company, assigned and scored as a website enquiry is."
    >
      <Overview />
    </SettingsPage>
  );
}

async function Overview() {
  const [view, origin] = await Promise.all([justdialSettings(), tenantOrigin()]);
  if (!view.ok) return <p className="text-sm text-danger">{view.error}</p>;
  return <JustdialSettings view={view.data} origin={origin} />;
}
