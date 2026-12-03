"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { CompanyLink } from "@/components/companies/company-link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, MoreHorizontal, Printer, RefreshCw, Video } from "lucide-react";
import { syncMyCalendar, type CalendarFeedView, type CalendarSummary, type MyEvent } from "@/actions/calendar";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { OutboundLink } from "@/components/ui/outbound-link";
import { useClock } from "@/components/time/clock-provider";
import { CalendarNotice } from "@/components/calendar/calendar-notice";
import { ScheduleMeetingButton } from "@/components/calendar/schedule-meeting-button";
import { MeetingActions } from "@/components/calendar/meeting-actions";
import { CalendarFeedButton } from "@/components/calendar/calendar-feed";
import { addDays, dayLabel, spanLabel } from "@/lib/calendar/days";
import { ITEM_KIND_LABELS } from "@/lib/calendar/items";
import { formatCalendarDay } from "@/lib/time/zone";
import { cn } from "@/lib/utils";

const CALENDAR_OF = { MICROSOFT: "Outlook calendar", GOOGLE: "Google Calendar", ZOHO: "Zoho Calendar" } as const;
const HOUR_PX = 48;
const MINUTE = 60_000;
/** A page opened after this long without a sync asks for one. */
const STALE_MS = 2 * MINUTE;

const RESPONSE: Record<string, string> = { accepted: "accepted", declined: "declined", tentative: "maybe", none: "hasn't replied" };

