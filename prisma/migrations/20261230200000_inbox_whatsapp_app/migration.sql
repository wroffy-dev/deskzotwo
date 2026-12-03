-- A WhatsApp Business app number connected to the Customer inbox (Meta's coexistence), and its replies from the phone.
ALTER TABLE "conversation_messages" ADD COLUMN "fromPhoneApp" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "inbox_whatsapp_links" (
    "id" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "wabaId" TEXT NOT NULL,
    "tokenCipher" TEXT NOT NULL,
    "connectedById" TEXT,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inbox_whatsapp_links_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "inbox_whatsapp_links_channelId_key" ON "inbox_whatsapp_links"("channelId");

ALTER TABLE "inbox_whatsapp_links" ADD CONSTRAINT "inbox_whatsapp_links_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "inbox_channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;
