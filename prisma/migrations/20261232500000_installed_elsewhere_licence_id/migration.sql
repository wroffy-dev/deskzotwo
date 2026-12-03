-- Installed elsewhere: the customer's own number for a product with its maker — an Adobe VIP number, a Microsoft tenant ID
-- (owner, 30 Nov 2026 — src/lib/customers/elsewhere.ts). One nullable column; every entry already noted reads as none said.
ALTER TABLE "installed_elsewhere" ADD COLUMN IF NOT EXISTS "licenceId" TEXT;
