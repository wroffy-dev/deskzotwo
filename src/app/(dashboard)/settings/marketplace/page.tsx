import { getMarketplace } from "@/actions/marketplace";
import { SettingsPage } from "@/components/settings/settings-page";
import { Marketplace } from "@/components/settings/marketplace";

export default async function Page() {
  const view = await getMarketplace();

  return (
    <SettingsPage
      settingsKey="marketplace"
      description="Modules for your kind of business, in one place. Installing one adds its pages to the menu for everybody who may use it; removing one takes them away and keeps everything recorded in it, so installing it again picks up where it left off. What isn't in your plan says what it comes with."
    >
      <Marketplace view={view} />
    </SettingsPage>
  );
}
