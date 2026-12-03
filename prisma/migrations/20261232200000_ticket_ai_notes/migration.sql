-- Kabir on every ticket (owner, 29 Nov 2026 — src/lib/tickets/kabir.ts): his draft answers and thread summaries, kept for
-- the ticket's team. New table only; no foreign key.

CREATE TABLE "ticket_ai_notes" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "basedOn" TEXT NOT NULL,
    "messageCount" INTEGER NOT NULL DEFAULT 0,
    "chargedToId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usedAt" TIMESTAMP(3),
    "dismissedAt" TIMESTAMP(3),

    CONSTRAINT "ticket_ai_notes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ticket_ai_notes_ticketId_kind_createdAt_idx" ON "ticket_ai_notes"("ticketId", "kind", "createdAt");
