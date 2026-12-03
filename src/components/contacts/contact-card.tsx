"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Building2, ExternalLink, Mail, MessageCircle, Pencil, Phone, Send, X } from "lucide-react";
import { LinkedInMark } from "@/components/companies/company-links";
import { addContactCardNote, getContactCard, getContactCardTab, type ContactCardTab, type ContactCardView } from "@/actions/contact-card";
import { CallButton } from "@/components/calls/call-button";
import { ContactReveal, contactWhatsappHref } from "@/components/contacts/contact-reveal";
import { ScheduleMeetingButton } from "@/components/calendar/schedule-meeting-button";
import { OutboundLink, externalHref, whatsappHref } from "@/components/ui/outbound-link";
import { useClock } from "@/components/time/clock-provider";
import { LAYER_CORNER } from "@/components/ui/layers";
import { cn } from "@/lib/utils";

/**
 * The contact card (owner, 29 Nov 2026: "a contact card which opens on clicking the contact person on lead or company or
 * in contact list"). `ContactName` is the person's name as a button wherever it's shown; pressing it opens the card at
 * the side of the screen, over the page, without leaving it: who they are, how to reach them, and their Activity, Notes,
 * Deals and Docs. One card at a time — opening another closes the last — and Escape or × closes it.
 */

const OPEN_EVENT = "deskzo:contact-card";