function ago(iso: string | null, now: number): string {
  if (!iso) return "not synced yet";
  const minutes = Math.round((now - new Date(iso).getTime()) / MINUTE);
  if (minutes < 1) return "synced just now";
  if (minutes < 60) return `synced ${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `synced ${hours} h ago` : "synced over a day ago";
}

/**
 * A person's own calendar, a week at a time (a day at a time down the page on a phone) or as the next
 * fortnight's list — their connected calendar's meetings or Deskzo's own, and their tasks, visits, leave,
 * holidays and bookings beside them, read-only. Opened after a while away, a connected calendar asks for
 * a sync and shows what came back.
 */
export function CalendarBoard({
  summary,
  events,
  feed,
  firstDay,
  days,
  view,
  today,
  canSchedule,
}: {
  summary: CalendarSummary;
  events: MyEvent[];
  /** The person's subscribe link, when the page is theirs to see. */
  feed: CalendarFeedView | null;
  firstDay: string;
  days: number;
  view: "week" | "agenda";
  today: string;
  /** Holds "Schedule meetings": the button, and Reschedule on their own meetings. */
  canSchedule: boolean;
}) {
  const router = useRouter();
  const clock = useClock();
  const [open, setOpen] = useState<MyEvent | null>(null);
  const [syncing, startSync] = useTransition();
  const [syncError, setSyncError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const ready = summary.state === "ready";
  // Deskzo's own calendar stands in for a missing or broken connection: only "off" and viewing-as stop the page.
  const usable = summary.state !== "off" && summary.state !== "viewing-as";
  const lastSynced = summary.state === "ready" ? summary.lastSyncedAt : null;

  function sync() {
    setSyncError(null);
    startSync(async () => {
      const done = await syncMyCalendar();
      if (!done.ok) setSyncError(done.error);
      setNow(Date.now());
      router.refresh();
    });
  }

  // Back after a while: bring the calendar up to date once, quietly.
  const asked = useRef(false);
  useEffect(() => {
    if (!ready || asked.current) return;
    if (lastSynced && Date.now() - new Date(lastSynced).getTime() < STALE_MS) return;
    asked.current = true;
    syncMyCalendar().then((done) => {
      setNow(Date.now());
      if (done.ok) router.refresh();
    });
  }, [ready, lastSynced, router]);

  const keys = Array.from({ length: days }, (_, i) => addDays(firstDay, i));
  const last = keys[keys.length - 1]!;
  const step = view === "week" ? 7 : 14;
  const href = (week: string, v = view) => `/calendar?week=${week}${v === "agenda" ? "&view=agenda" : ""}`;
  const onDay = (key: string) => events.filter((e) => (e.allDay ? e.startsAt.slice(0, 10) <= key && key < e.endsAt.slice(0, 10) : clock.dateKey(new Date(e.startsAt)) <= key && key <= clock.dateKey(new Date(new Date(e.endsAt).getTime() - 1))));

  return (
    <div>
      <div className="flex items-start justify-between gap-3 md:flex-wrap">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold text-text">Calendar</h1>
          <p className="mt-1 text-sm text-muted">
            {summary.state === "ready" ? (
              <>
                Your {CALENDAR_OF[summary.provider]} · {summary.mailbox} · {syncing ? "syncing…" : ago(summary.lastSyncedAt, now)}
              </>
            ) : usable ? (
              "Your meetings in Deskzo, with your tasks, visits, leave and holidays."
            ) : (
              "Your own calendar, kept in step with Outlook, Google Calendar or Zoho Calendar."
            )}
          </p>
          {(syncError || (summary.state === "ready" && summary.lastError)) && <p className="mt-1 text-xs text-warning">{syncError ?? (summary.state === "ready" ? summary.lastError : null)}</p>}
        </div>
        {/* On a phone (owner, 29 Nov 2026), a Meeting button beside the title, and Sync, Subscribe and Print under ⋯. */}
        {usable && (
          <div className="flex shrink-0 items-center gap-1.5 md:hidden">
            <details className="relative">
              <summary aria-label="More" className="inline-flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded-lg border border-line text-muted [&::-webkit-details-marker]:hidden">
                <MoreHorizontal className="h-4 w-4" aria-hidden />
              </summary>
              <div className="absolute right-0 z-20 mt-1 flex w-44 flex-col items-start gap-1 rounded-xl border border-line bg-surface p-1.5 shadow-lg">
                {ready && (
                  <Button variant="ghost" size="sm" onClick={sync} disabled={syncing}>
                    <RefreshCw className={cn("h-3.5 w-3.5", syncing && "animate-spin")} />
                    Sync
                  </Button>
                )}
                {feed && <CalendarFeedButton feed={feed} />}
                <a
                  href={`/calendar/print?week=${firstDay}${view === "agenda" ? "&view=agenda" : ""}`}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-text hover:bg-surface-sunken"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden />
                  Print
                </a>
              </div>
            </details>
            {canSchedule && <ScheduleMeetingButton record={null} variant="primary" size="sm" label="Meeting" />}
          </div>
        )}
        {usable && (
          <div className="hidden flex-wrap items-center gap-2 md:flex">
            {ready && (
              <Button variant="ghost" size="sm" onClick={sync} disabled={syncing} aria-label="Sync now">
                <RefreshCw className={cn("h-3.5 w-3.5", syncing && "animate-spin")} />
                Sync
              </Button>
            )}
            {feed && <CalendarFeedButton feed={feed} />}
            <a
              href={`/calendar/print?week=${firstDay}${view === "agenda" ? "&view=agenda" : ""}`}
              target="_blank"
              rel="noopener"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-text hover:bg-surface-sunken"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden />
              Print
            </a>
            {canSchedule && <ScheduleMeetingButton record={null} variant="primary" />}
          </div>
        )}
      </div>

      {!usable ? (
        <div className="mt-6">
          <CalendarNotice summary={summary} />
        </div>
      ) : (
        <>
          {!ready && summary.state !== "app-missing" && (
            <div className="mt-4">
              <CalendarNotice summary={summary} compact deskzo />
            </div>
          )}
          <div className="mt-5 flex items-center justify-between gap-2 md:flex-wrap">
            <div className="flex min-w-0 items-center gap-1">
              <Link href={href(addDays(firstDay, -step))} aria-label={view === "week" ? "Previous week" : "Earlier"} className="rounded-lg p-1.5 text-muted hover:bg-surface-sunken hover:text-text">
                <ChevronLeft className="h-4 w-4" />
              </Link>
              <Link href={href(today)} className="rounded-lg border border-line px-2.5 py-1 text-xs text-text hover:bg-surface-sunken">
                Today
              </Link>
              <Link href={href(addDays(firstDay, step))} aria-label={view === "week" ? "Next week" : "Later"} className="rounded-lg p-1.5 text-muted hover:bg-surface-sunken hover:text-text">
                <ChevronRight className="h-4 w-4" />
              </Link>
              {/* The year is left off on a phone, so the dates and the view switch share one row. */}
              <span className="ml-1 truncate text-sm font-medium text-text md:ml-2">
                <span className="md:hidden">{spanLabel(firstDay, last).replace(/ \d{4}$/, "")}</span>
                <span className="max-md:hidden">{spanLabel(firstDay, last)}</span>
              </span>
            </div>
            <div className="flex shrink-0 rounded-lg border border-line p-0.5 text-xs" role="group" aria-label="View">
              <Link href={href(firstDay, "week")} aria-current={view === "week" ? "page" : undefined} className={cn("rounded-md px-2.5 py-1", view === "week" ? "bg-surface-sunken text-text" : "text-muted hover:text-text")}>
                Week
              </Link>
              <Link href={href(firstDay, "agenda")} aria-current={view === "agenda" ? "page" : undefined} className={cn("rounded-md px-2.5 py-1", view === "agenda" ? "bg-surface-sunken text-text" : "text-muted hover:text-text")}>
                Agenda
              </Link>
            </div>
          </div>

          {view === "week" && (
            <div className="mt-3 hidden md:block">
              <WeekGrid keys={keys} today={today} onDay={onDay} onOpen={setOpen} />
            </div>
          )}
          {view === "week" && <WeekStrip keys={keys} today={today} onDay={onDay} />}
          <div className={cn("mt-3", view === "week" && "md:hidden")}>
            <Agenda keys={keys} today={today} onDay={onDay} onOpen={setOpen} />
          </div>
        </>
      )}

      {open && <EventDetails event={open} now={now} canReschedule={canSchedule} onClose={() => setOpen(null)} />}
    </div>
  );
}

type DayProps = { keys: string[]; today: string; onDay: (key: string) => MyEvent[]; onOpen: (e: MyEvent) => void };

function EventChip({ e, onOpen, className, style }: { e: MyEvent; onOpen: (e: MyEvent) => void; className?: string; style?: React.CSSProperties }) {
  const clock = useClock();
  return (
    <button
      type="button"
      onClick={() => onOpen(e)}
      style={style}
      className={cn(
        "overflow-hidden rounded-md border px-1.5 py-0.5 text-left text-[11px] leading-tight",
        e.status === "CANCELLED"
          ? "border-line bg-surface-sunken text-subtle line-through"
          : e.kind !== "meeting"
            ? "border-dashed border-line-strong bg-surface-sunken text-muted"
            : e.record || e.native
              ? "border-brand/40 bg-brand-subtle text-brand"
              : "border-line-strong bg-surface text-text",
        className,
      )}
      title={e.title}
    >
      <span className="block truncate font-medium">{e.title}</span>
      {!e.allDay && <span className="block truncate opacity-80">{clock.time(e.startsAt)}</span>}
    </button>
  );
}

/** Seven columns of a day each, scrolled to the working day; overlapping events side by side. */
function WeekGrid({ keys, today, onDay, onOpen }: DayProps) {
  const clock = useClock();
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 7 * HOUR_PX;
  }, []);
  const allDay = keys.map((k) => onDay(k).filter((e) => e.allDay));
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      <div className="grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] border-b border-line">
        <div />
        {keys.map((k) => (
          <div key={k} className={cn("border-l border-line px-2 py-1.5 text-xs", k === today ? "font-semibold text-brand" : "text-muted")}>
            {dayLabel(k)}
          </div>
        ))}
      </div>
      {allDay.some((x) => x.length) && (
        <div className="grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] border-b border-line">
          <div className="px-1 py-1 text-[10px] text-subtle">All day</div>
          {allDay.map((list, i) => (
            <div key={keys[i]} className="space-y-0.5 border-l border-line p-0.5">
              {list.map((e) => (
                <EventChip key={e.id} e={e} onOpen={onOpen} className="w-full" />
              ))}
            </div>
          ))}
        </div>
      )}
      <div ref={scroller} className="max-h-[36rem] overflow-y-auto">
        <div className="relative grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]" style={{ height: 24 * HOUR_PX }}>
          <div className="relative">
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} className="absolute right-1.5 -translate-y-1/2 text-[10px] text-subtle" style={{ top: h * HOUR_PX }}>
                {h === 0 ? "" : h < 12 ? `${h} am` : h === 12 ? "12 pm" : `${h - 12} pm`}
              </span>
            ))}
          </div>
          {keys.map((k) => {
            const start = clock.startOfDay(k)!.getTime();
            const timed = onDay(k).filter((e) => !e.allDay).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
            // Lanes: each event takes the first lane free when it starts.
            const ends: number[] = [];
            const lanes = timed.map((e) => {
              const s = new Date(e.startsAt).getTime();
              let lane = ends.findIndex((end) => end <= s);
              if (lane < 0) lane = ends.length;
              ends[lane] = new Date(e.endsAt).getTime();
              return lane;
            });
            const width = 100 / Math.max(1, ends.length);
            return (
              <div key={k} className={cn("relative border-l border-line", k === today && "bg-brand/[0.03]")}>
                {Array.from({ length: 24 }, (_, h) => (
                  <span key={h} className="absolute inset-x-0 border-t border-line/70" style={{ top: h * HOUR_PX }} aria-hidden />
                ))}
                {timed.map((e, i) => {
                  const from = Math.max(0, (new Date(e.startsAt).getTime() - start) / MINUTE);
                  const to = Math.min(24 * 60, (new Date(e.endsAt).getTime() - start) / MINUTE);
                  return (
                    <EventChip
                      key={e.id}
                      e={e}
                      onOpen={onOpen}
                      className="absolute"
                      style={{ top: (from / 60) * HOUR_PX, height: Math.max(18, ((to - from) / 60) * HOUR_PX - 2), left: `calc(${lanes[i]! * width}% + 2px)`, width: `calc(${width}% - 4px)` }}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * On a phone, the week's seven days in a strip (owner, 29 Nov 2026): a dot for each thing on, up to three; a tap
 * goes to that day in the list below.
 */
function WeekStrip({ keys, today, onDay }: Omit<DayProps, "onOpen">) {
  return (
    <div className="mt-3 grid grid-cols-7 gap-1 md:hidden">
      {keys.map((k) => {
        const count = onDay(k).length;
        const [wd, d] = dayLabel(k).split(" ");
        return (
          <a
            key={k}
            href={`#day-${k}`}
            onClick={(ev) => {
              const to = document.getElementById(`day-${k}`);
              if (!to) return ev.preventDefault();
            }}
            aria-label={`${dayLabel(k, true)}${count ? `, ${count} on` : ", nothing on"}`}
            className={cn("flex flex-col items-center rounded-lg py-1.5 text-xs", k === today ? "bg-brand-subtle text-brand" : count ? "text-text" : "text-subtle")}
          >
            <span className="text-[11px]">{wd?.slice(0, 1)}</span>
            <span className="font-semibold tabular-nums">{d}</span>
            <span className="mt-0.5 flex h-1.5 gap-0.5" aria-hidden>
              {Array.from({ length: Math.min(3, count) }, (_, i) => (
                <span key={i} className="h-1.5 w-1.5 rounded-full bg-brand" />
              ))}
            </span>
          </a>
        );
      })}
    </div>
  );
}

