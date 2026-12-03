-- WhatsApp message templates, made here and sent to Meta for approval or brought in from WhatsApp Manager
-- (owner, 27 Nov 2026 — src/lib/inbox/templates.ts). New tables only.
CREATE TABLE "whatsapp_templates" (
    "id" TEXT NOT NULL,
    "wabaId" TEXT NOT NULL,
    "metaId" TEXT,
    "name" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "headerFormat" TEXT,
    "headerText" TEXT,
    "body" TEXT NOT NULL,
    "footer" TEXT,
    "buttons" JSONB NOT NULL DEFAULT '[]',
    "examples" JSONB NOT NULL DEFAULT '[]',
    "rejectedReason" TEXT,
    "createdById" TEXT,
    "submittedAt" TIMESTAMP(3),
    "syncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whatsapp_templates_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "whatsapp_templates_wabaId_name_language_key" ON "whatsapp_templates"("wabaId", "name", "language");
CREATE INDEX "whatsapp_templates_status_name_idx" ON "whatsapp_templates"("status", "name");

CREATE TABLE "inbox_whatsapp_account" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "wabaId" TEXT NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inbox_whatsapp_account_pkey" PRIMARY KEY ("id")
);

-- WhatsApp's delivered and read receipts find a campaign's message by Meta's id.
CREATE INDEX IF NOT EXISTS "marketing_messages_providerMessageId_idx" ON "marketing_messages"("providerMessageId");
