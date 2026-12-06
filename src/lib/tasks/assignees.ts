/**
 * Tasks given to more than one person (owner, 6 Dec 2026). One shared task: a main assignee (`assignedToUserId`)
 * and others besides it (`TaskCoAssignee`, prisma/schema.prisma). It is in each of their "My tasks", each is told
 * when it's given to them and when it's commented on, any of them may work it, and moving it to Done or Cancelled
 * closes it for all of them. Its XP goes to whichever of them finishes it (moveTask, src/lib/tasks/server.ts).
 *
 * Shared by the server and the task forms: nothing here reads the database.
 */

/** How many people a task may be shared with besides its main assignee. */
export const CO_ASSIGNEES_MAX = 10;

export const TOO_MANY_ASSIGNEES = `A task can be shared with at most ${CO_ASSIGNEES_MAX} people besides its assignee.`;

/**
 * The main assignee and the others as a form sent them, tidied: each person once, the main one not among the
 * others, and with no main one the first of the others taking that place — a shared task always has one.
 */
export function tidyAssignees(main: string | null | undefined, others: readonly (string | null | undefined)[] | undefined): { main: string | null; others: string[] } {
  const list = [...new Set((others ?? []).filter((id): id is string => typeof id === "string" && id.length > 0))];
  const first = main || list[0] || null;
  return { main: first, others: list.filter((id) => id !== first) };
}

/** A task as far as who it's given to: its main assignee and, where read, the others. */
export type AssignedShape = { assignedToUserId: string | null; coAssignees?: readonly { userId: string }[] };

/** Whether a task is given to this person — as its main assignee or as one of the others. */
export function isAssigned(task: AssignedShape, userId: string): boolean {
  return task.assignedToUserId === userId || (task.coAssignees ?? []).some((c) => c.userId === userId);
}