export function ContactName({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const token = useId();
  useEffect(() => {
    const close = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== token) setOpen(false);
    };
    window.addEventListener(OPEN_EVENT, close);
    return () => window.removeEventListener(OPEN_EVENT, close);
  }, [token]);
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: token }));
          setOpen(true);
        }}
        className={cn("cursor-pointer text-left hover:underline focus-visible:underline", className)}
        title="Open the contact card"
      >
        {children}
      </button>
      {open && typeof document !== "undefined" && createPortal(<ContactCardPanel id={id} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

const TABS = [
  { key: "activity", label: "Activity" },
  { key: "notes", label: "Notes" },
  { key: "deals", label: "Deals" },
  { key: "docs", label: "Docs" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

function ContactCardPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const [card, setCard] = useState<ContactCardView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("activity");
  const [content, setContent] = useState<Partial<Record<TabKey, ContactCardTab>>>({});
  const [tabError, setTabError] = useState<string | null>(null);

  // A tab's list is read the first time it is opened, then kept while the card is open.
  const load = useCallback(
    (key: TabKey) => {
      getContactCardTab(id, key)
        .then((r) => {
          if (r.ok) setContent((c) => ({ ...c, [key]: r.data }));
          else setTabError(r.error);
        })
        .catch(() => setTabError("This couldn't be loaded just now — try again in a moment."));
    },
    [id],
  );
  // After a reveal from the eye: the card read again, its email and phone now in the clear.
  const reloadCard = useCallback(() => {
    getContactCard(id)
      .then((r) => {
        if (r.ok) setCard(r.data);
      })
      .catch(() => undefined);
  }, [id]);
  useEffect(() => {
    let live = true;
    getContactCard(id)
      .then((r) => {
        if (!live) return;
        if (r.ok) {
          setCard(r.data);
          load("activity");
        } else setError(r.error);
      })
      .catch(() => live && setError("The contact couldn't be loaded just now — try again in a moment."));
    return () => {
      live = false;
    };
  }, [id, load]);
  const choose = (key: TabKey) => {
    setTab(key);
    setTabError(null);
    if (!content[key]) load(key);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <aside
      role="dialog"
      aria-label={card ? `Contact card: ${card.name}` : "Contact card"}
      className={cn(
        "fixed inset-x-2 bottom-2 flex max-h-[80vh] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-20 sm:max-h-[calc(100vh-6rem)] sm:w-[400px]",
        LAYER_CORNER,
      )}
    >
      <div className="flex items-center justify-between border-b border-line px-4 py-2 text-xs text-subtle">
        <span>Contact</span>
        <span className="flex items-center gap-1">
          {card && (
            <Link href={card.href} className="rounded p-1 hover:bg-surface-sunken hover:text-text" title="Open their company's Contacts tab" aria-label="Open their company's Contacts tab">
              <ExternalLink className="h-4 w-4" />
            </Link>
          )}
          <button type="button" onClick={onClose} className="rounded p-1 hover:bg-surface-sunken hover:text-text" aria-label="Close the contact card">
            <X className="h-4 w-4" />
          </button>
        </span>
      </div>
      {error ? (
        <p className="px-4 py-6 text-sm text-danger">{error}</p>
      ) : !card ? (
        <div className="space-y-3 px-4 py-4">
          <div className="h-12 animate-pulse rounded-lg bg-surface-sunken" />
          <div className="h-24 animate-pulse rounded-lg bg-surface-sunken" />
        </div>
      ) : (
        <>
          <Header card={card} reloadCard={reloadCard} />
          <div role="tablist" className="flex border-b border-line px-2 text-[13px]">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => choose(t.key)}
                className={cn("flex-1 border-b-2 px-2 py-2", tab === t.key ? "border-brand font-medium text-brand" : "border-transparent text-muted hover:text-text")}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {tabError ? (
              <p className="px-4 py-6 text-sm text-danger">{tabError}</p>
            ) : !content[tab] ? (
              <div className="m-4 h-24 animate-pulse rounded-lg bg-surface-sunken" />
            ) : (
              <TabBody card={card} data={content[tab]!} onNotes={(items) => setContent((c) => ({ ...c, notes: { tab: "notes", items } }))} />
            )}
          </div>
        </>
      )}
    </aside>
  );
}

function Header({ card, reloadCard }: { card: ContactCardView; reloadCard: () => void }) {
  return (
    <div className="space-y-3 border-b border-line px-4 py-4">
      <div className="flex items-start gap-3">
        <span className="grid h-12 w-12 flex-none place-items-center rounded-full bg-brand-subtle text-base font-semibold text-brand">{card.initials}</span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5 font-medium text-text">
            {card.name}
            {card.primary && <span className="rounded bg-brand-subtle px-1.5 text-[10.5px] font-medium text-brand">Primary</span>}
            {card.leftOn && <span className="rounded bg-danger-bg px-1.5 text-[10.5px] font-medium text-danger">Left the company</span>}
          </p>
          {card.role && <p className="text-[13px] text-muted">{card.role}</p>}
          <Link href={card.company.href} className="mt-0.5 flex items-center gap-1 text-[13px] text-muted hover:text-text hover:underline">
            <Building2 className="h-3.5 w-3.5 flex-none" aria-hidden="true" />
            <span className="truncate">{card.company.name}</span>
            {card.colleagues > 0 && <span className="text-subtle">· {card.colleagues} more {card.colleagues === 1 ? "person" : "people"} there</span>}
          </Link>
        </div>
      </div>
      <ul className="space-y-1 text-[13px]">
        {card.email && (
          <li className="flex items-center gap-2">
            <Mail className="h-3.5 w-3.5 flex-none text-subtle" aria-hidden="true" />
            {/* Masked: shown as text, never a link to the starred address; the eye shows it for today (owner, 30 Nov 2026). */}
            {card.masked.email ? (
              <span className="truncate font-mono text-xs text-text">{card.email}</span>
            ) : (
              <a href={`mailto:${card.email}`} className={cn("truncate hover:underline", card.emailBad ? "text-danger line-through" : "text-text")}>
                {card.email}
              </a>
            )}
            {card.masked.email && card.revealable && <ContactReveal variant="eye" field="email" contactId={card.id} name={card.name} onRevealed={reloadCard} />}
            {card.emailBad && <span className="text-[11px] text-danger">not working</span>}
          </li>
        )}
        {card.phone && (
          <li className="flex items-center gap-2">
            <Phone className="h-3.5 w-3.5 flex-none text-subtle" aria-hidden="true" />
            <span className={card.masked.phone ? "font-mono text-xs text-text" : "text-text"}>{card.phone}</span>
            {card.masked.phone && card.revealable && <ContactReveal variant="eye" field="phone" contactId={card.id} name={card.name} onRevealed={reloadCard} />}
            {/* A masked number goes through the server, which knows it (contactWhatsappHref). */}
            <OutboundLink href={contactWhatsappHref({ id: card.id, phone: card.phone, masked: card.masked }) ?? whatsappHref(card.phone)} className="text-success hover:text-success" title={`WhatsApp ${card.name}`} aria-label={`WhatsApp ${card.name}, opens in a new tab`}>
              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
            </OutboundLink>
          </li>
        )}
        {externalHref(card.linkedin) && (
          <li className="flex items-center gap-2">
            <span className="flex-none text-subtle"><LinkedInMark /></span>
            <OutboundLink href={externalHref(card.linkedin)!} className="truncate text-text hover:underline">
              LinkedIn profile
            </OutboundLink>
          </li>
        )}
        {!card.email && !card.phone && <li className="text-subtle">No email or phone number recorded.</li>}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        {card.phone && <CallButton companyId={card.company.id} companyName={card.company.name} contact={{ id: card.id, name: card.name, phone: card.phone }} size="sm" variant="primary" label="Call" />}
        {card.mayMeet && <ScheduleMeetingButton record={{ kind: "contact", id: card.id }} size="sm" variant="secondary" label="Schedule a call" />}
        {card.mayEdit && (
          <Link href={card.href} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] text-text hover:bg-surface-sunken">
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            Edit profile
          </Link>
        )}
      </div>
    </div>
  );
}

function TabBody({ card, data, onNotes }: { card: ContactCardView; data: ContactCardTab; onNotes: (items: Extract<ContactCardTab, { tab: "notes" }>["items"]) => void }) {
  const clock = useClock();
  const when = (iso: string) => clock.dateTime(iso);
  const none = (words: string) => <p className="px-4 py-6 text-center text-sm text-subtle">{words}</p>;
  if (data.tab === "activity") {
    if (!data.items.length) return none("Nothing recorded with them yet.");
    return (
      <ul className="divide-y divide-line">
        {data.items.map((a) => (
          <li key={a.id} className="px-4 py-2.5 text-[13px]">
            {a.href ? (
              <Link href={a.href} className="font-medium text-text hover:underline">
                {a.title}
              </Link>
            ) : (
              <span className="font-medium text-text">{a.title}</span>
            )}
            {a.detail && <p className="line-clamp-2 text-muted">{a.detail}</p>}
            <p className="text-[11px] text-subtle">
              {when(a.at)}
              {a.who ? ` · ${a.who.name}` : ""}
            </p>
          </li>
        ))}
      </ul>
    );
  }
  if (data.tab === "notes") return <Notes card={card} items={data.items} onNotes={onNotes} />;
  if (data.tab === "deals") {
    if (!data.items.length) return none("They aren't the contact on any lead you can see.");
    return (
      <ul className="divide-y divide-line">
        {data.items.map((d) => (
          <li key={d.id} className="px-4 py-2.5 text-[13px]">
            <Link href={d.href} className="font-medium text-text hover:underline">
              {d.title}
            </Link>
            <p className="flex flex-wrap gap-x-2 text-muted">
              <span className={cn(d.closed === "WON" ? "text-success" : d.closed === "LOST" ? "text-danger" : "")}>{d.stage}</span>
              {d.value && <span>· {d.value}</span>}
              {d.owner && <span>· {d.owner}</span>}
            </p>
          </li>
        ))}
      </ul>
    );
  }
  if (!data.items.length) return none("No documents have been sent to them yet.");
  return (
    <ul className="divide-y divide-line">
      {data.items.map((d) => (
        <li key={d.id} className="flex items-start justify-between gap-3 px-4 py-2.5 text-[13px]">
          <span className="min-w-0">
            <Link href={d.href} className="block truncate font-medium text-text hover:underline">
              {d.label}
            </Link>
            <span className="text-[11px] text-subtle">Sent {when(d.sentOn)}</span>
          </span>
          <span className="whitespace-nowrap text-right">
            <span className="block tabular-nums text-text">{d.total}</span>
            <span className="text-[11px] text-muted">{d.status}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function Notes({ card, items, onNotes }: { card: ContactCardView; items: Extract<ContactCardTab, { tab: "notes" }>["items"]; onNotes: (items: Extract<ContactCardTab, { tab: "notes" }>["items"]) => void }) {
  const clock = useClock();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      setError(null);
      const r = await addContactCardNote({ id: card.id, body: text });
      if (!r.ok) return setError(r.error);
      setText("");
      onNotes(r.data);
    });
  return (
    <div className="flex h-full flex-col">
      <ul className="flex-1 divide-y divide-line">
        {items.length === 0 && <li className="px-4 py-6 text-center text-sm text-subtle">No notes about {card.name.split(" ")[0]} yet.</li>}
        {items.map((n) => (
          <li key={n.id} className="px-4 py-2.5 text-[13px]">
            <p className="text-[12px]">
              <span className="font-medium text-text">{n.mine ? "You" : (n.by ?? "Someone")}</span>
              <span className="text-subtle"> · {clock.dateTime(n.at)}</span>
              {n.on && (
                <>
                  <span className="text-subtle"> · on </span>
                  <Link href={n.on.href} className="text-muted hover:underline">
                    {n.on.label}
                  </Link>
                </>
              )}
            </p>
            <p className="whitespace-pre-wrap text-text">{n.body}</p>
          </li>
        ))}
      </ul>
      {card.mayNote && (
        <div className="sticky bottom-0 border-t border-line bg-surface p-3">
          <div className="flex items-end gap-2">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && text.trim()) save();
              }}
              rows={2}
              placeholder={`A note about ${card.name.split(" ")[0]}…`}
              aria-label="A note about this person"
              className="min-h-[2.5rem] flex-1 resize-none rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[13px] text-text"
            />
            <button type="button" onClick={save} disabled={pending || !text.trim()} className="grid h-9 w-9 place-items-center rounded-lg bg-brand text-white disabled:opacity-50" aria-label="Save the note">
              <Send className="h-4 w-4" />
            </button>
          </div>
          {error && <p className="mt-1 text-xs text-danger">{error}</p>}
          <p className="mt-1 text-[11px] text-subtle">About them, not one deal — everyone who can see them sees it. Ctrl+Enter saves.</p>
        </div>
      )}
    </div>
  );
}
