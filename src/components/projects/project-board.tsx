"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useFitToWindow } from "@/components/ui/use-fit-to-window";
import { useRouter } from "next/navigation";
import { CalendarDays, ChevronRight, FileText, Flag, MessageSquareText, Plus } from "lucide-react";
import type { ProjectStatus } from "@prisma/client";
import { moveProject, type ProjectCard } from "@/actions/project";
import { PROJECT_PIPELINE, projectHealthLabels, projectStatusLabels } from "@/lib/projects/status";
import { AvatarStack } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/card";
import { toast } from "@/components/ui/toast";
import { confirmAction } from "@/components/ui/confirm";
import { cn, formatCurrency } from "@/lib/utils";

/**
 * Projects › Board (owner, 29 Nov 2026): a column for each stage of the delivery pipeline, scrolling sideways, and
 * Completed, On hold and Cancelled folded at the end. A card is its customer, what it is, tasks done of all, the people
 * on it, its updates and documents, and when it's promised — red once late. Dragged to another column it moves there
 * at once, with Undo for a few seconds; Completed and Cancelled are asked first.
 */

const LIVE: ProjectStatus[] = PROJECT_PIPELINE.filter((s) => s !== "COMPLETED");
const FOLDED: ProjectStatus[] = ["COMPLETED", "ON_HOLD", "CANCELLED"];
const ASK_FIRST = new Set<ProjectStatus>(["COMPLETED", "CANCELLED"]);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (key: string) => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${Number(key.slice(8, 10))}`;

/** Tasks done of all, as a ring. */
function Ring({ done, total }: { done: number; total: number }) {
  const r = 7;
  const c = 2 * Math.PI * r;
  const share = total > 0 ? done / total : 0;
  return (
    <svg viewBox="0 0 18 18" className="h-4 w-4 -rotate-90" aria-hidden>
      <circle cx="9" cy="9" r={r} fill="none" stroke="currentColor" strokeWidth="2.5" className="text-line" />
      {share > 0 && <circle cx="9" cy="9" r={r} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeDasharray={`${share * c} ${c}`} className={share >= 1 ? "text-success" : "text-brand"} />}
    </svg>
  );
}

function Card({ card, today, dragging }: { card: ProjectCard; today: string; dragging: boolean }) {
  const closed = card.status === "COMPLETED" || card.status === "CANCELLED";
  const late = !closed && !!card.targetEndDate && card.targetEndDate < today;
  const percent = card.tasks.total > 0 ? Math.round((card.tasks.done / card.tasks.total) * 100) : null;
  return (
    <Link
      href={`/projects/${card.id}`}
      draggable={false}
      className={cn(
        "block rounded-xl border border-line bg-surface p-3.5 shadow-sm transition hover:border-line-strong hover:shadow-md",
        dragging && "opacity-40",
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="max-w-full truncate rounded-md bg-surface-sunken px-1.5 py-0.5 text-[11px] text-muted">{card.company}</span>
        {!closed && card.health !== "ON_TRACK" && (
          <Badge tone={card.health === "OFF_TRACK" ? "red" : "amber"}>
            <Flag className="h-3 w-3" aria-hidden />
            {projectHealthLabels[card.health]}
          </Badge>
        )}
      </div>
      <p className="mt-2 text-sm font-semibold text-text">{card.name}</p>
      {card.description && <p className="mt-0.5 line-clamp-2 text-xs text-muted">{card.description}</p>}
      <div className="mt-2.5 flex items-center justify-between text-xs">
        <span className="flex items-center gap-1.5 text-muted">
          <Ring done={card.tasks.done} total={card.tasks.total} />
          {card.tasks.total > 0 ? `${card.tasks.done}/${card.tasks.total} tasks` : "No tasks yet"}
        </span>
        {percent !== null && <span className="font-medium tabular-nums text-text">{percent}%</span>}
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-2.5">
        <AvatarStack users={card.people} size="xs" max={3} />
        <span className="flex items-center gap-2 text-[11px] text-muted">
          <span className="flex items-center gap-0.5" title={`${card.updates} updates`}>
            <MessageSquareText className="h-3 w-3" aria-hidden />
            {card.updates}
          </span>
          <span className="flex items-center gap-0.5" title={`${card.documents} documents`}>
            <FileText className="h-3 w-3" aria-hidden />
            {card.documents}
          </span>
          {card.targetEndDate && (
            <span className={cn("flex items-center gap-0.5 rounded-md px-1.5 py-0.5", late ? "bg-danger-bg text-danger" : "bg-surface-sunken")} title={late ? "Past its promised date" : "Promised"}>
              <CalendarDays className="h-3 w-3" aria-hidden />
              {short(card.targetEndDate)}
            </span>
          )}
        </span>
      </div>
    </Link>
  );
}

export function ProjectBoard({ cards: initial, today, canManage }: { cards: ProjectCard[]; today: string; canManage: boolean }) {
  const router = useRouter();
  const [cards, setCards] = useState(initial);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const boardHeight = useFitToWindow(boardRef, 16, 384);
  const [seen, setSeen] = useState(initial);
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<ProjectStatus | null>(null);
  const [open, setOpen] = useState<Set<ProjectStatus>>(new Set());
  // A fresh list from the server replaces what's on screen (a filter, or the page refreshed after a move).
  if (initial !== seen) {
    setSeen(initial);
    setCards(initial);
  }

  const place = (id: string, status: ProjectStatus) => setCards((all) => all.map((c) => (c.id === id ? { ...c, status } : c)));

  async function move(id: string, to: ProjectStatus) {
    const card = cards.find((c) => c.id === id);
    if (!card || card.status === to) return;
    if (ASK_FIRST.has(to)) {
      const yes = await confirmAction({
        title: `Mark ${card.name} ${projectStatusLabels[to].toLowerCase()}?`,
        message: to === "COMPLETED" ? "Everybody on it is told, and today is kept as the day it ended." : "Everybody on it is told. It can be moved back.",
        confirmLabel: to === "COMPLETED" ? "Mark completed" : "Cancel the project",
        danger: to === "CANCELLED",
      });
      if (!yes) return;
    }
    const from = card.status;
    place(id, to);
    const r = await moveProject(id, to);
    if (!r.ok) {
      place(id, from);
      toast.error(r.error);
      return;
    }
    toast.success(`${card.name} moved to ${projectStatusLabels[to]}.`, {
      action: {
        label: "Undo",
        onClick: async () => {
          place(id, from);
          const back = await moveProject(id, from);
          if (!back.ok) {
            place(id, to);
            toast.error(back.error);
          }
          router.refresh();
        },
      },
    });
    router.refresh();
  }

  const column = (status: ProjectStatus, folded: boolean) => {
    const inIt = cards.filter((c) => c.status === status);
    const shut = folded && !open.has(status);
    const toggle = () => setOpen((s) => new Set(s.has(status) ? [...s].filter((x) => x !== status) : [...s, status]));
    return (
      <section
        key={status}
        aria-label={projectStatusLabels[status]}
        className={cn(
          "flex h-full min-h-0 flex-shrink-0 flex-col rounded-2xl bg-surface-sunken/70 transition",
          shut ? "w-14" : "w-[19rem]",
          over === status && "ring-2 ring-brand",
        )}
        onDragOver={(e) => {
          if (!canManage || !dragged) return;
          e.preventDefault();
          if (over !== status) setOver(status);
        }}
        onDragLeave={() => setOver((o) => (o === status ? null : o))}
        onDrop={(e) => {
          e.preventDefault();
          setOver(null);
          const id = e.dataTransfer.getData("text/plain") || dragged;
          setDragged(null);
          if (id) void move(id, status);
        }}
      >
        {shut ? (
          <button type="button" onClick={toggle} className="flex h-full flex-col items-center gap-2 py-3 text-xs text-muted hover:text-text" aria-label={`Show ${projectStatusLabels[status]}`}>
            <ChevronRight className="h-4 w-4" aria-hidden />
            <span className="rounded-full bg-surface px-1.5 py-0.5 tabular-nums">{inIt.length}</span>
            <span className="[writing-mode:vertical-rl]">{projectStatusLabels[status]}</span>
          </button>
        ) : (
          <>
            <header className="flex items-center gap-2 px-3 pb-2 pt-3">
              <span className={cn("h-2 w-2 rounded-full", status === "PROPOSED" ? "border border-line-strong" : FOLDED.includes(status) ? "bg-subtle" : "bg-brand")} aria-hidden />
              <h2 className="text-sm font-medium text-text">{projectStatusLabels[status]}</h2>
              <span className="rounded-full bg-surface px-2 py-0.5 text-xs tabular-nums text-muted">{inIt.length}</span>
              <span className="ml-auto flex items-center gap-1">
                {canManage && !FOLDED.includes(status) && (
                  <Link href={`/projects/new?status=${status}`} aria-label={`New project in ${projectStatusLabels[status]}`} className="rounded-full p-1 text-muted hover:bg-surface hover:text-text">
                    <Plus className="h-4 w-4" aria-hidden />
                  </Link>
                )}
                {folded && (
                  <button type="button" onClick={toggle} className="rounded-full px-1.5 text-xs text-muted hover:text-text">
                    Fold
                  </button>
                )}
              </span>
            </header>
            <div className="relative min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-y-contain px-2 pb-3">
              {inIt.map((card) => (
                <div
                  key={card.id}
                  draggable={canManage}
                  onDragStart={(e) => {
                    setDragged(card.id);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", card.id);
                  }}
                  onDragEnd={() => {
                    setDragged(null);
                    setOver(null);
                  }}
                >
                  <Card card={card} today={today} dragging={dragged === card.id} />
                </div>
              ))}
              {inIt.length === 0 && <div className="rounded-xl border border-dashed border-line-strong/60 p-3 text-center text-xs text-subtle">{canManage ? "Drop a project here" : "None"}</div>}
            </div>
          </>
        )}
      </section>
    );
  };

  return (
    // Down to just above the window's bottom, measured (src/components/ui/use-fit-to-window.ts); scrolls only sideways.
    <div
      ref={boardRef}
      style={boardHeight ? { height: boardHeight } : undefined}
      className="relative -mb-4 flex h-[calc(100dvh-15rem)] min-h-96 gap-3 overflow-x-auto overflow-y-hidden overscroll-x-contain pb-3"
    >
      {LIVE.map((s) => column(s, false))}
      {FOLDED.map((s) => column(s, true))}
    </div>
  );
}

/**
 * Projects › List (owner, 29 Nov 2026 — "show the same info shown in board view in list view also"): a row a project with
 * everything its card says — the customer, a line of what it is, its stage and health, tasks done of all, the people on
 * it, updates and documents, the promised day (red once past) — and its value.
 */
export function ProjectList({ cards, today }: { cards: ProjectCard[]; today: string }) {
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      {cards.map((card) => {
        const closed = card.status === "COMPLETED" || card.status === "CANCELLED";
        const late = !closed && !!card.targetEndDate && card.targetEndDate < today;
        const percent = card.tasks.total > 0 ? Math.round((card.tasks.done / card.tasks.total) * 100) : null;
        return (
          <Link key={card.id} href={`/projects/${card.id}`} className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line px-4 py-3 last:border-0 hover:bg-surface-sunken">
            <div className="min-w-0 flex-1 basis-72">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[11px] text-subtle">{card.code}</span>
                <span className="text-sm font-semibold text-text">{card.name}</span>
                <Badge tone={closed ? (card.status === "COMPLETED" ? "green" : "default") : card.status === "ON_HOLD" ? "amber" : "blue"}>{projectStatusLabels[card.status]}</Badge>
                {!closed && card.health !== "ON_TRACK" && (
                  <Badge tone={card.health === "OFF_TRACK" ? "red" : "amber"}>
                    <Flag className="h-3 w-3" aria-hidden />
                    {projectHealthLabels[card.health]}
                  </Badge>
                )}
              </div>
              <p className="mt-0.5 truncate text-xs text-muted">
                {card.company}
                {card.type ? ` · ${card.type}` : ""}
                {card.manager ? ` · ${card.manager.name}` : ""}
                {card.description ? ` — ${card.description}` : ""}
              </p>
            </div>
            <AvatarStack users={card.people} size="sm" max={4} />
            <span className="flex w-36 items-center gap-1.5 text-xs text-muted">
              <Ring done={card.tasks.done} total={card.tasks.total} />
              {card.tasks.total > 0 ? `${card.tasks.done}/${card.tasks.total} tasks` : "No tasks yet"}
              {percent !== null && <span className="ml-auto font-medium tabular-nums text-text">{percent}%</span>}
            </span>
            <span className="flex items-center gap-2.5 text-[11px] text-muted">
              <span className="flex items-center gap-0.5" title={`${card.updates} updates`}>
                <MessageSquareText className="h-3.5 w-3.5" aria-hidden />
                {card.updates}
              </span>
              <span className="flex items-center gap-0.5" title={`${card.documents} documents`}>
                <FileText className="h-3.5 w-3.5" aria-hidden />
                {card.documents}
              </span>
            </span>
            <span className={cn("flex w-20 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px]", !card.targetEndDate ? "text-subtle" : late ? "bg-danger-bg text-danger" : "bg-surface-sunken text-muted")} title={late ? "Past its promised date" : "Promised"}>
              <CalendarDays className="h-3 w-3" aria-hidden />
              {card.targetEndDate ? short(card.targetEndDate) : "No date"}
            </span>
            <span className="w-24 text-right text-sm font-medium tabular-nums text-text">{card.value !== null ? formatCurrency(card.value) : ""}</span>
          </Link>
        );
      })}
    </div>
  );
}