/** Day by day, only the days with something on — and today, when it is among them, even with nothing on. */
function Agenda({ keys, today, onDay, onOpen }: DayProps) {
  const clock = useClock();
  const withEvents = keys.map((k) => ({ k, list: onDay(k) })).filter((d) => d.list.length > 0 || d.k === today);
  if (!withEvents.length) return <p className="rounded-xl border border-line bg-surface py-10 text-center text-sm text-muted">Nothing on these days.</p>;
  return (
    <div className="space-y-4">
      {withEvents.map(({ k, list }) => (
        <section key={k} id={`day-${k}`} className="scroll-mt-20">
          <h2 className={cn("mb-1.5 text-xs font-semibold uppercase tracking-wide", k === today ? "text-brand" : "text-subtle")}>
            {k === today ? "Today · " : ""}
            {dayLabel(k, true)}
          </h2>
          {list.length === 0 && <p className="rounded-xl border border-line bg-surface px-3 py-2.5 text-sm text-muted">Nothing on today.</p>}
          {list.length > 0 && <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
            {list.map((e) => (
              <li key={e.id}>
                <button type="button" onClick={() => onOpen(e)} className="flex w-full items-start gap-3 px-3 py-2.5 text-left hover:bg-surface-sunken">
                  {/* On a phone the time sits above the title, so the title has the width. */}
                  <span className="w-28 shrink-0 text-xs text-muted max-md:hidden">{e.allDay ? "All day" : `${clock.time(e.startsAt)} – ${clock.time(e.endsAt)}`}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs text-muted md:hidden">{e.allDay ? "All day" : `${clock.time(e.startsAt)} – ${clock.time(e.endsAt)}`}</span>
                    <span className={cn("block truncate text-sm text-text", e.status === "CANCELLED" && "text-subtle line-through")}>{e.title}</span>
                    {e.kind !== "meeting" ? (
                      <span className="block truncate text-xs text-subtle">{ITEM_KIND_LABELS[e.kind]}</span>
                    ) : (
                      e.record && <span className="block truncate text-xs text-brand">{e.record.label}</span>
                    )}
                  </span>
                  {e.joinUrl && e.status !== "CANCELLED" && <Video className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-label="Has a meeting link" />}
                </button>
              </li>
            ))}
          </ul>}
        </section>
      ))}
    </div>
  );
}

