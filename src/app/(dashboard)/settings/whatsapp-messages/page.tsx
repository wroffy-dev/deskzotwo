import { getWhatsAppUses } from "@/actions/whatsapp-uses";
import { SettingsPage } from "@/components/settings/settings-page";
import { WhatsAppUsesSettings } from "@/components/settings/whatsapp-uses-settings";

export const metadata = { title: "WhatsApp messages" };
export const dynamic = "force-dynamic";

/**
 * Settings → WhatsApp messages (owner, 28 Nov 2026 — src/lib/whatsapp-uses): documents, pay-now links and reminders on
 * WhatsApp, each off until switched on here. `settings.manage` (the catalogue's gate) opens it.
 */
export default async function Page() {
  return (
    <SettingsPage
      settingsKey="whatsapp-messages"
      description="What else WhatsApp is used for: quotes, proformas and invoices sent from their page, the pay-now link, and renewal, payment and appointment reminders. Each is off until you switch it on and choose the approved template it goes as."
    >
      <Uses />
    </SettingsPage>
  );
}

async function Uses() {
  const view = await getWhatsAppUses();
  if (!view) return <p className="text-sm text-muted">This workspace&apos;s database is being updated — try again shortly.</p>;
  return <WhatsAppUsesSettings view={view} />;
}
