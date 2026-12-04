import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Bot } from "lucide-react";
import { auth } from "@/lib/auth";
import { requireUser } from "@/lib/session";
import { can } from "@/lib/authz/resolve";
import { currentTenantOrNull } from "@/lib/tenancy/resolve";
import { mcpAllowed } from "@/lib/platform/mcp-access";
import { pendingRequest } from "@/lib/mcp/oauth";
import { API_SCOPES, type ApiScope } from "@/lib/api/scopes";
import { Card, CardContent } from "@/components/ui/card";
import { ConsentForm } from "@/components/oauth/consent-form";

export const metadata: Metadata = {
  title: "Connect an AI assistant",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * Where /api/oauth/authorize sends somebody an AI assistant asked to connect (src/lib/mcp/oauth.ts): signed in like
 * any page, they see the app, where it will send them back to and what it asks for, and Allow or Cancel.
 */
export default async function ConsentPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const { id } = await params;
  if (!session?.user?.id) redirect(`/login?callbackUrl=${encodeURIComponent(`/oauth/consent/${id}`)}`);
  const user = await requireUser();
  const tenant = await currentTenantOrNull();
  const on = tenant ? await mcpAllowed(tenant.id) : false;
  const request = on ? await pendingRequest(id) : null;
  const allowed = await can(user.id, "api.manage");

  let problem: string | null = null;
  if (!on) problem = "Deskzo's MCP server isn't switched on for this workspace. Ask Deskzo support to switch it on.";
  else if (!request) problem = "This request has expired or was already answered. Start again from the app.";
  else if (!allowed) problem = "You can't connect apps to this workspace — ask whoever manages its roles for “Make API keys”.";

  const asked = (request?.scopes ?? []) as ApiScope[];
  const preselected = asked.length ? asked : API_SCOPES.filter((s) => s.key.endsWith(":read")).map((s) => s.key);
  let backHost = "";
  try {
    backHost = request ? new URL(request.redirectUri).host : "";
  } catch {
    backHost = request?.redirectUri ?? "";
  }

  return (
    <div className="flex min-h-screen items-start justify-center bg-bg px-4 py-12">
      <Card className="w-full max-w-lg">
        <CardContent className="space-y-5 py-7">
          <div className="space-y-2">
            <Bot className="h-7 w-7 text-brand" aria-hidden />
            {problem || !request ? (
              <>
                <h1 className="text-lg font-semibold text-text">This app can&apos;t connect</h1>
                <p className="text-sm text-muted">{problem}</p>
              </>
            ) : (
              <>
                <h1 className="text-lg font-semibold text-text">
                  Connect “{request.client.name}” to {tenant?.name ?? "this workspace"}?
                </h1>
                <p className="text-sm text-muted">
                  It will work in Deskzo as you, <span className="text-text">{user.name ?? user.email}</span>: it can never see or do more than you can, and only in what you tick below. You can end it any time in Settings › Developers &amp; API.
                </p>
              </>
            )}
          </div>
          {!problem && request && (
            <>
              <dl className="space-y-1.5 rounded-lg border border-line bg-surface-sunken px-3.5 py-3 text-sm">
                <div className="flex gap-2">
                  <dt className="w-36 shrink-0 text-muted">App</dt>
                  <dd className="min-w-0 break-words text-text">{request.client.name}{request.client.uri ? ` · ${request.client.uri}` : ""}</dd>
                </div>
                <div className="flex gap-2">
                  <dt className="w-36 shrink-0 text-muted">Sends you back to</dt>
                  <dd className="min-w-0 break-all font-mono text-xs text-text">{backHost}</dd>
                </div>
              </dl>
              <ConsentForm id={request.id} preselected={preselected} />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
