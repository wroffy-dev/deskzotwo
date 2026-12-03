import Link from "next/link";
import { getPrivacy } from "@/actions/privacy";
import { SettingsPage } from "@/components/settings/settings-page";
import { PrivacySettingsForm } from "@/components/settings/privacy-settings";

export const metadata = { title: "Privacy (DPDP)" };

/**
 * Settings › Privacy (owner, 28 Nov 2026 — the DPDP toolkit, phase 1; src/lib/privacy): the privacy notice to the people in
 * the CRM and who answers their concerns, its sending to existing contacts, and the consent register.
 * `settings.manage` (the catalogue's gate) opens it.
 */
export default async function Page() {
  return (
    <SettingsPage
      settingsKey="privacy"
      description="India's DPDP Act asks you to tell the people whose details you keep what you keep, why, and how to stop it — and to show their consent if asked. The words here are yours: have your lawyer check them."
    >
      <Overview />
    </SettingsPage>
  );
}

async function Overview() {
  const view = await getPrivacy();
  if (!view) return <p className="text-sm text-danger">Only whoever manages the workspace&apos;s settings can open this.</p>;
  if (!view.ready) return <p className="text-sm text-muted">Privacy isn&apos;t set up on this workspace&apos;s database yet — it comes with the next update.</p>;
  return (
    <div className="space-y-4">
      <PrivacySettingsForm view={view} />
      <p className="text-sm">
        <Link href="/settings/privacy/consents" className="font-medium text-brand hover:underline">
          Open the consent register →
        </Link>{" "}
        <span className="text-muted">Who agreed to what, how, when, and who withdrew — to show an auditor or the Board.</span>
      </p>
    </div>
  );
}
