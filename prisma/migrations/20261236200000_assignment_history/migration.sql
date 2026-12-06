-- Who looked after a company, customer or lead, and when that changed (owner, 6 Dec 2026 — src/lib/assignments/history.ts).
-- Written by the database itself, so every way an assignment changes is kept: by hand, in bulk, an import, a merge, an
-- automation, a person leaving. Who made the change is matched from the audit log as the history is read.
CREATE TABLE IF NOT EXISTS "assignment_changes" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "fromUserId" TEXT,
    "toUserId" TEXT,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assignment_changes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "assignment_changes_entity_check" CHECK ("entityType" IN ('COMPANY', 'LEAD')),
    CONSTRAINT "assignment_changes_role_check" CHECK ("role" IN ('ACCOUNT_MANAGER', 'RENEWAL_MANAGER', 'CALLER', 'SIDE_MANAGER', 'DEAL_OWNER'))
);
CREATE INDEX IF NOT EXISTS "assignment_changes_entityType_entityId_changedAt_idx" ON "assignment_changes"("entityType", "entityId", "changedAt");

-- A company: its account manager, renewal manager, caller and second-side manager.
CREATE OR REPLACE FUNCTION "assignment_changes_company"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."ownerUserId" IS NOT NULL THEN INSERT INTO "assignment_changes" ("entityType", "entityId", "role", "toUserId") VALUES ('COMPANY', NEW."id", 'ACCOUNT_MANAGER', NEW."ownerUserId"); END IF;
    IF NEW."renewalManagerId" IS NOT NULL THEN INSERT INTO "assignment_changes" ("entityType", "entityId", "role", "toUserId") VALUES ('COMPANY', NEW."id", 'RENEWAL_MANAGER', NEW."renewalManagerId"); END IF;
    IF NEW."assignedToUserId" IS NOT NULL THEN INSERT INTO "assignment_changes" ("entityType", "entityId", "role", "toUserId") VALUES ('COMPANY', NEW."id", 'CALLER', NEW."assignedToUserId"); END IF;
    IF NEW."sideOwnerUserId" IS NOT NULL THEN INSERT INTO "assignment_changes" ("entityType", "entityId", "role", "toUserId") VALUES ('COMPANY', NEW."id", 'SIDE_MANAGER', NEW."sideOwnerUserId"); END IF;
    RETURN NULL;
  END IF;
  IF NEW."ownerUserId" IS DISTINCT FROM OLD."ownerUserId" THEN INSERT INTO "assignment_changes" ("entityType", "entityId", "role", "fromUserId", "toUserId") VALUES ('COMPANY', NEW."id", 'ACCOUNT_MANAGER', OLD."ownerUserId", NEW."ownerUserId"); END IF;
  IF NEW."renewalManagerId" IS DISTINCT FROM OLD."renewalManagerId" THEN INSERT INTO "assignment_changes" ("entityType", "entityId", "role", "fromUserId", "toUserId") VALUES ('COMPANY', NEW."id", 'RENEWAL_MANAGER', OLD."renewalManagerId", NEW."renewalManagerId"); END IF;
  IF NEW."assignedToUserId" IS DISTINCT FROM OLD."assignedToUserId" THEN INSERT INTO "assignment_changes" ("entityType", "entityId", "role", "fromUserId", "toUserId") VALUES ('COMPANY', NEW."id", 'CALLER', OLD."assignedToUserId", NEW."assignedToUserId"); END IF;
  IF NEW."sideOwnerUserId" IS DISTINCT FROM OLD."sideOwnerUserId" THEN INSERT INTO "assignment_changes" ("entityType", "entityId", "role", "fromUserId", "toUserId") VALUES ('COMPANY', NEW."id", 'SIDE_MANAGER', OLD."sideOwnerUserId", NEW."sideOwnerUserId"); END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS "assignment_changes_company" ON "companies";
CREATE TRIGGER "assignment_changes_company" AFTER INSERT OR UPDATE OF "ownerUserId", "renewalManagerId", "assignedToUserId", "sideOwnerUserId" ON "companies"
  FOR EACH ROW EXECUTE FUNCTION "assignment_changes_company"();

-- A lead: its deal owner. (Its account manager is its company's, kept above.)
CREATE OR REPLACE FUNCTION "assignment_changes_lead"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."ownerUserId" IS NOT NULL THEN INSERT INTO "assignment_changes" ("entityType", "entityId", "role", "toUserId") VALUES ('LEAD', NEW."id", 'DEAL_OWNER', NEW."ownerUserId"); END IF;
    RETURN NULL;
  END IF;
  IF NEW."ownerUserId" IS DISTINCT FROM OLD."ownerUserId" THEN INSERT INTO "assignment_changes" ("entityType", "entityId", "role", "fromUserId", "toUserId") VALUES ('LEAD', NEW."id", 'DEAL_OWNER', OLD."ownerUserId", NEW."ownerUserId"); END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS "assignment_changes_lead" ON "leads";
CREATE TRIGGER "assignment_changes_lead" AFTER INSERT OR UPDATE OF "ownerUserId" ON "leads"
  FOR EACH ROW EXECUTE FUNCTION "assignment_changes_lead"();
