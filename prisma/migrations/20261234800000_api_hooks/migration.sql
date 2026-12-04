-- REST hooks for Zapier and other apps (owner, 4 Dec 2026 — src/lib/api/hooks): the subscriptions, what happened for
-- them to post, and the delivery log. Additive: three tables, two enums, and triggers that only add rows.

DO $$ BEGIN
  CREATE TYPE "ApiHookStatus" AS ENUM ('ACTIVE', 'DISABLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "ApiHookDeliveryStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "api_hooks" (
    "id" TEXT NOT NULL,
    "apiKeyId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "targetUrl" TEXT NOT NULL,
    "secretEnc" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'other',
    "status" "ApiHookStatus" NOT NULL DEFAULT 'ACTIVE',
    "disabledAt" TIMESTAMP(3),
    "disabledReason" TEXT,
    "failingSince" TIMESTAMP(3),
    "lastDeliveryAt" TIMESTAMP(3),
    "lastDeliveryOk" BOOLEAN,
    "lastDeliveryStatus" INTEGER,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "api_hooks_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "api_hooks_event_status_idx" ON "api_hooks"("event", "status");
CREATE INDEX IF NOT EXISTS "api_hooks_apiKeyId_idx" ON "api_hooks"("apiKeyId");
DO $$ BEGIN
  ALTER TABLE "api_hooks" ADD CONSTRAINT "api_hooks_apiKeyId_fkey" FOREIGN KEY ("apiKeyId") REFERENCES "api_keys"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "api_hook_events" (
    "id" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fannedAt" TIMESTAMP(3),
    CONSTRAINT "api_hook_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "api_hook_events_fannedAt_occurredAt_idx" ON "api_hook_events"("fannedAt", "occurredAt");

CREATE TABLE IF NOT EXISTS "api_hook_deliveries" (
    "id" TEXT NOT NULL,
    "hookId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" "ApiHookDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedUntil" TIMESTAMP(3),
    "lastStatus" INTEGER,
    "lastError" TEXT,
    "durationMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    CONSTRAINT "api_hook_deliveries_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "api_hook_deliveries_hookId_eventId_key" ON "api_hook_deliveries"("hookId", "eventId");
CREATE INDEX IF NOT EXISTS "api_hook_deliveries_status_nextAttemptAt_idx" ON "api_hook_deliveries"("status", "nextAttemptAt");
CREATE INDEX IF NOT EXISTS "api_hook_deliveries_hookId_createdAt_idx" ON "api_hook_deliveries"("hookId", "createdAt");
DO $$ BEGIN
  ALTER TABLE "api_hook_deliveries" ADD CONSTRAINT "api_hook_deliveries_hookId_fkey" FOREIGN KEY ("hookId") REFERENCES "api_hooks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- What happened, written in the same transaction as the change itself, so nothing is posted for a change that was
-- rolled back and nothing is missed whatever order transactions finish in. Only while a hook listens for that kind:
-- otherwise nothing is written at all. Times in UTC, as Prisma keeps them.

-- Automate's own events (src/lib/automate/emit-*.ts): the ones the hooks offer, with Automate's payload (a lead move's
-- from and to). The outbox row takes the event's id.
CREATE OR REPLACE FUNCTION "api_hook_events_from_automation"() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "api_hooks" WHERE "event" = NEW."type" AND "status" = 'ACTIVE') THEN
    INSERT INTO "api_hook_events" ("id", "event", "recordId", "payload", "occurredAt")
    VALUES (NEW."id", NEW."type", COALESCE(NEW."recordId", ''), NEW."payload", timezone('utc', now()))
    ON CONFLICT ("id") DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "api_hook_events_from_automation" ON "automation_events";
CREATE TRIGGER "api_hook_events_from_automation"
  AFTER INSERT ON "automation_events"
  FOR EACH ROW
  WHEN (NEW."type" IN ('lead.created', 'lead.stage_changed', 'lead.won', 'ticket.created', 'invoice.paid'))
  EXECUTE FUNCTION "api_hook_events_from_automation"();

-- A new contact or company, however it was made — a person, the API, a website form, an import. Automate records no
-- event for these, so the table's own insert is the one place every way passes. The outbox row takes the record's id.
CREATE OR REPLACE FUNCTION "api_hook_events_from_records"() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "api_hooks" WHERE "event" = TG_ARGV[0] AND "status" = 'ACTIVE') THEN
    INSERT INTO "api_hook_events" ("id", "event", "recordId", "payload", "occurredAt")
    VALUES (NEW."id", TG_ARGV[0], NEW."id", '{}'::jsonb, timezone('utc', now()))
    ON CONFLICT ("id") DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "api_hook_contact_created" ON "contacts";
CREATE TRIGGER "api_hook_contact_created"
  AFTER INSERT ON "contacts"
  FOR EACH ROW EXECUTE FUNCTION "api_hook_events_from_records"('contact.created');

DROP TRIGGER IF EXISTS "api_hook_company_created" ON "companies";
CREATE TRIGGER "api_hook_company_created"
  AFTER INSERT ON "companies"
  FOR EACH ROW EXECUTE FUNCTION "api_hook_events_from_records"('company.created');
