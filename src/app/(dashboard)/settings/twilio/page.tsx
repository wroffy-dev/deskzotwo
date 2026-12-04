import { twilioSettings } from "@/actions/twilio";
import { SettingsPage } from "@/components/settings/settings-page";
import { TwilioSettings } from "@/components/settings/twilio-settings";
import { countryFeatureAvailable } from "@/lib/modules-access";

export const metadata = { title: "Twilio" };
export const dynamic = "force-dynamic";

/**
 * Settings › Twilio (owner, 4 Dec 2026 — src/lib/twilio): the company's Twilio account, what SMS goes from, a test SMS
 * and the latest messages with where each is. `settings.manage` (the catalogue's gate) opens it, where Settings › SMS
 * messages is — India, for now.
 */
export default async function Page() {
  if (!(await countryFeatureAvailable("twilio"))) {
    return (
      <div className="max-w-md">
        <h1 className="text-xl font-semibold text-text">Twilio</h1>
        <p className="mt-2 text-sm text-muted">SMS reminders are set up for workspaces in India for now, and this workspace is set up for another country.</p>
      </div>
    );
  }
  return (
    <SettingsPage
      settingsKey="twilio"
      description="Your Twilio account, for SMS instead of MSG91: renewal, payment and appointment reminders go from your Twilio number or Messaging Service once you choose Twilio in Settings › SMS messages. Twilio tells Deskzo whether each one was delivered."
    >
      <Overview />
    </SettingsPage>
  );
}

async function Overview() {
  const view = await twilioSettings();
  if (!view.ok) return <p className="text-sm text-danger">{view.error}</p>;
  return <TwilioSettings view={view.data} />;
}
