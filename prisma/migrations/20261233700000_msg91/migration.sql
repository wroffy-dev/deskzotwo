-- MSG91 (owner, 4 Dec 2026 — src/lib/msg91): SMS as a message channel, the company's account, what SMS is used for, and
-- the reminders already sent.
ALTER TYPE "MessageChannel" ADD VALUE IF NOT EXISTS 'SMS';

CREATE TABLE IF NOT EXISTS "msg91_connections" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "authKeyEnc" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastError" TEXT,
    "checkedAt" TIMESTAMP(3),
    "connectedById" TEXT,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "msg91_connections_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "sms_uses" (
    "key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "templateId" TEXT,
    "templateName" TEXT,
    "variables" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "text" TEXT,
    "senderId" TEXT,
    "dltTemplateId" TEXT,
    "options" JSONB NOT NULL DEFAULT '{}',
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "sms_uses_pkey" PRIMARY KEY ("key")
);

CREATE TABLE IF NOT EXISTS "sms_sends" (
    "key" TEXT NOT NULL,
    "useKey" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sms_sends_pkey" PRIMARY KEY ("key")
);
CREATE INDEX IF NOT EXISTS "sms_sends_useKey_createdAt_idx" ON "sms_sends"("useKey", "createdAt");
