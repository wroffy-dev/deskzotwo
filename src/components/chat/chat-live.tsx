"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { chatUnreadCount } from "@/actions/chat";
import { listenForFirstGesture, playChime } from "@/components/notifications/chime";
import { SOUNDS_CHANGED_EVENT, chatChimes, parseReminderSounds } from "@/lib/reminder-sounds";
import type { ChatEvent, ChatMessageView } from "@/lib/chat/types";
import { deskzoInBackground, showDesktopAlert } from "@/components/notifications/desktop-alerts";

/**
 * Chat's one live connection, for the whole app: the header's button, the rail's panel and the chat
 * page all listen to it, so a person with Deskzo open has one stream however many of those are on
 * screen (src/app/api/chat/stream).
 *
 * It also keeps the unread count and tells you: a new message in a chat that isn't muted — or one that
 * @mentions you, muted or not — chimes unless you are looking at that chat right now (the sound can be
 * switched off under Notifications), and, with Deskzo in the background and desktop alerts on for this
 * browser, puts up an alert that says who and where, never what.
 */

/** Asks the chat screen to open a chat — an alert clicked while it is already on screen. */
export const CHAT_OPEN_EVENT = "deskzo.chat-open";

// Desktop alerts: one switch for this browser, shared with the bell (src/components/notifications/desktop-alerts.ts).
export { useDesktopAlerts, type DesktopAlerts } from "@/components/notifications/desktop-alerts";

/** "Priya Sharma" / "New message" — who and where, never what was said. */
function alertFor(m: ChatMessageView, chatTitle: string | null | undefined, mentioned: boolean, priority: boolean): { title: string; body: string } {
  const sender = m.senderName ?? "Somebody";
  const group = !!chatTitle && chatTitle !== m.senderName;
  const what = mentioned ? "mentioned you" : priority ? "sent an important message" : m.attachments.length && !m.body ? "sent a file" : "sent a message";
  return group ? { title: chatTitle!, body: `${sender.split(/\s+/)[0]} ${what}` } : { title: sender, body: what.charAt(0).toUpperCase() + what.slice(1) };
}

type Listener = (event: ChatEvent) => void;

type ChatLive = {
  meId: string;
  connected: boolean;
  online: ReadonlySet<string>;
  lastSeen: Readonly<Record<string, string>>;
  unread: number;
  setUnread: (total: number) => void;
  subscribe: (listener: Listener) => () => void;
  /**
   * The chat on screen and in front of the person, if any — set by the chat screen. Clearing passes the
   * chat being left, so a screen closing never clears another's.
   */
  setViewing: (chatId: string | null, leaving?: string | null) => void;
  /** The chat on screen right now, as the last of those set it. */
  viewingChat: () => string | null;
};

const ChatLiveContext = createContext<ChatLive | null>(null);

/** Null outside the provider: chat isn't open to this person (or they are viewing as somebody). */
export function useChatLive(): ChatLive | null {
  return useContext(ChatLiveContext);
}

