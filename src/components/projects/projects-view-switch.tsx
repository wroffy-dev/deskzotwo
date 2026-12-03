"use client";

import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { GanttChart, LayoutGrid, Rows3 } from "lucide-react";
import { setProjectsView, type ProjectsView } from "@/actions/projects-view";
import { cn } from "@/lib/utils";

/** Board, List or Timeline on Projects (owner, 29 Nov 2026), remembered for next time. */
export function ProjectsViewSwitch({ view }: { view: ProjectsView }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const choose = (next: ProjectsView) => {
    if (next === view) return;
    start(async () => {
      await setProjectsView(next);
      const q = new URLSearchParams(params.toString());
      q.set("view", next);
      router.replace(`${pathname}?${q.toString()}`, { scroll: false });
      router.refresh();
    });
  };
  return (
    <div role="group" aria-label="Projects layout" className={cn("inline-flex h-8 shrink-0 items-center rounded-lg border border-line-strong bg-surface p-0.5", pending && "opacity-60")}>
      {(
        [
          ["board", "Board", LayoutGrid],
          ["list", "List", Rows3],
          ["timeline", "Timeline", GanttChart],
        ] as const
      ).map(([key, label, Icon]) => (
        <button
          key={key}
          type="button"
          title={label}
          aria-label={label}
          aria-pressed={view === key}
          onClick={() => choose(key)}
          className={cn("inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium", view === key ? "bg-surface-sunken text-text" : "text-muted hover:text-text")}
        >
          <Icon className="h-3.5 w-3.5" aria-hidden />
          {/* The icons alone where the header is narrow (owner, 29 Nov 2026: the switch ran off the edge). */}
          <span className="hidden xl:inline">{label}</span>
        </button>
      ))}
    </div>
  );
}
