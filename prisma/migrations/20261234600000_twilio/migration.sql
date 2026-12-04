-- Twilio (owner, 4 Dec 2026 — src/lib/twilio): SMS through the company's Twilio account instead of MSG91 — which one SMS
-- goes through, the account, the words each use goes as on Twilio, and each message Twilio accepted with its statuses.
DO $$ BEGIN
    CREATE TYPE "SmsProvider" AS ENUM ('MSG91', 'TWILIO');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "sms_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "provider" "SmsProvider" NOT NULL DEFAULT 'MSG91',
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "sms_settings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "twilio_connections" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "accountSid" TEXT NOT NULL,
    "authTokenEnc" TEXT NOT NULL,
    "accountName" TEXT,
    "trial" BOOLEAN NOT NULL DEFAULT false,
    "fromNumber" TEXT,
    "messagingServiceSid" TEXT,
    "senderName" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastError" TEXT,
    "checkedAt" TIMESTAMP(3),
    "connectedById" TEXT,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "twilio_connections_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "twilio_messages" (
    "sid" TEXT NOT NULL,
    "useKey" TEXT NOT NULL,
    "toPhone" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "errorCode" TEXT,
    "error" TEXT,
    "callbackUrl" TEXT NOT NULL,
    "marketingMessageId" TEXT,
    "history" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "twilio_messages_pkey" PRIMARY KEY ("sid")
);
CREATE INDEX IF NOT EXISTS "twilio_messages_createdAt_idx" ON "twilio_messages"("createdAt");
CREATE INDEX IF NOT EXISTS "twilio_messages_marketingMessageId_idx" ON "twilio_messages"("marketingMessageId");

ALTER TABLE "sms_uses" ADD COLUMN IF NOT EXISTS "twilioText" TEXT;