export function ChatLiveProvider({
  meId,
  initialUnread,
  sound,
  desktopChat = true,
  children,
}: {
  meId: string;
  initialUnread: number;
  sound: boolean;
  /** Whether the person keeps chat among their desktop notifications (owner, 2 Dec 2026). */
  desktopChat?: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  // Read by the stream's handler, which outlives renders: the latest of each, kept in refs.
  const soundOn = useRef(sound);
  const desktopChatRef = useRef(desktopChat);
  const where = useRef({ router, pathname });
  useEffect(() => {
    soundOn.current = sound;
    desktopChatRef.current = desktopChat;
    where.current = { router, pathname };
  });
  useEffect(() => {
    const onChange = (e: Event) => {
      if (e instanceof CustomEvent) soundOn.current = chatChimes(parseReminderSounds(e.detail));
    };
    window.addEventListener(SOUNDS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(SOUNDS_CHANGED_EVENT, onChange);
  }, []);
  const [connected, setConnected] = useState(false);
  const [online, setOnline] = useState<ReadonlySet<string>>(new Set());
  const [lastSeen, setLastSeen] = useState<Record<string, string>>({});
  const [unread, setUnread] = useState(initialUnread);
  const listeners = useRef(new Set<Listener>());
  const viewing = useRef<string | null>(null);

  const setViewing = useCallback((chatId: string | null, leaving?: string | null) => {
    if (chatId !== null || leaving === undefined || viewing.current === leaving) viewing.current = chatId;
  }, []);

  const viewingChat = useCallback(() => viewing.current, []);

  const subscribe = useCallback((listener: Listener) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);

  useEffect(() => listenForFirstGesture(), []);

  useEffect(() => {
    let source: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;

    const handle = (event: ChatEvent) => {
      if (event.type === "ready") {
        setConnected(true);
        setOnline(new Set(event.online));
        // Whatever arrived while the line was down.
        void chatUnreadCount().then(setUnread).catch(() => {});
      } else if (event.type === "presence") {
        setOnline((prev) => {
          const next = new Set(prev);
          if (event.online) next.add(event.userId);
          else next.delete(event.userId);
          return next;
        });
        if (event.lastSeenAt) setLastSeen((prev) => ({ ...prev, [event.userId]: event.lastSeenAt! }));
      } else if (event.type === "unread") {
        setUnread(event.total);
      } else if (event.type === "message") {
        const m = event.message;
        const fromOther = m.kind === "TEXT" && m.senderId !== meId;
        const looking = viewing.current === m.chatId && document.visibilityState === "visible" && document.hasFocus();
        if (fromOther && !looking && (!event.muted || event.mentioned || event.priority)) {
          setUnread((u) => u + 1);
          if (soundOn.current) playChime();
          // Deskzo in the background: an alert from the browser, if this browser wants them and the person keeps chat on.
          if (deskzoInBackground() && desktopChatRef.current) {
            const { title, body } = alertFor(m, event.chatTitle, event.mentioned, !!event.priority);
            showDesktopAlert({
              title,
              body,
              tag: `deskzo-chat-${m.chatId}`,
              alsoPushed: true,
              silent: soundOn.current,
              onOpen: () => {
                const { router: r, pathname: p } = where.current;
                if (p === "/chat") window.dispatchEvent(new CustomEvent(CHAT_OPEN_EVENT, { detail: m.chatId }));
                else r.push(`/chat?c=${encodeURIComponent(m.chatId)}`);
              },
            });
          }
        }
      }
      for (const listener of listeners.current) listener(event);
    };

    const open = () => {
      if (stopped) return;
      source = new EventSource("/api/chat/stream");
      source.onmessage = (e) => {
        try {
          handle(JSON.parse(e.data) as ChatEvent);
        } catch {
          // A malformed line is skipped; the next one is whole.
        }
      };
      source.onerror = () => {
        setConnected(false);
        // EventSource retries a dropped line by itself. A refused one (signed out, switched off) it
        // closes: try again in a minute, by which time the page has probably moved on.
        if (source?.readyState === EventSource.CLOSED) {
          source.close();
          retry = setTimeout(open, 60_000);
        }
      };
    };
    open();
    return () => {
      stopped = true;
      if (retry) clearTimeout(retry);
      source?.close();
    };
  }, [meId]);

  const value = useMemo<ChatLive>(
    () => ({ meId, connected, online, lastSeen, unread, setUnread, subscribe, setViewing, viewingChat }),
    [meId, connected, online, lastSeen, unread, subscribe, setViewing, viewingChat],
  );
  return <ChatLiveContext.Provider value={value}>{children}</ChatLiveContext.Provider>;
}

/** Every chat event, for as long as the calling component is on screen. */
export function useChatEvents(listener: Listener) {
  const live = useChatLive();
  const latest = useRef(listener);
  useEffect(() => {
    latest.current = listener;
  });
  useEffect(() => {
    if (!live) return;
    return live.subscribe((event) => latest.current(event));
  }, [live?.subscribe]); // eslint-disable-line react-hooks/exhaustive-deps
}
