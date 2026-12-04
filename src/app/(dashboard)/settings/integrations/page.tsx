import { getIntegrationCards } from "@/actions/integrations";
import { SettingsPage } from "@/components/settings/settings-page";
import { IntegrationsMarketplace } from "@/components/settings/integrations-marketplace";

export default async function Page() {
  const cards = await getIntegrationCards();

  return (
    <SettingsPage
      settingsKey="integrations"
      description="Every outside service Deskzo connects to, in one place. Switch one off and it stops — its buttons, its syncing, its webhooks — while its settings are kept for when it's switched back on. Ones outside your plan, and ones on the way, are listed too."
    >
      <IntegrationsMarketplace cards={cards} />
    </SettingsPage>
  );
}
