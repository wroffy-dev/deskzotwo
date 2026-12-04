import { smsSettings } from "@/actions/msg91";
import { SettingsPage } from "@/components/settings/settings-page";
import { SmsSettings } from "@/components/settings/sms-settings";
import { countryFeatureAvailable } from "@/lib/modules-access";

export const metadata = { title: "SMS messages" };
export const dynamic = "force-dynamic";

/**
 * Settings › SMS messages (owner, 4 Dec 2026 — src/lib/msg91): the company's MSG91 account, and renewal, payment and
 * appointment reminders by SMS, each off until switched on here. `settings.manage` (the catalogue's gate) opens it, in
 * India, where SMS goes on DLT-registered templates.
 */
export default async function Page() {
  if (!(await countryFeatureAvailable("msg91"))) {
    return (
      <div className="max-w-md">
        <h1 className="text-xl font-semibold text-text">SMS messages</h1>
        <p className="mt-2 text-sm text-muted">SMS through MSG91 is set up for India&apos;s DLT-registered templates, and this workspace is set up for another country.</p>
      </div>
    );
  }
  return (
    <SettingsPage
      settingsKey="sms-messages"
      description="Your MSG91 account, and the reminders that go by SMS beside their email: renewals, payments and appointments. Each is off until you switch it on and choose the DLT-approved MSG91 template it goes as."
    >
      <Overview />
    </SettingsPage>
  );
}

async function Overview() {
  const view = await smsSettings();
  if (!view.ok) return <p className="text-sm text-danger">{view.error}</p>;
  return <SmsSettings view={view.data} />;
}
