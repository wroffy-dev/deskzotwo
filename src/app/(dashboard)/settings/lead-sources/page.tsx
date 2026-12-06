import { notFound } from "next/navigation";
import { leadSourceSettings } from "@/actions/lead-sources";
import { SettingsPage } from "@/components/settings/settings-page";
import { planGate } from "@/components/settings/module-disabled-notice";
import { LeadSourcesManager } from "@/components/settings/lead-sources-manager";

/**
 * Settings › Lead sources (owner, 6 Dec 2026: "lead source list should be editable so more sources can be added from
 * settings" — src/lib/leads/source-options.ts): where a new lead may come from, for whoever manages settings.
 */
export default async function LeadSourcesSettingsPage() {
  // Configures leads rather than showing them, so the plan decides — not the viewer's leads.view.
  const gate = await planGate("leads", "Lead sources");
  if (gate) return gate;
  const sources = await leadSourceSettings();
  if (!sources) notFound();
  return (
    <SettingsPage
      settingsKey="lead-sources"
      description="Where a new lead can come from, in this order. Deskzo's own may be renamed or switched off; add your own — a trade show, an ad campaign, a dealer meet — each counting as one of Deskzo's channels, which lead scoring, the assignment rules and the reports go by. Leads keep their source when it is renamed or switched off."
    >
      <LeadSourcesManager sources={sources} />
    </SettingsPage>
  );
}
