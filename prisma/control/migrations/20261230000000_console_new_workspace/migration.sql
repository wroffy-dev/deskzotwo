-- Staff set a workspace up from the console with a temporary owner password (src/actions/platform/console-new-workspace.ts).
ALTER TABLE "provisioning_jobs" ADD COLUMN "ownerMustChangePassword" BOOLEAN NOT NULL DEFAULT false;
