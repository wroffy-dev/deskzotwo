"use client";

import Link from "next/link";
import { Bell, MessageCirclePlus, MessagesSquare, Phone, UsersRound, type LucideIcon } from "lucide-react";
import { CHAT_NEW_EVENT } from "@/components/chat/chat-list";

/**
 * The chat screen with no chat open, on a computer (owner, 2 Dec 2026, from WhatsApp's): a short welcome, and round
 * shortcuts to start a chat or a group, or to choose desktop notifications. A phone shows the list instead.
 */
export function ChatWelcome() {
  const start = (kind: "chat" | "group") => window.dispatchEvent(new CustomEvent(CHAT_NEW_EVENT, { detail: kind }));
  return (
    <div className="hidden min-h-0 flex-1 flex-col items-center justify-center gap-8 bg-surface-sunken/40 p-6 text-center md:flex">
      <div className="max-w-sm rounded-2xl border border-line bg-surface px-8 py-7 shadow-sm">
        <div className="flex justify-center gap-2" aria-hidden>
          <span className="grid h-12 w-12 place-items-center rounded-xl bg-brand-subtle text-brand">
            <MessagesSquare className="h-6 w-6" />
          </span>
          <span className="grid h-12 w-12 place-items-center rounded-xl bg-success-bg text-success">
            <Phone className="h-6 w-6" />
          </span>
        </div>
        <h2 className="mt-4 text-lg font-semibold text-text">Talk to your team in Deskzo</h2>
        <p className="mt-1.5 text-sm text-muted">Pick a chat on the left, or start one. Paste a lead, customer, order or ticket link and it shows as a card.</p>
        <p className="mt-3 text-xs text-subtle">Messages and files stay inside your workspace. Only the people in a chat can read it.</p>
      </div>
      <div className="flex flex-wrap justify-center gap-6">
        <Shortcut icon={MessageCirclePlus} label="New chat" onClick={() => start("chat")} />
        <Shortcut icon={UsersRound} label="New group" onClick={() => start("group")} />
        <Shortcut icon={Bell} label="Notifications" href="/notifications?view=preferences#desktop" />
      </div>
    </div>
  );
}

function Shortcut({ icon: Icon, label, onClick, href }: { icon: LucideIcon; label: string; onClick?: () => void; href?: string }) {
  const inner = (
    <>
      <span className="grid h-14 w-14 place-items-center rounded-full border border-line bg-surface text-text shadow-sm transition-colors group-hover:border-brand group-hover:text-brand">
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <span className="text-xs text-muted group-hover:text-text">{label}</span>
    </>
  );
  const cls = "group flex w-20 flex-col items-center gap-2";
  return href ? (
    <Link href={href} className={cls}>
      {inner}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {inner}
    </button>
  );
}
