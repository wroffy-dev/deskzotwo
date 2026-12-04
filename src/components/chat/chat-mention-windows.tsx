"use client";

import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AtSign, ChevronDown, ChevronUp, CircleAlert, Maximize2, MessageCircle, MessageCirclePlus, Minus, X } from "lucide-react";
import { ChatApp } from "@/components/chat/chat-app";
import { CHAT_NEW_EVENT } from "@/components/chat/chat-list";
import { useChatEvents, useChatLive } from "@/components/chat/chat-live";
import { LAYER_CORNER } from "@/components/ui/layers";
import { cn } from "@/lib/utils";

/**
 * Chat in the corner of whatever page you are on.
 *
 * Messaging (owner, 3 Dec 2026, from LinkedIn's): the right rail's Chat icon opens a window docked at the bottom right —
 * "Messaging", the unread count, a new chat, fold it to its title, close it — holding the list of chats; a chat opens
 * inside it, with a way back to the list. Its size is dragged from its top-left corner, and it opens at its default
 * size each time. Open, folded or closed is remembered in this browser.
 *
 * A chat that @mentions you opens by itself in one of those windows — as Gmail opens a message being written (owner,
 * 28 Oct 2026) — and so does a priority message, one starting with "!" (src/lib/chat/rules.ts isPriority). Any other
 * message still just counts and chimes (src/components/chat/chat-live.tsx).
 *
 * Not over the chat screen, which already shows all of it, and a mention never opens the chat already in front of you.
 * A window can be shrunk to its title, opened in Chat, or closed; a new mention in a shrunk one opens it again. A
 * shrunk window shows no messages, so it marks nothing read.
 */

type ChatWindow = { chatId: string; messageId: string | null; title: string; minimized: boolean; why: "mention" | "priority" | "open" };

/** "open", "folded" (its title bar only) or "closed" — this browser's, kept between pages and visits. */
type DockState = "open" | "folded" | "closed";
const DOCK_KEY = "deskzo.chat-dock";
const DOCK_CHANGED = "deskzo.chat-dock-changed";

function dockState(): DockState {
  try {
    const v = window.localStorage.getItem(DOCK_KEY);
    return v === "open" || v === "folded" ? v : "closed";
  } catch {
    return "closed";
  }
}

function setDock(next: DockState) {
  try {
    if (next === "closed") window.localStorage.removeItem(DOCK_KEY);
    else window.localStorage.setItem(DOCK_KEY, next);
  } catch {
    // Storage off: it still opens and closes on this page.
  }
  window.dispatchEvent(new Event(DOCK_CHANGED));
}

