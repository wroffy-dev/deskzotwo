"use client";

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, CircleCheck, CircleX } from "lucide-react";
import type { LeadStatus } from "@prisma/client";
import { updateLeadStatus } from "@/actions/lead";
import { AnchoredPopover, insideAnchoredPopover } from "@/components/ui/anchored-popover";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { useWording } from "@/components/terms/wording-provider";
import { slot } from "@/lib/terms/dictionary";
import { cn } from "@/lib/utils";
import type { StageColor } from "@/lib/pipeline/rules";

/**
 * A lead's stage, the same everywhere (owner, 28 Nov 2026 — "same everywhere"): a ring that fills as the lead moves
 * through its pipeline's open stages, a tick for won and a cross for lost, in the stage's own colour (Settings →
 * Pipeline). Changed from one searchable menu — the lead's header (S opens it), a row of the Leads list, the stage
 * card and the path — and every move offers Undo. A stage that counts as lost or disqualified asks why first; the
 * move itself is `updateLeadStatus`, with every rule it has.
 */

export type StageOption = { id: string; label: string; status: LeadStatus; color: StageColor };

const NEEDS_REASON: LeadStatus[] = ["LOST", "DISQUALIFIED"];
const CLOSED: LeadStatus[] = ["WON", "LOST", "DISQUALIFIED"];
const TEXT: Record<StageColor, string> = {
  default: "text-subtle",
  blue: "text-info",
  amber: "text-warning",
  brand: "text-brand",
  green: "text-success",
  red: "text-danger",
};

/** The ring: how far through the open stages, or the closed stage's mark. `step` is 1-based; 0 when it isn't an open stage of these. */
export function StageRing({ stage, step, steps, className }: { stage: StageOption; step: number; steps: number; className?: string }) {
  const tone = TEXT[stage.color] ?? TEXT.default;
  if (stage.status === "WON") return <CircleCheck aria-hidden="true" className={cn("h-4 w-4 shrink-0", tone, className)} />;
  if (stage.status === "LOST" || stage.status === "DISQUALIFIED") return <CircleX aria-hidden="true" className={cn("h-4 w-4 shrink-0", tone, className)} />;
  // A filled wedge inside a faint ring — a pie drawn as a thick stroke on a circle of half the radius.
  const share = steps > 0 && step > 0 ? step / (steps + 1) : 0;
  const r = 3.5;
  const around = 2 * Math.PI * r;
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className={cn("h-4 w-4 shrink-0", tone, className)}>
      <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.35" />
      <circle cx="8" cy="8" r={r} fill="none" stroke="currentColor" strokeWidth={r * 2} strokeDasharray={`${around * share} ${around}`} transform="rotate(-90 8 8)" />
    </svg>
  );
}

/** Where a stage is among the open ones: 1-based, and how many there are. */
function stepOf(stages: StageOption[], stage: StageOption) {
  const open = stages.filter((s) => !CLOSED.includes(s.status));
  return { step: open.findIndex((s) => s.id === stage.id) + 1, steps: open.length };
}

/** The ring and the stage's name, read-only — a board card, the split list. */
export function StageTag({ stage, stages, lostReason, className }: { stage: StageOption; stages?: StageOption[]; lostReason?: string | null; className?: string }) {
  const { step, steps } = stepOf(stages ?? [stage], stage);
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1.5 text-[12.5px] text-text", className)} title={lostReason ? `Why: ${lostReason}` : undefined}>
      <StageRing stage={stage} step={step} steps={steps} />
      <span className="truncate">{stage.label}</span>
    </span>
  );
}

type StageApi = {
  current: StageOption;
  stages: StageOption[];
  pending: boolean;
  /** Ask for a move: straight away, or after the reason where the stage needs one. */
  choose: (stage: StageOption) => void;
  /** The menu's open state — one per lead, so S, the card's "Change" and the header open the same one. */
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
};

const StageContext = createContext<StageApi | null>(null);

