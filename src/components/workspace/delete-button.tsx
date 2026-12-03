"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { deleteWorkbook } from "@/actions/workspace";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import { toast } from "@/components/ui/toast";

/**
 * Delete a Smart List (owner, 30 Nov 2026: "smart list delete option for admin") — on its page and on the Smart Lists
 * page, for its owner and for whoever may manage every list (`workspace.manageAny`). It was only at the foot of the Edit
 * page. The server asks again (`deleteWorkbook`). "icon": a small bin, for a card or a table row.
 */
export function DeleteWorkbookButton({ id, name, ownRows = false, variant = "button" }: { id: string; name: string; ownRows?: boolean; variant?: "button" | "icon" }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const remove = async () => {
    const ok = await confirmAction({
      title: `Delete "${name}"?`,
      message: ownRows ? "Its rows, their values and pages go with it. This can't be undone." : "The companies in it aren't affected — only the saved list, its columns and views go. This can't be undone.",
      confirmLabel: "Delete list",
      danger: true,
    });
    if (!ok) return;
    startTransition(async () => {
      const r = await deleteWorkbook(id);
      if (!r.ok) return void toast.error(r.error);
      toast.success(`"${name}" deleted`);
      router.push("/smart-lists");
      router.refresh();
    });
  };

  if (variant === "icon") {
    return (
      <button
        type="button"
        disabled={pending}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          void remove();
        }}
        aria-label={`Delete ${name}`}
        title="Delete this list"
        className="rounded-base p-1.5 text-subtle hover:bg-danger-bg hover:text-danger disabled:opacity-50"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    );
  }
  return (
    <Button variant="secondary" disabled={pending} onClick={() => void remove()} className="text-danger">
      <Trash2 className="mr-1.5 h-3.5 w-3.5" />
      {pending ? "Deleting…" : "Delete"}
    </Button>
  );
}
