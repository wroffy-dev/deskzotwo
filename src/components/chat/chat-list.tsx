"use client";

import { useEffect, useState } from "react";
import { AtSign, Bell, BellOff, BellRing, Maximize2, MessageCirclePlus, Minimize2, Search, Users, UsersRound } from "lucide-react";
import { searchChatMessages, type ChatBootstrap, type ChatSearchHit } from "@/actions/chat";
import { Avatar } from "@/components/ui/avatar";
import { IconButton } from "@/components/ui/icon-button";
import { useClock } from "@/components/time/clock-provider";
import { useChatLive, useDesktopAlerts, type DesktopAlerts } from "@/components/chat/chat-live";
import { NewChatDialog, NewGroupDialog } from "@/components/chat/chat-dialogs";
import { DesktopAlertsBanner } from "@/components/notifications/desktop-alerts-banner";
import { isMuted } from "@/lib/chat/rules";
import type { ChatSummary } from "@/lib/chat/types";
import { cn } from "@/lib/utils";

const ALERT_LABELS: Record<Exclude<DesktopAlerts, "unsupported">, string> = {
  ask: "Turn on desktop notifications — chats, tasks, leads and approvals while Deskzo is in the background",
  on: "Desktop notifications are on in this browser — click to turn ALL of them off here (choose which in Notifications › Preferences)",
  off: "Desktop notifications are off in this browser — click to turn them on",
  blocked: "Desktop notifications are blocked for this site — allow notifications in your browser's site settings",
};

/**
 * Desktop alerts for this browser: asks the browser the first time, then switches them on and off here.
 * They say who and where, never what (src/components/chat/chat-live.tsx).
 */
function AlertsSwitch() {
  const { state, toggle } = useDesktopAlerts();
  if (state === "unsupported") return null;
  const icon = state === "on" ? BellRing : state === "ask" ? Bell : BellOff;
  return <IconButton icon={icon} label={ALERT_LABELS[state]} onClick={toggle} disabled={state === "blocked"} className={state === "ask" ? "text-brand" : undefined} />;
}

/** A chat's photo at WhatsApp's 48px, on a phone and a computer alike (owner, 2 Dec 2026: "ours is small fonts! match it"). */
const PHONE_AVATAR = "h-12 w-12 text-sm";

/** Keeps an empty preview line its height. */
const NBSP = String.fromCharCode(160);

/** Asks the list to open "New chat" or "New group" — from the empty screen beside it (src/components/chat/chat-welcome.tsx). */
export const CHAT_NEW_EVENT = "deskzo.chat-new";

