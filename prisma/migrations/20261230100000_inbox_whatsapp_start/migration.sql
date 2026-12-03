-- Starting a WhatsApp chat from a lead or contact (owner, 27 Nov 2026 — src/lib/inbox/start-chat.ts). Off until an admin
-- switches it on; a workspace with no row has it off.
CREATE TABLE "inbox_whatsapp_start" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "fromTeam" BOOLEAN NOT NULL DEFAULT true,
    "fromOwn" BOOLEAN NOT NULL DEFAULT true,
    "dailyCap" INTEGER,
    "templates" JSONB NOT NULL DEFAULT '[]',
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inbox_whatsapp_start_pkey" PRIMARY KEY ("id")
);
