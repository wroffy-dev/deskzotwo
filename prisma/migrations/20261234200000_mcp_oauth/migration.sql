-- OAuth for the MCP server, so AI assistants such as claude.ai's connectors can connect with a person's consent
-- (owner, 4 Dec 2026 — src/lib/mcp/oauth.ts). Each connection is an API key; these hold the apps, the pending
-- authorizations and the tokens.
ALTER TABLE "api_keys" ADD COLUMN IF NOT EXISTS "oauthClientId" TEXT;

CREATE TABLE IF NOT EXISTS "oauth_clients" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "secretDigest" TEXT,
    "name" TEXT NOT NULL,
    "uri" TEXT,
    "redirectUris" TEXT[],
    "registeredIp" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "oauth_clients_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "oauth_clients_clientId_key" ON "oauth_clients"("clientId");
CREATE INDEX IF NOT EXISTS "oauth_clients_createdAt_idx" ON "oauth_clients"("createdAt");

CREATE TABLE IF NOT EXISTS "oauth_requests" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "redirectUri" TEXT NOT NULL,
    "state" TEXT,
    "codeChallenge" TEXT NOT NULL,
    "scopes" TEXT[],
    "resource" TEXT,
    "issuer" TEXT NOT NULL,
    "userId" TEXT,
    "grantedScopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "codeDigest" TEXT,
    "apiKeyId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "decidedAt" TIMESTAMP(3),
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oauth_requests_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "oauth_requests_codeDigest_key" ON "oauth_requests"("codeDigest");
CREATE INDEX IF NOT EXISTS "oauth_requests_expiresAt_idx" ON "oauth_requests"("expiresAt");

CREATE TABLE IF NOT EXISTS "oauth_tokens" (
    "id" TEXT NOT NULL,
    "tokenId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "secretDigest" TEXT NOT NULL,
    "apiKeyId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oauth_tokens_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "oauth_tokens_tokenId_key" ON "oauth_tokens"("tokenId");
CREATE INDEX IF NOT EXISTS "oauth_tokens_apiKeyId_idx" ON "oauth_tokens"("apiKeyId");
CREATE INDEX IF NOT EXISTS "oauth_tokens_expiresAt_idx" ON "oauth_tokens"("expiresAt");

DO $$ BEGIN
  ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_oauthClientId_fkey" FOREIGN KEY ("oauthClientId") REFERENCES "oauth_clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "oauth_requests" ADD CONSTRAINT "oauth_requests_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "oauth_clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "oauth_tokens" ADD CONSTRAINT "oauth_tokens_apiKeyId_fkey" FOREIGN KEY ("apiKeyId") REFERENCES "api_keys"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