/** A person's chats, newest first, with the search over their names and over what was said. */
export function ChatList({
  boot,
  chats,
  activeId,
  typing,
  onOpen,
  onStarted,
  fullScreen,
  bare = false,
}: {
  boot: ChatBootstrap;
  chats: ChatSummary[];
  activeId: string | null;
  typing: Record<string, { userId: string; name: string; until: number }[]>;
  onOpen: (chatId: string | null, messageId?: string) => void;
  onStarted: (chatId: string) => void;
  /** The chat page's full-screen switch (owner, 2 Dec 2026); none in a side panel or a chat window. */
  fullScreen?: { on: boolean; toggle: () => void };
  /** Without its "Chats" header: the Messaging window has its own (src/components/chat/chat-mention-windows.tsx). */
  bare?: boolean;
}) {
  const clock = useClock();
  const live = useChatLive();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; hits: ChatSearchHit[] } | null>(null);
  const [dialog, setDialog] = useState<"chat" | "group" | null>(null);
  // On a phone, a quick narrowing of the list (owner, 29 Nov 2026).
  const [only, setOnly] = useState<"all" | "unread" | "people" | "groups">("all");

  useEffect(() => {
    const onNew = (e: Event) => setDialog((e as CustomEvent<"chat" | "group">).detail === "group" ? "group" : "chat");
    window.addEventListener(CHAT_NEW_EVENT, onNew);
    return () => window.removeEventListener(CHAT_NEW_EVENT, onNew);
  }, []);

  // What was said, as well as who: searched once typing pauses.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const timer = setTimeout(() => {
      void searchChatMessages(q)
        .then((hits) => setFound({ query: q, hits }))
        .catch(() => setFound({ query: q, hits: [] }));
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  const q = query.trim().toLowerCase();
  // Only the answer to what is in the box now: a slower, older search never shows under a newer query.
  const hits = found && found.query === query.trim() && q.length >= 2 ? found.hits : null;
  const unreadCount = chats.filter((c) => c.unread > 0).length;
  const shown = (q ? chats.filter((c) => c.title.toLowerCase().includes(q)) : chats).filter((c) =>
    only === "unread" ? c.unread > 0 : only === "people" ? c.kind !== "GROUP" : only === "groups" ? c.kind === "GROUP" : true,
  );
  const today = clock.today();
  const when = (iso: string | null) => (!iso ? "" : clock.dateKey(new Date(iso)) === today ? clock.time(iso) : clock.dayMonth(iso));

  return (
    <>
      {!bare && (
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-line px-3">
        <h2 className="text-xl font-semibold text-text">Chats</h2>
        <div className="flex items-center gap-0.5">
          <AlertsSwitch />
          {fullScreen && (
            <IconButton
              icon={fullScreen.on ? Minimize2 : Maximize2}
              label={fullScreen.on ? "Leave full screen (Esc)" : "Full screen"}
              onClick={fullScreen.toggle}
              className="max-md:hidden"
            />
          )}
          <IconButton icon={MessageCirclePlus} label="New chat" onClick={() => setDialog("chat")} className="max-md:hidden" />
          <IconButton icon={UsersRound} label="New group" onClick={() => setDialog("group")} />
        </div>
      </div>
      )}
      {/* On a phone, "New chat" sits where a thumb is, at the bottom right above the app's tabs, as WhatsApp's does (owner, 2 Dec 2026). */}
      <button
        type="button"
        onClick={() => setDialog("chat")}
        className="fixed right-4 z-30 inline-flex h-14 items-center gap-2 rounded-2xl bg-brand px-5 text-base font-medium text-brand-contrast shadow-lg md:hidden"
        style={{ bottom: "calc(4.5rem + env(safe-area-inset-bottom))" }}
      >
        <MessageCirclePlus className="h-5 w-5" aria-hidden />
        New chat
      </button>
      <div className="shrink-0 border-b border-line p-2">
        <label className="relative block">
          <span className="sr-only">Search chats and messages</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chats and messages"
            className="h-10 w-full rounded-full border border-line bg-surface-sunken pl-9 pr-3 text-[15px] text-text placeholder:text-subtle focus:border-brand focus:outline-none"
          />
        </label>
        <div className="-mx-2 mt-2 flex gap-1.5 overflow-x-auto px-2 [&>*]:shrink-0" role="group" aria-label="Show">
          {(
            [
              ["all", "All"],
              ["unread", unreadCount ? `Unread ${unreadCount}` : "Unread"],
              ["people", "People"],
              ["groups", "Groups"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={only === key}
              onClick={() => setOnly(key)}
              className={cn("rounded-full border px-3 py-1.5 text-sm font-medium", only === key ? "border-brand bg-brand-subtle text-brand" : "border-line bg-surface text-muted")}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto max-md:pb-24">
        {/* "Desktop notifications are off — Turn on", as WhatsApp asks (owner, 2 Dec 2026). */}
        <DesktopAlertsBanner className="mx-2 mt-2 max-md:hidden" />
        {shown.length === 0 && !hits?.length && (
          <div className="px-4 py-10 text-center text-sm text-muted">
            {q ? "No chats by that name." : only !== "all" && chats.length ? "None here." : "No chats yet."}
            {!q && only === "all" && (
              <div className="mt-3 flex justify-center gap-2">
                <button type="button" className="text-brand underline-offset-2 hover:underline" onClick={() => setDialog("chat")}>
                  Message a colleague
                </button>
                <span aria-hidden="true">·</span>
                <button type="button" className="text-brand underline-offset-2 hover:underline" onClick={() => setDialog("group")}>
                  Make a group
                </button>
              </div>
            )}
          </div>
        )}
        {/* Rows as WhatsApp draws them: rounded, a little in from the edges, the open one in grey (owner, 3 Dec 2026). */}
        <ul role="list" className="space-y-0.5 px-2 py-1">
          {shown.map((c) => {
            const typers = typing[c.id] ?? [];
            const muted = isMuted(c.mutedUntil);
            const online = c.otherUserId ? live?.online.has(c.otherUserId) : false;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => onOpen(c.id)}
                  aria-current={c.id === activeId ? "true" : undefined}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-surface-sunken",
                    c.id === activeId && "bg-line/70 hover:bg-line/70",
                  )}
                >
                  <span className="relative shrink-0">
                    {c.kind === "GROUP" && c.iconUpdatedAt ? (
                      <Avatar user={{ id: c.id, name: c.title, photoUpdatedAt: c.iconUpdatedAt, photoPath: `/api/chat/icons/${c.id}` }} size="md" className={PHONE_AVATAR} />
                    ) : c.kind === "GROUP" ? (
                      <span className="grid h-12 w-12 place-items-center rounded-full bg-surface-sunken text-muted">
                        <Users className="h-5 w-5" />
                      </span>
                    ) : (
                      <Avatar user={{ id: c.otherUserId ?? c.id, name: c.title, photoUpdatedAt: c.otherPhotoUpdatedAt }} size="md" className={PHONE_AVATAR} />
                    )}
                    {online && <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-success ring-2 ring-surface" aria-label="Online" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={cn("truncate text-base text-text", c.unread > 0 ? "font-semibold" : "font-medium")}>{c.title}</span>
                      <span className={cn("shrink-0 text-xs", c.unread > 0 && !muted ? "font-medium text-success" : "text-subtle")}>{when(c.lastMessageAt)}</span>
                    </span>
                    <span className="mt-0.5 flex items-center justify-between gap-2">
                      <span className={cn("truncate text-sm", typers.length ? "italic text-success" : "text-muted")}>
                        {typers.length ? (c.kind === "GROUP" ? `${typers[0]!.name.split(/\s+/)[0]} is typing…` : "typing…") : c.left ? "You're no longer in this group" : c.preview || NBSP}
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        {muted && <BellOff className="h-3 w-3 text-subtle" aria-label="Muted" />}
                        {c.mentioned && c.unread > 0 && (
                          <span className="grid h-5 w-5 place-items-center rounded-full bg-success text-white" aria-label="You were mentioned">
                            <AtSign className="h-2.5 w-2.5" />
                          </span>
                        )}
                        {c.unread > 0 && (
                          <span className={cn("flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-medium", muted ? "bg-surface-sunken text-muted" : "bg-success text-white")}>
                            {c.unread > 99 ? "99+" : c.unread}
                          </span>
                        )}
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        {hits && hits.length > 0 && (
          <div className="border-t border-line">
            <p className="px-3 pb-1 pt-3 text-[11px] font-medium uppercase tracking-wide text-subtle">Messages</p>
            <ul role="list">
              {hits.map((h) => (
                <li key={h.messageId}>
                  <button type="button" onClick={() => onOpen(h.chatId, h.messageId)} className="block w-full px-3 py-2 text-left hover:bg-surface-sunken">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-xs font-medium text-text">{h.chatTitle}</span>
                      <span className="shrink-0 text-[11px] text-subtle">{when(h.createdAt)}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-muted">
                      {h.senderName ? `${h.senderName.split(/\s+/)[0]}: ` : ""}
                      {h.snippet}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {hits && hits.length === 0 && q.length >= 2 && shown.length > 0 && <p className="px-3 py-3 text-xs text-subtle">No messages contain that.</p>}
      </div>

      <NewChatDialog open={dialog === "chat"} onClose={() => setDialog(null)} people={boot.people} onStarted={onStarted} />
      <NewGroupDialog open={dialog === "group"} onClose={() => setDialog(null)} boot={boot} onStarted={onStarted} />
    </>
  );
}
