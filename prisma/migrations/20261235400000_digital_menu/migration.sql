-- Digital menu (owner, 5 Dec 2026 — Phase 0 D, src/lib/digital-menu): the items on a workspace's view-only menu, with
-- veg, non-veg or egg and whether they're sold out. Additive: a new table and type, nothing on items changes.
DO $$ BEGIN
    CREATE TYPE "MenuDiet" AS ENUM ('VEG', 'NON_VEG', 'EGG');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "digital_menu_items" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "diet" "MenuDiet",
    "soldOut" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    "addedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "digital_menu_items_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "digital_menu_items_itemId_key" ON "digital_menu_items"("itemId");

DO $$ BEGIN
    ALTER TABLE "digital_menu_items" ADD CONSTRAINT "digital_menu_items_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
