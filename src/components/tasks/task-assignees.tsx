import type { ReactNode } from "react";
import { Avatar, AvatarStack, type AvatarSize } from "@/components/ui/avatar";

type Person = { id: string; name: string; photoUpdatedAt: Date | string | null };

/** A task as far as who it's given to: its main assignee and the others it's shared with, where read. */
export type AssigneesShape = { assignedTo: Person | null; coAssignees?: readonly { user: Person }[] };

/** Everybody a task is given to, its main assignee first (owner, 6 Dec 2026 — src/lib/tasks/assignees.ts). */
export function assigneesOf(task: AssigneesShape): Person[] {
  return [...(task.assignedTo ? [task.assignedTo] : []), ...(task.coAssignees ?? []).map((c) => c.user)];
}

/**
 * Who a task is given to, as the lists show it: one person by face and name; a shared task by its people's faces,
 * the main assignee's name and "+N" — every name in its title. `names` off shows the faces only, as the board does.
 */
export function TaskAssignees({
  task,
  size = "xs",
  names = true,
  empty = null,
  className = "",
}: {
  task: AssigneesShape;
  size?: AvatarSize;
  names?: boolean;
  /** What stands in for nobody. */
  empty?: ReactNode;
  className?: string;
}) {
  const people = assigneesOf(task);
  if (people.length === 0) return <>{empty}</>;
  const [first, ...rest] = people;
  if (rest.length === 0) {
    return (
      <span className={`inline-flex min-w-0 items-center gap-1.5 ${className}`} title={names ? undefined : first!.name}>
        <Avatar user={first} size={size} />
        {names ? <span className="truncate">{first!.name}</span> : <span className="sr-only">{first!.name}</span>}
      </span>
    );
  }
  const everyone = people.map((p) => p.name).join(", ");
  return (
    <span className={`inline-flex min-w-0 items-center gap-1.5 ${className}`} title={`Shared: ${everyone}`}>
      <AvatarStack users={people} size={size} max={3} />
      {names ? (
        <span className="truncate">
          {first!.name} <span className="text-subtle">+{rest.length}</span>
          <span className="sr-only">, shared with {rest.map((p) => p.name).join(", ")}</span>
        </span>
      ) : (
        <span className="sr-only">Shared: {everyone}</span>
      )}
    </span>
  );
}
