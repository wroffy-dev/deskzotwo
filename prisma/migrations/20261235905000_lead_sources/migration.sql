-- Lead sources each workspace manages (owner, 6 Dec 2026 — Settings › Lead sources, src/lib/leads/source-options.ts).
-- Deskzo's own sources become the starting list, with fixed ids; a lead keeps its channel (`source`) and gains the source it
-- was given from the list, null on every lead made before, which reads as its channel's. leads."sourceOptionId" is read by
-- name, and listed in NOT_YET_EVERYWHERE (src/lib/tenancy/clients.ts) until every workspace has it.
CREATE TABLE "lead_source_options" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "LeadSource" NOT NULL,
    "builtIn" BOOLEAN NOT NULL DEFAULT false,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lead_source_options_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "lead_source_options_name_key" ON "lead_source_options"("name");

ALTER TABLE "leads" ADD COLUMN "sourceOptionId" TEXT;

ALTER TABLE "leads" ADD CONSTRAINT "leads_sourceOptionId_fkey" FOREIGN KEY ("sourceOptionId") REFERENCES "lead_source_options"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "leads_sourceOptionId_idx" ON "leads"("sourceOptionId");

INSERT INTO "lead_source_options" ("id", "name", "kind", "builtIn", "sortOrder", "updatedAt") VALUES
    ('lsrc_website', 'Website', 'WEBSITE', true, 10, CURRENT_TIMESTAMP),
    ('lsrc_referral', 'Referral', 'REFERRAL', true, 20, CURRENT_TIMESTAMP),
    ('lsrc_linkedin', 'LinkedIn', 'LINKEDIN', true, 30, CURRENT_TIMESTAMP),
    ('lsrc_calling', 'Outbound call', 'CALLING', true, 40, CURRENT_TIMESTAMP),
    ('lsrc_email', 'Email', 'EMAIL', true, 50, CURRENT_TIMESTAMP),
    ('lsrc_event', 'Event', 'EVENT', true, 60, CURRENT_TIMESTAMP),
    ('lsrc_partner', 'Partner', 'PARTNER', true, 70, CURRENT_TIMESTAMP),
    ('lsrc_advertisement', 'Advertisement', 'ADVERTISEMENT', true, 80, CURRENT_TIMESTAMP),
    ('lsrc_existing_customer', 'Existing customer', 'EXISTING_CUSTOMER', true, 90, CURRENT_TIMESTAMP),
    ('lsrc_walk_in', 'Walk-in', 'WALK_IN', true, 100, CURRENT_TIMESTAMP),
    ('lsrc_digital_card', 'Digital card', 'DIGITAL_CARD', true, 110, CURRENT_TIMESTAMP),
    ('lsrc_whatsapp', 'WhatsApp', 'WHATSAPP', true, 120, CURRENT_TIMESTAMP),
    ('lsrc_live_chat', 'Website chat', 'LIVE_CHAT', true, 130, CURRENT_TIMESTAMP),
    ('lsrc_indiamart', 'IndiaMART', 'INDIAMART', true, 140, CURRENT_TIMESTAMP),
    ('lsrc_justdial', 'JustDial', 'JUSTDIAL', true, 150, CURRENT_TIMESTAMP),
    ('lsrc_ninety_nine_acres', '99acres', 'NINETY_NINE_ACRES', true, 160, CURRENT_TIMESTAMP),
    ('lsrc_magicbricks', 'MagicBricks', 'MAGICBRICKS', true, 170, CURRENT_TIMESTAMP),
    ('lsrc_housing', 'Housing.com', 'HOUSING', true, 180, CURRENT_TIMESTAMP),
    ('lsrc_other', 'Other', 'OTHER', true, 190, CURRENT_TIMESTAMP),
    ('lsrc_support', 'Support team', 'SUPPORT', true, 200, CURRENT_TIMESTAMP);
