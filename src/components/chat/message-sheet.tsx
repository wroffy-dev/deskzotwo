"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Copy, CornerUpLeft, Pencil, Pin, PinOff, Trash2, type LucideIcon } from "lucide-react";
import { useBackCloses } from "@/components/ui/use-back-closes";
import { LAYER_MODAL } from "@/components/ui/layers";
import { REACTIONS } from "@/lib/chat/rules";
import { cn } from "@/lib/utils";

/**
 * What a long press on a message offers on a phone (owner, 4 Dec 2026 — "PWA app pr chat mein reply wala feature"):
 * on a touch screen there's no hovering, so the row of buttons beside a message on a computer never shows. As WhatsApp,
 * a sheet from the bottom instead: the reactions, then reply, copy, pin, and edit and delete where they're allowed.
 * Back, a tap above it or Escape closes it.
 *
 * An action runs in the same tap that chose it — so "Reply" can put the cursor in the message box and bring the
 * keyboard up — and the sheet then closes.
 */

/**
 * `later`: runs once the sheet has gone rather than in the tap — for an action that opens a dialog of its own (delete's
 * "are you sure"), which must not open under the sheet.
 */
export type SheetAction = { key: string; label: string; icon: LucideIcon; danger?: boolean; later?: boolean; run: () => void };

export function MessageSheet({
  reactions,
  chosen,
  onReact,
  actions,
  onClose,
}: {
  /** Off in Settings › Chat, or nothing may be done here: no row of reactions. */
  reactions: boolean;
  /** The reaction already given, if any. */
  chosen: string | null;
  onReact: (emoji: string) => void;
  actions: SheetAction[];
  onClose: () => void;
}) {
  const pending = useRef<(() => void) | null>(null);
  const close = useBackCloses(() => {
    onClose();
    const run = pending.current;
    pending.current = null;
    if (run) setTimeout(run, 60);
  });

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && close();
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- close only goes back a step; the same while open
  }, []);

  /**
   * Only a touch that began on the sheet counts. The finger that held the message down opens it, and lifting that
   * finger is still a tap to the browser — a click on whatever of the sheet is under it, which closed it at once or,
   * on the last message in the chat, could land on "Delete for everyone". A key (detail 0) always counts.
   */
  const armed = useRef(false);
  const meant = (e: React.MouseEvent) => armed.current || e.detail === 0;

  const choose = (e: React.MouseEvent, run: () => void, later = false) => {
    if (!meant(e)) return;
    if (later) pending.current = run;
    else run();
    close();
  };

  return createPortal(
    <div className={`fixed inset-0 ${LAYER_MODAL} flex flex-col justify-end`} onPointerDownCapture={() => (armed.current = true)}>
      <div className="absolute inset-0 animate-fade-in bg-black/40" onClick={(e) => meant(e) && close()} aria-hidden />
      <div role="dialog" aria-modal="true" aria-label="Message" className="relative animate-slide-up rounded-t-2xl bg-surface pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 shadow-lg">
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-line" aria-hidden />
        {reactions && (
          <div role="group" aria-label="React" className="flex justify-around border-b border-line px-3 pb-2">
            {REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                aria-pressed={chosen === emoji}
                aria-label={chosen === emoji ? `Take ${emoji} away` : `React ${emoji}`}
                onClick={(e) => choose(e, () => onReact(emoji))}
                className={cn("grid h-12 w-12 place-items-center rounded-full text-2xl active:scale-110", chosen === emoji && "bg-brand-subtle")}
              >
                {emoji}
              </button>
            ))}
          </div>
        )}
        {actions.map((a) => (
          <button
            key={a.key}
            type="button"
            onClick={(e) => choose(e, a.run, a.later)}
            className={cn("flex w-full items-center gap-4 px-5 py-3.5 text-left text-base active:bg-surface-sunken", a.danger ? "text-danger" : "text-text")}
          >
            <a.icon className="h-5 w-5" aria-hidden />
            {a.label}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}

export const SHEET_ICONS = { reply: CornerUpLeft, copy: Copy, pin: Pin, unpin: PinOff, edit: Pencil, delete: Trash2 };

/**
 * Copies a message's text — through the page's own copy, so a workspace that blocks copying (Settings › Security,
 * src/components/security/dlp-guard.tsx) refuses it, says so and logs it, as it does any other copy. True when copied.
 */
export function copyText(text: string): boolean {
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
  document.body.appendChild(field);
  field.select();
  let refused = false;
  field.addEventListener("copy", (e) => {
    refused = e.defaultPrevented;
  });
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  field.remove();
  return copied && !refused;
}
