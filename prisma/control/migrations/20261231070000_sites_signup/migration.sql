-- Deskzo Sites: the design chosen at signup, kept from the form to the workspace's setup
-- (src/actions/platform/signup.ts, src/lib/platform/provisioning.ts).
ALTER TABLE "pending_signups" ADD COLUMN "siteTemplateVersionId" TEXT;
ALTER TABLE "provisioning_jobs" ADD COLUMN "siteTemplateVersionId" TEXT;
