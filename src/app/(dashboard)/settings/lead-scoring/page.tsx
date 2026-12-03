import { getLeadScoring } from "@/actions/lead-scoring";
import { SettingsPage } from "@/components/settings/settings-page";
import { LeadScoringSettings } from "@/components/settings/lead-scoring-settings";

export const metadata = { title: "Lead scoring" };
export const dynamic = "force-dynamic";

/**
 * Settings → Lead scoring (owner, 28 Nov 2026 — src/lib/leads/score.ts): what counts, what the workspace's own results
 * taught the score, and whether it works. `settings.manage` (the catalogue's gate) opens it.
 */
export default async function Page() {
  return (
    <SettingsPage
      settingsKey="lead-scoring"
      description="How each lead's score out of 100 is made: the signals that count, what your own won and lost leads have taught it, and how often hot, warm and cold leads end up won."
    >
      <Scoring />
    </SettingsPage>
  );
}

async function Scoring() {
  const view = await getLeadScoring();
  if (!view) return <p className="text-sm text-muted">This workspace&apos;s database is being updated — try again shortly.</p>;
  return <LeadScoringSettings view={view} />;
}
