-- A product or order custom field that belongs to some brands only (owner, 29 Nov 2026 — src/lib/custom-fields/server.ts).
-- No row: every brand. A new table; the definitions table is untouched.
CREATE TABLE "custom_field_brands" (
    "definitionId" TEXT NOT NULL,
    "brandIds" TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "custom_field_brands_pkey" PRIMARY KEY ("definitionId")
);

ALTER TABLE "custom_field_brands" ADD CONSTRAINT "custom_field_brands_definitionId_fkey" FOREIGN KEY ("definitionId") REFERENCES "custom_field_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
