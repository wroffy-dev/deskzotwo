"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Folded on a phone, open everywhere else (owner, 29 Nov 2026: phone layouts for leads and companies). A record's long
 * tail — details, score, the AI cards — sits behind one header a phone opens with a tap; from a tablet up it is simply
 * there, as before, with no header.
 */
export function PhoneFold({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between rounded-xl border border-line bg-surface px-4 py-3 text-left text-sm font-medium text-text md:hidden"
      >
        {title}
        <ChevronDown className={cn("h-4 w-4 text-subtle transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>
      <div className={cn("space-y-6", open ? "mt-4 md:mt-0" : "max-md:hidden")}>{children}</div>
    </div>
  );
}
