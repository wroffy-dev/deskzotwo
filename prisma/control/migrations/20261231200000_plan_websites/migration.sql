-- Websites: how many websites (Deskzo Sites) a workspace may have (owner, 6 Dec 2026). Every plan sold includes
-- one, existing ones too; staff raise it on a plan, or for one workspace. Null: no limit.

-- AlterTable
ALTER TABLE "plans" ADD COLUMN     "websites" INTEGER DEFAULT 0;

-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "websiteOverride" INTEGER;

-- Written by hand: limits are never negative.
ALTER TABLE "plans"
  ADD CONSTRAINT "plans_websites_not_negative" CHECK ("websites" IS NULL OR "websites" >= 0);
ALTER TABLE "tenants"
  ADD CONSTRAINT "tenants_website_override_not_negative" CHECK ("websiteOverride" IS NULL OR "websiteOverride" >= 0);

-- Written by hand: every edition includes one website; the plans never sold (the installation's own workspace,
-- staff test workspaces) have no limit; an add-on adds none until staff give it some.
UPDATE "plans" SET "websites" = 1 WHERE "kind" = 'EDITION';
UPDATE "plans" SET "websites" = NULL WHERE "kind" = 'INTERNAL';
