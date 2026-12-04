import { isModuleEnabled } from "@/actions/module";
import { settings99acres } from "@/actions/99acres";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { SettingsPage } from "@/components/settings/settings-page";
import { NinetyNineAcresSettings } from "@/components/settings/99acres-settings";
import { countryFeatureAvailable } from "@/lib/modules-access";

export const metadata = { title: "99acres" };
export const dynamic = "force-dynamic";

/**
 * Settings › 99acres (owner, 4 Dec 2026 — src/lib/99acres): the company's 99acres sign-in, who its enquiries go to, and a
 * read on demand. `settings.manage` (the catalogue's gate) opens it, in India, where Leads is on.
 */
export default async function Page() {
  if (!(await countryFeatureAvailable("99acres"))) {
    return (
      <div className="max-w-md">
        <h1 className="text-xl font-semibold text-text">99acres</h1>
        <p className="mt-2 text-sm text-muted">99acres is India&apos;s, and this workspace is set up for another country.</p>
      </div>
    );
  }
  if (!(await isModuleEnabled("leads"))) return <ModuleDisabledNotice moduleKey="leads" />;
  return (
    <SettingsPage
      settingsKey="99acres"
      description="Your 99acres account. Every enquiry on your listings and projects comes into Leads on its own, with the property it was about — matched to a company, assigned and scored as a website enquiry is."
    >
      <Overview />
    </SettingsPage>
  );
}

async function Overview() {
  const view = await settings99acres();
  if (!view.ok) return <p className="text-sm text-danger">{view.error}</p>;
  return <NinetyNineAcresSettings view={view.data} />;
}
