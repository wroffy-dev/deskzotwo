-- Tasks given to more than one person (owner, 6 Dec 2026 — src/lib/tasks/assignees.ts): the others a task is
-- shared with besides its main assignee. One shared task: in each of their "My tasks", any of them may work it.
CREATE TABLE IF NOT EXISTS "task_co_assignees" (
    "taskId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_co_assignees_pkey" PRIMARY KEY ("taskId","userId")
);

CREATE INDEX IF NOT EXISTS "task_co_assignees_userId_idx" ON "task_co_assignees"("userId");

DO $$ BEGIN
    ALTER TABLE "task_co_assignees" ADD CONSTRAINT "task_co_assignees_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "task_co_assignees" ADD CONSTRAINT "task_co_assignees_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
