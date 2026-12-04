"use client";

import Link from "next/link";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AtSign, Bell, Check, CircleCheck, Clock, RotateCcw, Settings } from "lucide-react";
import {
  bellPanel,
  markNotificationRead,
  markNotificationsDone,
  markNotificationsNotDone,
  notificationPulse,
  snoozeNotifications,
  type BellItem,
  type BellPanel,
} from "@/actions/notification";
import { listenForFirstGesture, playChime } from "@/components/notifications/chime";
import { deskzoInBackground, showDesktopAlert } from "@/components/notifications/desktop-alerts";
import { DesktopAlertsBanner } from "@/components/notifications/desktop-alerts-banner";
import { cn } from "@/lib/utils";
import { TeammateNoteFace } from "@/components/ai/teammate-note";
import { toast } from "@/components/ui/toast";

/**
 * The bell (owner, 29 Nov 2026 — "so many notifications which gets lost"): **Needs you** — what waits on this person,
 * the only thing the count counts — **Updates**, and **Done**. The same notice again is one row with its count; each row
 * in Needs you has its button (open it, and it's done), Done and Snooze; one waiting over two days says so and sits at
 * the top. Which notice is which: src/lib/notifications/triage.ts.
 */

const POLL_MS = 45000;
type Tab = "needs" | "updates" | "done";

