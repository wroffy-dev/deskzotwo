-- WhatsApp beyond the inbox (owner, 28 Nov 2026 — src/lib/whatsapp-uses): documents, pay-now links and reminders, each
-- off until an admin switches it on in Settings › WhatsApp messages.
-- CreateTable
CREATE TABLE "whatsapp_uses" (
    "key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "templateName" TEXT,
    "options" JSONB NOT NULL DEFAULT '{}',
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whatsapp_uses_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "whatsapp_use_sends" (
    "key" TEXT NOT NULL,
    "useKey" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whatsapp_use_sends_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "whatsapp_use_sends_useKey_createdAt_idx" ON "whatsapp_use_sends"("useKey", "createdAt");
