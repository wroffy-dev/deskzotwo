-- Installed elsewhere: who makes the product — "Adobe", "Sophos" (owner, 29 Nov 2026 — src/lib/customers/elsewhere.ts).
-- One nullable column; every entry already noted reads as no brand said.
ALTER TABLE "installed_elsewhere" ADD COLUMN IF NOT EXISTS "brand" TEXT;