function timeAgo(date: Date | string) {
  const seconds = Math.floor((Date.now() - new Date(date).getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/** The row's main button: what doing it means for its kind. Opening it marks it done. */
function actionFor(item: BellItem): string {
  const t = item.title.toLowerCase();
  if (item.type === "PORTAL_REQUEST" && /quot/.test(t)) return "Create quote";
  if (/draft|have a look|to send/.test(t)) return item.count > 1 ? "Review drafts" : "Review";
  if (item.mention) return "Reply";
  if (/APPROVAL|REQUESTED|SUBMITTED/.test(item.type)) return "Review";
  if (/ASSIGNED/.test(item.type)) return "Open";
  return "Open";
}

export function NotificationBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(0);
  const [panel, setPanel] = useState<BellPanel | null>(null);
  const [tab, setTab] = useState<Tab>("needs");
  const [mentionsOnly, setMentionsOnly] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [snoozing, setSnoozing] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const containerRef = useRef<HTMLDivElement>(null);

  /**
   * The count, and a chime for a reminder that arrived since the last ask (src/lib/reminder-sounds.ts).
   * From when the page opened: yesterday's reminders don't chime on today's first load.
   */
  const askedAt = useRef(new Date().toISOString());
  // The interval outlives renders: a clicked pop-up opens its page with the router of the moment.
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  });
  useEffect(() => {
    const stopListening = listenForFirstGesture();
    async function refreshCount() {
      const since = askedAt.current;
      askedAt.current = new Date().toISOString();
      const pulse = await notificationPulse(since).catch(() => null);
      if (!pulse) return;
      setCount(pulse.count);
      if (pulse.chime) playChime();
      // Deskzo behind something else: what arrived pops up from the browser, by the person's choices (owner, 2 Dec 2026).
      if (pulse.desktop.pops.length > 0 && deskzoInBackground()) {
        pulse.desktop.pops
          .slice()
          .reverse()
          .forEach((pop, i) =>
            showDesktopAlert({
              title: pop.title,
              body: "Deskzo",
              tag: `deskzo-notice-${pop.id}`,
              alsoPushed: true,
              // One sound for a burst, and none where the bell already chimed or the person wants them quiet.
              silent: !pulse.desktop.sound || !!pulse.chime || i > 0,
              onOpen: () => {
                if (pop.link) routerRef.current.push(pop.link);
                void markNotificationRead(pop.id).catch(() => null);
              },
            }),
          );
      }
    }
    refreshCount();
    const interval = setInterval(refreshCount, POLL_MS);
    return () => {
      clearInterval(interval);
      stopListening();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    function onClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [open]);

  function load() {
    bellPanel()
      .then((p) => {
        setPanel(p);
        setCount(p.count);
      })
      .catch(() => setPanel({ needs: [], updates: [], done: [], count: 0 }));
  }

  function toggleOpen() {
    const next = !open;
    setOpen(next);
    setSnoozing(null);
    if (next) load();
  }

  /** Out of where it is now and into Done, here at once and then on the server. */
  function done(item: BellItem, quiet = false) {
    setPanel((p) =>
      p
        ? {
            ...p,
            needs: p.needs.filter((n) => n.id !== item.id),
            updates: p.updates.filter((n) => n.id !== item.id),
            done: [{ ...item, read: true, stillWaiting: false }, ...p.done],
            count: p.needs.some((n) => n.id === item.id) ? p.count - item.count : p.count,
          }
        : p,
    );
    if (panel?.needs.some((n) => n.id === item.id)) setCount((c) => Math.max(0, c - item.count));
    startTransition(async () => {
      const result = await markNotificationsDone({ ids: item.ids }).catch(() => null);
      if (!result?.ok) toast.error("Couldn't mark it done just now.");
      else if (!quiet)
        toast.success("Moved to Done.", {
          action: { label: "Undo", onClick: () => void markNotificationsNotDone({ ids: item.ids }).then(load) },
        });
    });
  }

  /** A backlog cleared in one go — every row in Needs you to Done, with Undo. */
  function doneAll() {
    if (!panel) return;
    const ids = panel.needs.flatMap((n) => n.ids);
    const moved = panel.needs;
    setPanel({ ...panel, needs: [], done: [...moved.map((n) => ({ ...n, read: true, stillWaiting: false })), ...panel.done], count: 0 });
    setCount(0);
    startTransition(async () => {
      const result = await markNotificationsDone({ ids: ids.slice(0, 200) }).catch(() => null);
      if (ids.length > 200) await markNotificationsDone({ ids: ids.slice(200, 400) }).catch(() => null);
      if (!result?.ok) {
        toast.error("Couldn't mark them done just now.");
        load();
        return;
      }
      toast.success(`${ids.length} moved to Done.`, {
        action: { label: "Undo", onClick: () => void Promise.all([markNotificationsNotDone({ ids: ids.slice(0, 200) }), ids.length > 200 ? markNotificationsNotDone({ ids: ids.slice(200, 400) }) : null]).then(load) },
      });
    });
  }

  function act(item: BellItem) {
    setOpen(false);
    // Doing what it asks is dealing with it, in Needs you; an update opened is only read.
    if (tab === "needs") done(item, true);
    else if (!item.read) startTransition(async () => void (await markNotificationRead(item.id)));
    if (item.link) router.push(item.link);
  }

  function snooze(item: BellItem, until: "hour" | "tomorrow" | "week") {
    setSnoozing(null);
    setPanel((p) => (p ? { ...p, needs: p.needs.filter((n) => n.id !== item.id), count: p.count - item.count } : p));
    setCount((c) => Math.max(0, c - item.count));
    startTransition(async () => {
      const result = await snoozeNotifications({ ids: item.ids, until }).catch(() => null);
      if (!result?.ok) {
        toast.error(result && !result.ok ? result.error : "Couldn't snooze it just now.");
        load();
        return;
      }
      toast.success(until === "hour" ? "Snoozed for an hour." : until === "tomorrow" ? "Snoozed until tomorrow, 9 am." : "Snoozed until Monday, 9 am.");
    });
  }

  const rows = !panel ? [] : mentionsOnly ? [...panel.needs, ...panel.updates].filter((n) => n.mention) : panel[tab];
  const needsCount = panel ? panel.needs.reduce((s, n) => s + n.count, 0) : count;

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={toggleOpen}
        aria-label={count > 0 ? `Notifications — ${count} need you` : "Notifications"}
        className="relative rounded-md p-2 text-muted hover:bg-surface-sunken hover:text-text"
      >
        <Bell className="h-4 w-4" />
        {count > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-medium text-white">
            {count > 9 ? "9+" : count}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-30 mt-2 w-[22rem] max-w-[calc(100vw-1rem)] rounded-lg border border-line bg-surface shadow-lg">
          <div className="flex items-center justify-between px-3 pt-2.5">
            <span className="text-sm font-semibold text-text">Notifications</span>
            <span className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setMentionsOnly((m) => !m)}
                aria-pressed={mentionsOnly}
                className={cn("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs", mentionsOnly ? "bg-brand-subtle text-brand" : "text-muted hover:text-text")}
              >
                <AtSign aria-hidden="true" className="h-3.5 w-3.5" />
                Mentions
              </button>
              <Link href="/notifications?view=preferences" onClick={() => setOpen(false)} aria-label="What to show, and the morning summary" title="What to show, and the morning summary" className="grid h-6 w-6 place-items-center rounded-md text-subtle hover:text-text">
                <Settings aria-hidden="true" className="h-3.5 w-3.5" />
              </Link>
            </span>
          </div>
          {!mentionsOnly && (
            <div role="tablist" aria-label="Notifications" className="mt-1 flex gap-3 border-b border-line px-3">
              {(["needs", "updates", "done"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => {
                    setTab(t);
                    setExpanded(null);
                    setSnoozing(null);
                  }}
                  className={cn("-mb-px border-b-2 py-1.5 text-[13px]", tab === t ? "border-brand font-medium text-text" : "border-transparent text-muted hover:text-text")}
                >
                  {t === "needs" ? "Needs you" : t === "updates" ? "Updates" : "Done"}
                  {t === "needs" && needsCount > 0 && <span className="ml-1 rounded-full bg-danger-bg px-1.5 text-[11px] font-semibold text-danger">{needsCount}</span>}
                  {t === "updates" && panel && panel.updates.some((u) => !u.read) && <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-blue-600 align-middle" aria-label="unread" />}
                </button>
              ))}
            </div>
          )}
          {mentionsOnly && <p className="border-b border-line px-3 py-1.5 text-xs text-muted">Only mentions of you.</p>}
          <DesktopAlertsBanner className="mx-2 mt-2" />
          {!mentionsOnly && tab === "needs" && panel && panel.needs.length > 1 && (
            <div className="flex justify-end border-b border-line px-3 py-1">
              <button type="button" onClick={doneAll} className="text-xs text-muted hover:text-text hover:underline">
                Mark all done
              </button>
            </div>
          )}

          <div className="max-h-[28rem] overflow-y-auto">
            {!panel && <div className="px-3 py-6 text-center text-sm text-subtle">Loading…</div>}
            {panel && rows.length === 0 && (
              <div className="px-3 py-8 text-center text-sm text-subtle">
                <CircleCheck aria-hidden="true" className="mx-auto mb-1 h-5 w-5 text-success" />
                {mentionsOnly ? "Nobody has mentioned you lately." : tab === "needs" ? "You're all caught up." : tab === "done" ? "Nothing done in the last 30 days." : "No updates."}
              </div>
            )}
            {rows.map((n) => (
              <div key={n.id} className={cn("border-b border-line px-3 py-2.5 last:border-0", !n.read && tab !== "done" && "bg-surface-sunken/60")}>
                <div className="flex items-start gap-2">
                  {!n.read && tab !== "done" && <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600" aria-hidden="true" />}
                  <div className="min-w-0 flex-1">
                    <button type="button" onClick={() => act(n)} className={cn("block text-left text-sm hover:underline", n.read || tab === "done" ? "text-muted" : "font-medium text-text")}>
                      {/* A note from an AI teammate carries their face (src/components/ai/teammate-note.tsx). */}
                      <TeammateNoteFace title={n.title} className="mr-1.5 align-[-4px]" />
                      {n.title}
                      {n.stillWaiting && <span className="ml-1.5 rounded-full bg-warning-bg px-1.5 py-px align-middle text-[10.5px] font-medium text-warning no-underline">Still waiting</span>}
                    </button>
                    {n.message && <div className="truncate text-xs text-muted">{n.message}</div>}
                    {n.count > 1 && (
                      <button type="button" onClick={() => setExpanded(expanded === n.id ? null : n.id)} className="mt-0.5 text-xs font-medium text-brand hover:underline">
                        {expanded === n.id ? "Hide" : `${n.count} like this`}
                      </button>
                    )}
                    {expanded === n.id && <p className="mt-1 rounded-md bg-surface-sunken px-2 py-1 text-xs text-muted">{n.count} of these, the newest shown. Opening or marking it done takes all of them.</p>}
                    <div className="mt-0.5 text-xs text-subtle">{timeAgo(n.createdAt)}</div>
                    {tab === "needs" && !mentionsOnly && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <button type="button" onClick={() => act(n)} className="rounded-md bg-brand px-2.5 py-1 text-xs font-medium text-white hover:brightness-110">
                          {actionFor(n)}
                        </button>
                        <button type="button" onClick={() => done(n)} className="inline-flex items-center gap-1 rounded-md border border-line-strong px-2 py-1 text-xs text-muted hover:text-text">
                          <Check aria-hidden="true" className="h-3 w-3" />
                          Done
                        </button>
                        <span className="relative">
                          <button type="button" onClick={() => setSnoozing(snoozing === n.id ? null : n.id)} aria-expanded={snoozing === n.id} className="inline-flex items-center gap-1 rounded-md border border-line-strong px-2 py-1 text-xs text-muted hover:text-text">
                            <Clock aria-hidden="true" className="h-3 w-3" />
                            Snooze
                          </button>
                          {snoozing === n.id && (
                            <span role="menu" className="absolute left-0 top-full z-10 mt-1 flex w-36 flex-col rounded-md border border-line bg-surface p-1 shadow-lg">
                              {(
                                [
                                  ["hour", "For an hour"],
                                  ["tomorrow", "Tomorrow, 9 am"],
                                  ["week", "Monday, 9 am"],
                                ] as const
                              ).map(([k, label]) => (
                                <button key={k} type="button" role="menuitem" onClick={() => snooze(n, k)} className="rounded px-2 py-1 text-left text-xs text-text hover:bg-surface-sunken">
                                  {label}
                                </button>
                              ))}
                            </span>
                          )}
                        </span>
                      </div>
                    )}
                    {tab === "updates" && !mentionsOnly && (
                      <button type="button" onClick={() => done(n, true)} className="mt-1 text-xs text-subtle hover:text-text">
                        Clear
                      </button>
                    )}
                    {tab === "done" && (
                      <button
                        type="button"
                        onClick={() => startTransition(async () => void (await markNotificationsNotDone({ ids: n.ids }), load()))}
                        className="mt-1 inline-flex items-center gap-1 text-xs text-subtle hover:text-text"
                      >
                        <RotateCcw aria-hidden="true" className="h-3 w-3" />
                        Not done
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/*
            The way out of the dropdown. Without it the bell is a dead end; shown even when the list is empty, because
            "nothing new" is exactly when somebody goes looking for what they already dismissed.
          */}
          <Link href="/notifications" onClick={() => setOpen(false)} className="block border-t border-line px-3 py-2 text-center text-sm font-medium text-brand hover:bg-surface-sunken">
            See all notifications
          </Link>
        </div>
      )}
    </div>
  );
}
