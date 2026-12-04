import { notFound } from "next/navigation";
import { listApiKeys } from "@/actions/api-keys";
import { listApiHooks } from "@/actions/api-hooks";
import { ApiHooksCard } from "@/components/settings/api-hooks-card";
import { SettingsPage } from "@/components/settings/settings-page";
import { ApiKeysManager } from "@/components/settings/api-keys-manager";
import { siteOrigin } from "@/lib/billing/tax-invoice";
import { McpServerCard } from "@/components/settings/mcp-server-card";
import { mcpAllowed } from "@/lib/platform/mcp-access";
import { currentTenantOrNull, tenantOrigin } from "@/lib/tenancy/resolve";

/**
 * Settings › Developers & API (owner, 17 Oct 2026) — keys for the public API, acting as whoever makes
 * them, and its documentation; and the MCP server for AI assistants, which takes the same keys (src/lib/mcp). "Make API keys"; anybody else gets a 404, as every refused page does.
 */
export default async function DevelopersSettingsPage() {
  const data = await listApiKeys();
  if (!data) notFound();
  const [origin, tenant, hooks] = await Promise.all([tenantOrigin(), currentTenantOrNull(), listApiHooks()]);
  // Whether Deskzo lets this workspace's AI assistants in (src/lib/platform/mcp-access.ts) — off if it can't tell.
  const mcpOn = tenant ? await mcpAllowed(tenant.id).catch(() => false) : false;
  return (
    <SettingsPage settingsKey="developers" description="Keys for the public API — for Zapier, Make or your own systems. A key acts as you and can never do more than you can.">
      <div className="space-y-6">
        <ApiKeysManager keys={data.keys} everyone={data.everyone} origin={origin} docsUrl={`${siteOrigin()}/developers`} />
        {/* Zapier's instant triggers and other apps' webhook subscriptions, made with the keys above (src/lib/api/hooks). */}
        {hooks && <ApiHooksCard hooks={hooks.hooks} everyone={hooks.everyone} switchedOn={hooks.switchedOn} />}
        <McpServerCard origin={origin} on={mcpOn} />
      </div>
    </SettingsPage>
  );
}
