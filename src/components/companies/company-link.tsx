"use client";

import Link from "next/link";
import { createContext, useContext, type ComponentProps, type ReactNode } from "react";

/**
 * A record's name where it is a link — for somebody who may open it. For somebody whose role hasn't that section, the
 * same words without the link (owner, 25 Nov 2026: "if company view permission is not there than hyperlink should not
 * be there for that person" — Support, opening a ticket's customer, landed on a page refused; and on 27 Nov the same for
 * leads, orders and items).
 *
 * Whether they may is the menu's own answer (`accessContextFor`), handed down once by the dashboard layout; the page
 * asks again whatever is drawn here. Outside that layout — the portal, a check script — it is a link, as before.
 *
 * For one record a person can't open though they have the section, the caller says so: `shut`.
 *
 * Use this, not next/link, for anything that may lead to a company, lead, order or item (`RECORD_SECTIONS`); an address
 * that leads to none of them is an ordinary link.
 */

/** The record pages that follow a section, by the module that opens them. */
export const RECORD_SECTIONS = { companies: "/companies", leads: "/leads", orders: "/orders", items: "/items" } as const;
export type RecordSection = keyof typeof RECORD_SECTIONS;

/** The sections this person may not open — none outside the app's layout. */
const ShutSections = createContext<readonly RecordSection[]>([]);

/** `open` is Companies & Contacts (the first of these, kept as it was); `shut`, any of the others not open. */
export function CompanyLinksProvider({ open, shut = [], children }: { open: boolean; shut?: readonly RecordSection[]; children: ReactNode }) {
  const closed = open ? shut.filter((s) => s !== "companies") : [...new Set<RecordSection>(["companies", ...shut])];
  return <ShutSections.Provider value={closed}>{children}</ShutSections.Provider>;
}

/** Whether this person may open companies at all. */
export function useOpensCompanies(): boolean {
  return !useContext(ShutSections).includes("companies");
}

/** The section an address leads into — its page itself and all beneath it, never "/leads-something" — or null. */
export function sectionOf(href: unknown): RecordSection | null {
  if (typeof href !== "string") return null;
  for (const [section, path] of Object.entries(RECORD_SECTIONS)) if (new RegExp(`^${path}(?=$|[/?#])`).test(href)) return section as RecordSection;
  return null;
}

/** /companies itself and all beneath it — never /companies-something else. */
export const leadsToCompanies = (href: unknown): boolean => sectionOf(href) === "companies";

/** The link's classes without what makes it look like one. */
export function plainClasses(className: string | undefined): string | undefined {
  const kept = (className ?? "").split(/\s+/).filter((c) => c && !/^(hover:|focus-visible:|underline$|underline-offset-|text-brand$)/.test(c));
  return kept.length ? kept.join(" ") : undefined;
}

type Props = ComponentProps<typeof Link> & {
  /** This one record is out of their reach. */
  shut?: boolean;
  /** For a button or "Open …", whose words mean nothing without the link: drawn not at all. */
  hideWhenShut?: boolean;
};

export function CompanyLink({ shut = false, hideWhenShut = false, ...link }: Props) {
  const closed = useContext(ShutSections);
  const section = sectionOf(link.href);
  if (section && (shut || closed.includes(section))) {
    if (hideWhenShut) return null;
    return (
      <span className={plainClasses(link.className)} title={link.title}>
        {link.children}
      </span>
    );
  }
  return <Link {...link} />;
}

/** The same, by the name that says it isn't only companies'. */
export const RecordLink = CompanyLink;
