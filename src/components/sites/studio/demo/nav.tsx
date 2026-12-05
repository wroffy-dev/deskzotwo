"use client";

import { useEffect, useRef, useState } from "react";
import { Menu, Phone, X } from "lucide-react";
import { useDemo } from "@/components/sites/studio/demo/store";

/**
 * The menu on a phone: a button that opens the site's pages over everything, with Escape and the close button to
 * leave, focus kept inside while it is open and returned to the button after.
 */
export function MobileMenu({ name, links, current, action, phone }: { name: string; links: { label: string; href: string; slug: string }[]; current: string; action: { label: string; href: string } | null; phone: string }) {
  const demo = useDemo();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const back = button.current;
    panel.current?.querySelector<HTMLElement>("a,button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key === "Tab" && panel.current) {
        const items = panel.current.querySelectorAll<HTMLElement>("a[href],button");
        const first = items[0];
        const last = items[items.length - 1];
        if (!first || !last) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      back?.focus();
    };
  }, [open]);

  return (
    <>
      <button ref={button} type="button" onClick={() => demo.mode !== "edit" && setOpen(true)} className="inline-flex min-h-11 min-w-11 items-center justify-center @5xl:hidden" aria-label="Menu" aria-expanded={open} aria-haspopup="dialog">
        <Menu className="h-6 w-6" aria-hidden="true" />
      </button>
      {open && (
        <div ref={panel} role="dialog" aria-modal="true" aria-label={`${name} menu`} className="fixed inset-0 z-50 flex flex-col bg-[var(--c-bg)] text-[var(--c-text)] motion-safe:animate-[studio-fade_.18s_ease-out]">
          <div className="flex items-center justify-between border-b border-[var(--c-line)] px-5 py-3">
            <span className="studio-h text-xl">{name}</span>
            <button type="button" onClick={() => setOpen(false)} className="inline-flex h-11 w-11 items-center justify-center" aria-label="Close menu">
              <X className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>
          <nav aria-label="Pages" className="flex-1 overflow-y-auto px-5 py-6">
            <ul className="space-y-1">
              {links.map((l) => (
                <li key={l.href}>
                  <a href={l.href} aria-current={l.slug === current ? "page" : undefined} className="studio-h flex min-h-14 items-center border-b border-[var(--c-line)] text-3xl aria-[current=page]:underline aria-[current=page]:underline-offset-8">
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="space-y-3 border-t border-[var(--c-line)] px-5 py-5">
            {action && (
              <a href={action.href} className="studio-btn w-full">
                {action.label}
              </a>
            )}
            {phone && (
              <a href={`tel:${phone.replace(/\s/g, "")}`} className="studio-btn-2 w-full">
                <Phone className="h-4 w-4" aria-hidden="true" /> {phone}
              </a>
            )}
          </div>
        </div>
      )}
    </>
  );
}