function subscribeDock(onChange: () => void) {
  window.addEventListener(DOCK_CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(DOCK_CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** Whether Messaging is open or folded here, and the rail's Chat icon's way to open and close it. */
export function useChatDock(): { state: DockState; toggle: () => void } {
  const state = useSyncExternalStore(subscribeDock, dockState, () => "closed" as const);
  const toggle = useCallback(() => setDock(dockState() === "open" ? "closed" : "open"), []);
  return { state, toggle };
}

const MAX_WINDOWS = 3;

/**
 * Sizes dragged from a window's top-left corner (owner, 3 Dec 2026: "user can resize the chat window from corner") —
 * the windows sit at the bottom right, so they grow up and to the left, and shrink back. Each opens at its default size
 * ("open chat window in its default size"): a dragged size lasts until the window is closed. Held to the screen: never
 * past it, never too small to use.
 */
type Size = { w: number; h: number };
const MIN = { w: 300, h: 320 };

const fit = (size: Size): Size => ({
  w: Math.round(Math.min(Math.max(size.w, MIN.w), Math.max(MIN.w, window.innerWidth - 120))),
  h: Math.round(Math.min(Math.max(size.h, MIN.h), Math.max(MIN.h, window.innerHeight - 72))),
});

/** The top-left corner's grip: drag it up and left to grow the window, down and right to shrink it. */
function ResizeGrip({ target, onResize, label }: { target: () => HTMLElement | null; onResize: (size: Size) => void; label: string }) {
  return (
    <span
      role="separator"
      aria-label={`Resize ${label}`}
      title="Drag to resize"
      onPointerDown={(e) => {
        const el = target();
        if (!el) return;
        e.preventDefault();
        const box = el.getBoundingClientRect();
        const start = { x: e.clientX, y: e.clientY, w: box.width, h: box.height };
        const grip = e.currentTarget;
        grip.setPointerCapture(e.pointerId);
        const move = (ev: PointerEvent) => onResize(fit({ w: start.w + (start.x - ev.clientX), h: start.h + (start.y - ev.clientY) }));
        const up = () => {
          grip.removeEventListener("pointermove", move);
          grip.removeEventListener("pointerup", up);
          grip.removeEventListener("pointercancel", up);
        };
        grip.addEventListener("pointermove", move);
        grip.addEventListener("pointerup", up);
        grip.addEventListener("pointercancel", up);
      }}
      className="absolute left-0 top-0 z-10 h-4 w-4 cursor-nwse-resize touch-none rounded-tl-xl before:absolute before:left-1 before:top-1 before:h-2 before:w-2 before:rounded-tl-sm before:border-l-2 before:border-t-2 before:border-current before:opacity-40 hover:before:opacity-90"
    />
  );
}

export function ChatMentionWindows() {
  const live = useChatLive();
  const router = useRouter();
  const pathname = usePathname();
  const [windows, setWindows] = useState<ChatWindow[]>([]);
  const { state: dock } = useChatDock();
  const [dockSize, setDockSize] = useState<Size | null>(null);
  const [winSize, setWinSize] = useState<Size | null>(null);
  // Closed, Messaging opens again at its default size; so do chat windows once none is open.
  if (dock === "closed" && dockSize) setDockSize(null);
  if (windows.length === 0 && winSize) setWinSize(null);
  const dockRef = useRef<HTMLElement | null>(null);
  const winRefs = useRef(new Map<string, HTMLElement | null>());

  useChatEvents((event) => {
    if (event.type !== "message" || !(event.mentioned || event.priority) || !live) return;
    const why: ChatWindow["why"] = event.mentioned ? "mention" : "priority";
    const m = event.message;
    if (m.kind !== "TEXT" || m.senderId === live.meId) return;
    if (pathname === "/chat") return;
    const viewing = live.viewingChat();
    setWindows((list) => {
      const open = list.find((w) => w.chatId === m.chatId);
      // Already open: it shows the message as it arrives. Shrunk: opened again.
      if (open) return list.map((w) => (w.chatId === m.chatId ? { ...w, minimized: false, why } : w));
      // In front of you already.
      if (viewing === m.chatId) return list;
      const title = event.chatTitle || m.senderName || "Chat";
      return [...list, { chatId: m.chatId, messageId: m.id, title, minimized: false, why }].slice(-MAX_WINDOWS);
    });
  });


  if (!live || pathname === "/chat") return null;
  if (windows.length === 0 && dock === "closed") return null;

  const close = (chatId: string) => setWindows((list) => list.filter((w) => w.chatId !== chatId));
  const toggle = (chatId: string) => setWindows((list) => list.map((w) => (w.chatId === chatId ? { ...w, minimized: !w.minimized } : w)));
  const expand = (w: ChatWindow) => {
    close(w.chatId);
    router.push(w.messageId ? `/chat?c=${encodeURIComponent(w.chatId)}&m=${encodeURIComponent(w.messageId)}` : `/chat?c=${encodeURIComponent(w.chatId)}`);
  };
  const unread = live.unread;

  return (
    <div className={cn("pointer-events-none fixed inset-x-2 bottom-[var(--app-tab-bar,0px)] flex flex-row-reverse items-end gap-3 sm:inset-x-auto sm:right-4 md:bottom-0 xl:right-16", LAYER_CORNER)}>
      {dock !== "closed" && (
        <section
          ref={dockRef}
          aria-label="Messaging"
          style={dockSize ? { width: dockSize.w, ...(dock === "open" ? { height: dockSize.h } : {}) } : undefined}
          className={cn(
            "pointer-events-auto relative hidden w-[480px] flex-col overflow-hidden rounded-t-xl border border-b-0 border-line bg-surface shadow-2xl md:flex",
            dock === "open" ? "h-[min(860px,calc(100dvh-4.5rem))]" : "h-auto",
          )}
        >
          {dock === "open" && <span className="text-brand-contrast"><ResizeGrip label="Messaging" target={() => dockRef.current} onResize={setDockSize} /></span>}
          <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-brand pl-3 pr-1 text-brand-contrast">
            <button type="button" onClick={() => setDock(dock === "open" ? "folded" : "open")} className="flex min-w-0 flex-1 items-center gap-2 text-left">
              <MessageCircle className="h-5 w-5 shrink-0" aria-hidden />
              <span className="truncate text-[15px] font-semibold">Messaging</span>
              {unread > 0 && (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1.5 text-xs font-semibold text-white" aria-label={`${unread} unread`}>
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </button>
            <DockButton
              label="New chat"
              onClick={() => {
                if (dock !== "open") setDock("open");
                window.dispatchEvent(new CustomEvent(CHAT_NEW_EVENT, { detail: "chat" }));
              }}
            >
              <MessageCirclePlus className="h-[18px] w-[18px]" />
            </DockButton>
            <DockButton label={dock === "open" ? "Fold Messaging" : "Open Messaging"} onClick={() => setDock(dock === "open" ? "folded" : "open")}>
              {dock === "open" ? <ChevronDown className="h-5 w-5" /> : <ChevronUp className="h-5 w-5" />}
            </DockButton>
            <DockButton label="Close Messaging" onClick={() => setDock("closed")}>
              <X className="h-[18px] w-[18px]" />
            </DockButton>
          </div>
          {/* The list stays mounted while folded, so unfolding doesn't load it again. */}
          <div className={cn("min-h-0 flex-1 flex-col", dock === "open" ? "flex" : "hidden")}>
            {/* A chat opens here, in this window, with a way back to the list — as the side panel did (owner, 3 Dec 2026). */}
            <ChatApp compact bareList />
          </div>
        </section>
      )}
      {[...windows].reverse().map((w, i) => {
        const controls = (
          <span className="flex shrink-0 items-center">
            <WindowButton label={w.minimized ? `Open ${w.title}` : `Shrink ${w.title}`} onClick={() => toggle(w.chatId)}>
              <Minus className="h-4 w-4" />
            </WindowButton>
            <WindowButton label="Open in Chat" onClick={() => expand(w)}>
              <Maximize2 className="h-3.5 w-3.5" />
            </WindowButton>
            <WindowButton label={`Close ${w.title}`} onClick={() => close(w.chatId)}>
              <X className="h-4 w-4" />
            </WindowButton>
          </span>
        );
        // Beside Messaging there's room for one fewer.
        const room = dock !== "closed" ? i + 1 : i;
        return (
          <section
            key={w.chatId}
            ref={(el) => {
              winRefs.current.set(w.chatId, el);
            }}
            style={winSize && !w.minimized ? { width: winSize.w, height: winSize.h } : winSize ? { width: winSize.w } : undefined}
            aria-label={w.why === "open" ? w.title : `${w.title} — ${w.why === "mention" ? "you were mentioned" : "an important message"}`}
            className={cn(
              "pointer-events-auto relative flex w-full flex-col overflow-hidden rounded-t-xl border border-b-0 border-line bg-surface shadow-2xl sm:w-[440px]",
              // The newest nearest Messaging; the older ones only where there is room for them.
              room === 1 && "hidden md:flex",
              room === 2 && "hidden xl:flex",
              room >= 3 && "hidden 2xl:flex",
              w.minimized ? "h-auto" : "h-[min(720px,calc(100dvh-4.5rem))]",
            )}
          >
            {!w.minimized && <span className="text-muted"><ResizeGrip label={w.title} target={() => winRefs.current.get(w.chatId) ?? null} onResize={setWinSize} /></span>}
            {w.minimized ? (
              <div className="flex h-11 items-center gap-2 bg-surface-sunken pl-3 pr-1">
                <button type="button" onClick={() => toggle(w.chatId)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                  {w.why === "mention" ? (
                    <AtSign className="h-4 w-4 shrink-0 text-brand" />
                  ) : w.why === "priority" ? (
                    <CircleAlert className="h-4 w-4 shrink-0 text-danger" />
                  ) : (
                    <MessageCircle className="h-4 w-4 shrink-0 text-muted" />
                  )}
                  <span className="truncate text-sm font-medium text-text">{w.title}</span>
                </button>
                {controls}
              </div>
            ) : (
              <ChatApp compact initialChatId={w.chatId} initialMessageId={w.messageId} controls={controls} />
            )}
          </section>
        );
      })}
    </div>
  );
}

function WindowButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="grid h-8 w-8 place-items-center rounded-base text-muted hover:bg-surface-sunken hover:text-text">
      {children}
    </button>
  );
}

function DockButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="grid h-8 w-8 shrink-0 place-items-center rounded-base text-brand-contrast/90 hover:bg-white/15 hover:text-brand-contrast">
      {children}
    </button>
  );
}
