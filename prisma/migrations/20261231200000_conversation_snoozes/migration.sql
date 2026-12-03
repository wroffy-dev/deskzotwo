-- A conversation snoozed out of the open lists until a time, or until the customer writes (src/lib/inbox/server.ts).
CREATE TABLE "conversation_snoozes" (
    "conversationId" TEXT NOT NULL,
    "until" TIMESTAMP(3) NOT NULL,
    "byUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversation_snoozes_pkey" PRIMARY KEY ("conversationId")
);

CREATE INDEX "conversation_snoozes_until_idx" ON "conversation_snoozes"("until");

ALTER TABLE "conversation_snoozes" ADD CONSTRAINT "conversation_snoozes_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
