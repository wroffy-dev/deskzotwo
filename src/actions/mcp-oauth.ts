"use server";

import { db } from "@/lib/db";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { refuseWhileViewingAs, requireUser } from "@/lib/session";
import { currentTenantOrNull } from "@/lib/tenancy/resolve";
import { mcpAllowed } from "@/lib/platform/mcp-access";
import { MAX_KEYS_PER_PERSON } from "@/lib/api/keys";
import { API_SCOPES } from "@/lib/api/scopes";
import { decide, OAuthError, pendingRequest } from "@/lib/mcp/oauth";
import type { ActionResult } from "@/actions/company";

/**
 * The consent page's answer (src/app/(auth)/oauth/consent/[id]): Allow, with what the assistant may touch, or Cancel.
 * Only somebody who may use the API, never while viewing as somebody (the connection would act as them), and only
 * while MCP is on for the workspace. Returns where to send the browser: back to the app, with a code or a refusal.
 */
export async function answerMcpConnection(input: { id: string; allow: boolean; scopes: string[] }): Promise<ActionResult<{ url: string }>> {
  const user = await requireUser();
  const tenant = await currentTenantOrNull();
  if (!tenant || !(await mcpAllowed(tenant.id))) return { ok: false, error: "Deskzo's MCP server isn't switched on for this workspace." };
  const id = String(input?.id ?? "");
  const allow = input?.allow === true;
  const scopes = Array.isArray(input?.scopes) ? input.scopes.map(String) : [];
  const pending = await pendingRequest(id);
  if (!pending) return { ok: false, error: "This request has expired or was already answered. Start again from the app." };

  if (allow) {
    if (!(await can(user.id, "api.manage"))) return { ok: false, error: "You can't connect apps to this workspace — ask whoever manages its roles for “Make API keys”." };
    const blocked = await refuseWhileViewingAs();
    if (blocked) return { ok: false, error: blocked };
    const held = await db.apiKey.count({ where: { userId: user.id, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } });
    if (held >= MAX_KEYS_PER_PERSON) return { ok: false, error: `You hold ${MAX_KEYS_PER_PERSON} keys and connections already — revoke one you no longer use in Settings › Developers & API first.` };
  }

  try {
    const url = await decide(id, user.id, { allow, scopes });
    if (allow) {
      const labels = API_SCOPES.filter((s) => scopes.includes(s.key)).map((s) => s.key).join(", ");
      await recordAudit({ userId: user.id, action: "CREATE", entityType: "OAuthClient", entityId: id, entityLabel: `AI assistant “${pending.client.name}” connected (${labels})` });
    }
    return { ok: true, data: { url } };
  } catch (err) {
    if (err instanceof OAuthError) return { ok: false, error: err.message };
    throw err;
  }
}