function EventDetails({ event: e, now, canReschedule, onClose }: { event: MyEvent; now: number; canReschedule: boolean; onClose: () => void }) {
  const clock = useClock();
  const upcoming = new Date(e.endsAt).getTime() > now;
  const when = e.allDay
    ? formatCalendarDay(e.startsAt) === formatCalendarDay(new Date(new Date(e.endsAt).getTime() - 1))
      ? `${formatCalendarDay(e.startsAt)}, all day`
      : `${formatCalendarDay(e.startsAt)} – ${formatCalendarDay(new Date(new Date(e.endsAt).getTime() - 1))}`
    : `${clock.dateTime(e.startsAt)} – ${clock.time(e.endsAt)}`;
  return (
    <Dialog open onClose={onClose} title={e.title}>
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-text">{when}</span>
          {e.kind !== "meeting" && <Badge>{ITEM_KIND_LABELS[e.kind]}</Badge>}
          {e.kind === "meeting" && e.native && <Badge tone="brand">In Deskzo</Badge>}
          {e.status === "CANCELLED" && <Badge tone="red">Cancelled</Badge>}
          {e.status === "TENTATIVE" && <Badge tone="amber">Tentative</Badge>}
        </div>
        {e.location && <p className="text-muted">{e.location}</p>}
        {e.joinUrl && e.status !== "CANCELLED" && upcoming && (
          <OutboundLink href={e.joinUrl} className="inline-flex items-center gap-1.5 font-medium text-brand hover:underline">
            <Video className="h-4 w-4" aria-hidden /> Join the meeting
          </OutboundLink>
        )}
        {e.record && (
          <p>
            {e.kind === "meeting" ? "For " : ""}
            <CompanyLink href={e.record.href} className="text-brand hover:underline" onClick={onClose}>
              {e.record.label}
            </CompanyLink>
          </p>
        )}
        {e.organizerEmail && <p className="text-xs text-subtle">Organised by {e.isOrganizer ? "you" : e.organizerEmail}</p>}
        {e.attendees.length > 0 && (
          <ul className="space-y-0.5 text-xs text-muted">
            {e.attendees.map((a) => (
              <li key={a.email}>
                {a.name ?? a.email}
                {a.name && <span className="text-subtle"> · {a.email}</span>}
                {a.response && <span className="text-subtle"> — {RESPONSE[a.response] ?? a.response}</span>}
              </li>
            ))}
          </ul>
        )}
        {e.description && <p className="whitespace-pre-line text-xs text-muted">{e.description}</p>}
        {e.kind === "meeting" && e.native && e.attendees.length > 0 && <p className="text-[11px] text-subtle">Deskzo emailed the invitations; replies go to {e.isOrganizer ? "you" : "the organiser"}.</p>}
        {e.kind === "meeting" && e.isOrganizer && upcoming && e.status !== "CANCELLED" && !e.allDay && (
          <div className="border-t border-line pt-3">
            <MeetingActions eventId={e.id} title={e.title} canReschedule={canReschedule} />
          </div>
        )}
      </div>
    </Dialog>
  );
}