/**
 * One lead's stage and how to move it, for every control of it on a page — the header, the path and the card share
 * the menu, the reason step and Undo. Children may be anything, server parts included.
 */
export function LeadStageProvider({ leadId, current, stages, children }: { leadId: string; current: StageOption; stages: StageOption[]; children: ReactNode }) {
  const router = useRouter();
  const w = useWording();
  const [pending, start] = useTransition();
  const [asking, setAsking] = useState<StageOption | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  // The stage it is at stays in the list even if it has since been retired, so the control shows the truth.
  const choices = useMemo(() => (stages.some((s) => s.id === current.id) ? stages : [current, ...stages]), [stages, current]);

  function move(to: StageOption, lostReason: string | undefined, from: StageOption | null) {
      start(async () => {
        const result = await updateLeadStatus({ leadId, stageId: to.id, lostReason }).catch(() => ({ ok: false as const, error: "Couldn't move it just now. Try again." }));
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        router.refresh();
        // Undo puts it back where it was — a move like any other, so its rules apply; what the move set going (an
        // automation, a notice) has gone already, and the timeline keeps both moves.
        if (from)
          toast.success(`Moved to ${to.label}.`, {
            action: { label: "Undo", onClick: () => move(from, undefined, null) },
          });
        else toast.info(`Back to ${to.label}.`);
      });
  }

  function choose(to: StageOption) {
      setMenuOpen(false);
      if (to.id === current.id) return;
      if (NEEDS_REASON.includes(to.status)) {
        setReason("");
        setReasonError(null);
        setAsking(to);
        return;
      }
      move(to, undefined, current);
  }

  const api: StageApi = { current, stages: choices, pending, choose, menuOpen, setMenuOpen };

  return (
    <StageContext.Provider value={api}>
      {children}
      {asking && (
        <Dialog open onClose={() => setAsking(null)} title={`Why is it ${asking.label.toLowerCase()}?`}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const why = reason.trim();
              if (!why) return setReasonError("Write the reason first.");
              const to = asking;
              setAsking(null);
              move(to, why, current);
            }}
          >
            <Input
              autoFocus
              value={reason}
              maxLength={500}
              aria-label="Reason"
              aria-invalid={!!reasonError}
              placeholder="Price too high"
              onChange={(e) => {
                setReason(e.target.value);
                setReasonError(null);
              }}
            />
            {reasonError && <p className="mt-1 text-xs text-danger">{reasonError}</p>}
            <p className="mt-2 text-xs text-subtle">
              {slot(w, "The reason stays on the lead and feeds the lost-deals reports.", "lead", "The reason stays on the {one:lower} and feeds the lost-deals reports.")}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setAsking(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" variant="danger">
                Move to {asking.label}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </StageContext.Provider>
  );
}

function useStage(): StageApi {
  const api = useContext(StageContext);
  if (!api) throw new Error("A stage control needs a LeadStageProvider around it.");
  return api;
}

/** Whether a key press is somebody typing, where a shortcut must not fire. */
function typing(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
}

/**
 * The button and its menu: the ring and the stage's name; a click — or S, where `shortcut` — opens a list to search,
 * open stages then closed, the arrows and Enter to choose, or a stage's number.
 */
export function StagePicker({ shortcut = false, size = "md" }: { shortcut?: boolean; size?: "sm" | "md" }) {
  const { current, stages, pending, choose, menuOpen, setMenuOpen } = useStage();
  const anchor = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState("");
  const [lit, setLit] = useState(0);
  const listId = useId();
  const { step, steps } = stepOf(stages, current);

  const words = query.trim().toLowerCase();
  const open = stages.filter((s) => !CLOSED.includes(s.status));
  const closed = stages.filter((s) => CLOSED.includes(s.status));
  const ordered = [...open, ...closed];
  const shown = ordered.filter((s) => !words || s.label.toLowerCase().includes(words));

  const openMenu = useCallback(() => {
    setQuery("");
    setLit(Math.max(0, shown.findIndex((s) => s.id === current.id)));
    setMenuOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- where the light starts, as the menu opens
  }, [current.id, setMenuOpen]);

  // S anywhere on the page, unless somebody is typing (the lead's header only).
  useEffect(() => {
    if (!shortcut) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "s" || e.metaKey || e.ctrlKey || e.altKey || typing(e) || document.querySelector("[role=dialog]")) return;
      e.preventDefault();
      openMenu();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [shortcut, openMenu]);

  // Closed by a click anywhere else.
  useEffect(() => {
    if (!menuOpen) return;
    const away = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (anchor.current?.contains(t) || insideAnchoredPopover(t)) return;
      setMenuOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [menuOpen, setMenuOpen]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setLit((i) => Math.min(i + 1, shown.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setLit((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (shown[lit]) choose(shown[lit]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setMenuOpen(false);
      anchor.current?.focus();
    } else if (/^[1-9]$/.test(e.key) && !query) {
      const pick = ordered[Number(e.key) - 1];
      if (pick) {
        e.preventDefault();
        choose(pick);
      }
    }
  };

  return (
    <>
      <button
        ref={anchor}
        type="button"
        disabled={pending}
        onClick={() => (menuOpen ? setMenuOpen(false) : openMenu())}
        aria-haspopup="listbox"
        aria-expanded={menuOpen}
        aria-label={`Stage: ${current.label}. Change the stage`}
        title={shortcut ? "Change the stage (S)" : "Change the stage"}
        className={cn(
          "group inline-flex max-w-full items-center gap-1.5 rounded-lg text-left transition-colors disabled:opacity-60",
          size === "md" ? "h-9 border border-line-strong bg-surface px-3 text-sm font-medium text-text hover:bg-surface-sunken" : "-mx-1.5 px-1.5 py-0.5 text-[12.5px] text-text hover:bg-surface-sunken",
        )}
      >
        <StageRing stage={current} step={step} steps={steps} />
        {/* A row keeps the name whole — the column is sized by it — the header may cut a long one. */}
        <span className={size === "sm" ? "whitespace-nowrap" : "truncate"}>{pending ? "Moving…" : current.label}</span>
        {shortcut ? (
          <kbd className="ml-0.5 rounded border border-line px-1 font-sans text-[10px] font-normal text-subtle max-md:hidden">S</kbd>
        ) : (
          <ChevronDown aria-hidden="true" className="h-3 w-3 shrink-0 text-subtle opacity-0 group-hover:opacity-100" />
        )}
      </button>
      <AnchoredPopover anchorRef={anchor} open={menuOpen} width={240} align={size === "md" ? "end" : "start"} maxHeight={360}>
        <div className="p-1" onKeyDown={onKeyDown}>
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLit(0);
            }}
            placeholder="Change stage…"
            aria-label="Search stages"
            aria-controls={listId}
            className="mb-1 w-full rounded-md border border-line bg-surface px-2 py-1.5 text-sm text-text outline-none focus:border-brand"
          />
          <ul id={listId} role="listbox" aria-label="Stages">
            {shown.map((s, i) => {
              const firstClosed = CLOSED.includes(s.status) && (i === 0 || !CLOSED.includes(shown[i - 1]!.status));
              const firstOpen = i === 0 && !CLOSED.includes(s.status);
              const at = stepOf(stages, s);
              return (
                <li key={s.id} role="presentation">
                  {(firstOpen || firstClosed) && <div className="px-2 pb-0.5 pt-1.5 text-[11px] text-subtle">{firstClosed ? "Closed" : "Open"}</div>}
                  <button
                    type="button"
                    role="option"
                    aria-selected={s.id === current.id}
                    onMouseEnter={() => setLit(i)}
                    onClick={() => choose(s)}
                    className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-text", i === lit && "bg-surface-sunken")}
                  >
                    <StageRing stage={s} step={at.step} steps={at.steps} />
                    <span className="min-w-0 flex-1 truncate">
                      {s.label}
                      {NEEDS_REASON.includes(s.status) ? "…" : ""}
                    </span>
                    {s.id === current.id ? <Check aria-hidden="true" className="h-3.5 w-3.5 text-brand" /> : !query && ordered.indexOf(s) < 9 && <kbd className="rounded border border-line px-1 font-sans text-[10px] text-subtle">{ordered.indexOf(s) + 1}</kbd>}
                  </button>
                </li>
              );
            })}
            {shown.length === 0 && <li className="px-2 py-1.5 text-sm text-subtle">No stage by that name.</li>}
          </ul>
        </div>
      </AnchoredPopover>
    </>
  );
}

/** "Change", opening the same menu — the stage card's. */
export function StageChangeLink() {
  const { setMenuOpen } = useStage();
  return (
    <button type="button" onClick={() => setMenuOpen(true)} className="text-xs text-brand hover:underline">
      Change
    </button>
  );
}

/** The ring of the lead's stage, for a card beside its name. */
export function CurrentStageRing() {
  const { current, stages } = useStage();
  const { step, steps } = stepOf(stages, current);
  return <StageRing stage={current} step={step} steps={steps} />;
}

/**
 * The path under the lead's title: its open stages in order, then Won — done ones ticked off in green, the one it is
 * at in its colour, a lost lead's red up to where it was lost. Click a step to move there.
 */
export function StagePath({ lostAt, daysInStage }: { lostAt?: string | null; daysInStage?: number | null }) {
  const { current, stages, pending, choose } = useStage();
  const open = stages.filter((s) => !CLOSED.includes(s.status));
  const won = stages.find((s) => s.status === "WON");
  const atIndex = open.findIndex((s) => s.id === current.id);
  const lost = current.status === "LOST" || current.status === "DISQUALIFIED";
  const lostIndex = lost ? open.findIndex((s) => s.label === lostAt) : -1;
  const isWon = current.status === "WON";
  const steps = [...open, ...(won ? [won] : [])];
  if (steps.length < 2) return null;
  return (
    // On a phone, full names in a row that slides, the stage it's at brought into view (owner, 29 Nov 2026): squeezed to
    // the width, they read "Ne… Co… Q…".
    <ol className="mt-3 flex w-full gap-0.5 max-md:-mx-4 max-md:w-[calc(100%+2rem)] max-md:overflow-x-auto max-md:px-4 max-md:pb-1" aria-label="Stage path">
      {steps.map((s, i) => {
        const here = s.id === current.id;
        const done = isWon ? true : lost ? i <= lostIndex : i < atIndex;
        const tone = here && !isWon ? "bg-brand text-white" : lost && done ? "bg-danger-bg text-danger" : done ? "bg-success-bg text-success" : "bg-surface-sunken text-muted hover:text-text";
        return (
          <li key={s.id} className="min-w-0 flex-1 max-md:flex-none" ref={here ? (el) => el?.scrollIntoView({ block: "nearest", inline: "center" }) : undefined}>
            <button
              type="button"
              disabled={pending || here}
              onClick={() => choose(s)}
              title={here ? (daysInStage != null ? `Here ${daysInStage} day${daysInStage === 1 ? "" : "s"}` : "The stage it is at") : `Move to ${s.label}`}
              aria-current={here ? "step" : undefined}
              className={cn(
                "block w-full truncate px-3 py-1.5 text-center text-xs font-medium transition-colors",
                i === 0 ? "rounded-l-md [clip-path:polygon(0_0,calc(100%-8px)_0,100%_50%,calc(100%-8px)_100%,0_100%)]" : "[clip-path:polygon(0_0,calc(100%-8px)_0,100%_50%,calc(100%-8px)_100%,0_100%,8px_50%)]",
                tone,
                here && isWon && "bg-success text-white",
              )}
            >
              {s.label}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** A row's stage on the Leads list: the picker, for one lead, on its own. */
export function LeadStageCell({ leadId, current, stages }: { leadId: string; current: StageOption; stages: StageOption[] }) {
  return (
    <LeadStageProvider leadId={leadId} current={current} stages={stages}>
      <StagePicker size="sm" />
    </LeadStageProvider>
  );
}
