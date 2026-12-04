import { Badge, Card, CardContent, CardHeader } from "@/components/ui/card";

/**
 * Settings › Developers & API › MCP server (owner, 4 Dec 2026; src/lib/mcp/server.ts): where AI assistants connect
 * and how — or, where Deskzo hasn't switched it on for this workspace (src/lib/platform/mcp-access.ts), that it
 * isn't available. An assistant connects by signing in (OAuth: claude.ai's connectors, ChatGPT; src/lib/mcp/oauth.ts) or
 * with an API key made above, and is the person who allowed it or made the key, with the scopes they chose.
 */
export function McpServerCard({ origin, on }: { origin: string; on: boolean }) {
  const url = `${origin}/api/mcp`;
  const claudeCode = `claude mcp add --transport http deskzo ${url} \\\n  --header "Authorization: Bearer $DESKZO_API_KEY"`;
  const json = JSON.stringify({ mcpServers: { deskzo: { type: "http", url, headers: { Authorization: "Bearer <your API key>" } } } }, null, 2);
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 text-sm font-medium text-text">
        <span>MCP server for AI assistants</span>
        {on ? <Badge tone="green">Available</Badge> : <Badge>Not available</Badge>}
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {on ? (
          <>
            <p className="text-muted">
              AI assistants that speak the Model Context Protocol — Claude, ChatGPT, Cursor and others — can find, add and change companies, contacts, leads, tasks and tickets here, and read orders and invoices. Connect one at{" "}
              <code className="font-mono break-all text-text">{url}</code>. It works as you, and only in what you allow: it can never see or do more than you can.
            </p>
            <p className="text-xs font-medium text-text">Claude (claude.ai, the desktop and mobile apps) and others that sign in</p>
            <p className="text-muted">
              In Claude: Settings › Connectors › Add custom connector, name it Deskzo and give it the address above. Claude sends you here to sign in and choose what it may touch. The connection is listed above as a
              “Connected AI assistant” — revoke it there to cut it off.
            </p>
            <p className="text-muted">Or with an API key made above — give it only what the assistant needs:</p>
            <p className="text-xs font-medium text-text">Claude Code</p>
            <pre className="overflow-x-auto rounded-base border border-line bg-surface-sunken p-3 font-mono text-xs text-text">{claudeCode}</pre>
            <p className="text-xs font-medium text-text">Cursor, VS Code and others whose MCP settings take an address and headers</p>
            <pre className="overflow-x-auto rounded-base border border-line bg-surface-sunken p-3 font-mono text-xs text-text">{json}</pre>
            <p className="text-xs text-muted">What an assistant changes is in the audit log as “an AI assistant (MCP) with API key …”.</p>
          </>
        ) : (
          <p className="text-muted">Connecting AI assistants to this workspace isn&apos;t switched on. Write to Deskzo support if you&apos;d like it.</p>
        )}
      </CardContent>
    </Card>
  );
}
