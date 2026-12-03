"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Clock, LogOut, Search, UserRound, Users } from "lucide-react";
import type { VisitorPurpose, VisitorStatus } from "@prisma/client";
import { checkOut, closeStaleVisits, undoCheckOut, visitorsInMatching } from "@/actions/visitor";
import { Badge, Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { Pagination } from "@/components/ui/pagination";
import { useClock } from "@/components/time/clock-provider";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

type Entry = {
  id: string;
  purpose: VisitorPurpose;
  name: string;
  phone: string;
  company: string | null;
  email: string | null;
  note: string | null;
  photoDataUrl: string | null;
  checkedInAt: string | Date;
  checkedOutAt: string | Date | null;
  status: VisitorStatus;
  badgeNo: number | null;
  host: { id: string; name: string } | null;
  department: { name: string } | null;
  kiosk: { name: string } | null;
  companions: { id: string; name: string }[];
  /** Signed out by the visitor themselves: at the tablet, or by their welcome email's link. */
  selfOut?: "TABLET" | "LINK" | null;
};

const purposeLabels: Record<VisitorPurpose, string> = {
  MEETING: "Meeting",
  INTERVIEW: "Interview",
  DELIVERY: "Delivery",
  VENDOR: "Vendor",
  OTHER: "Other",
};

type Tab = "IN" | "OUT" | "ALL";

/** "45 min", "2 h 10 min" — how long they were, or have been, in the building. */
function stayed(from: string | Date, to: string | Date | null, now: number): string {
  const minutes = Math.max(0, Math.round(((to ? new Date(to).getTime() : now) - new Date(from).getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const days = Math.floor(minutes / 1440);
  if (days >= 1) return `${days} day${days === 1 ? "" : "s"}`;
  return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
}

/** Initials for a visitor without a photo. */
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");

/**
 * The book, as cards (owner, 30 Nov 2026: "improve this ui may be card style, also how the reception person will signoff
 * the person who left the office").
 *
 * Who is still in the building comes first and is counted at the top, because that is the number somebody wants in the
 * one situation where this module stops being administrative — a fire alarm. Reception signs a visitor out from their
 * card, or by typing their badge number, name or phone in the box and pressing Enter when one person matches; a sign-out
 * can be taken back for a few minutes, in case it was the wrong person.
 */
export type VisitorBookPage = {
  rows: Entry[];
  status: Tab;
  q: string;
  range: { from: string | null; to: string | null } | null;
  counts: Record<Tab, number>;
  stale: number;
  inNow: number;
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export function VisitorBook({ book }: { book: VisitorBookPage }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const clock = useClock();
  const [pending, startTransition] = useTransition();
  const [photo, setPhoto] = useState<{ src: string; name: string } | null>(null);
  const tab = book.status;
  const [query, setQuery] = useState(book.q);
  const [now, setNow] = useState(() => Date.now());
  const [leaving, setLeaving] = useState<Set<string>>(new Set());
  const findRef = useRef<HTMLInputElement>(null);

  // The minutes in the building move on while the page is open.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  /** The list's address with these changed — back to page 1, since the rows change. */
  const go = useCallback(
    (next: Record<string, string | null>) => {
      const p = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(next)) {
        if (v) p.set(k, v);
        else p.delete(k);
      }
      p.delete("page");
      router.replace(`${pathname}${p.size ? `?${p}` : ""}`, { scroll: false });
    },
    [params, pathname, router],
  );

  // The search runs on the server, across every page, a moment after typing stops.
  useEffect(() => {
    if (query.trim() === book.q) return;
    const t = setTimeout(() => go({ q: query.trim() || null }), 350);
    return () => clearTimeout(t);
  }, [query, book.q, go]);

  const entries = book.rows;
  const onSite = entries.filter((e) => e.status === "IN" && !leaving.has(e.id));
  // An earlier day on the workspace's calendar — not the browser's, which may be in another zone.
  const today = clock.today();
  const isStale = (e: Entry) => e.status === "IN" && clock.dateKey(new Date(e.checkedInAt)) !== today;
  const shown = tab === "IN" ? onSite : entries;

  function signOut(e: Entry) {
    setLeaving((s) => new Set(s).add(e.id));
    startTransition(async () => {
      const result = await checkOut(e.id);
      if (!result.ok) {
        setLeaving((s) => {
          const next = new Set(s);
          next.delete(e.id);
          return next;
        });
        toast.error(result.error);
        return;
      }
      toast.success(`${e.name} signed out.`, {
        action: {
          label: "Undo",
          onClick: () =>
            startTransition(async () => {
              const back = await undoCheckOut(e.id);
              if (!back.ok) return void toast.error(back.error);
              setLeaving((s) => {
                const next = new Set(s);
                next.delete(e.id);
                return next;
              });
              router.refresh();
            }),
        },
      });
      router.refresh();
    });
  }

  /** Enter in the box: the one person in the building it matches — on any page — is signed out. */
  function signOutTyped() {
    const typed = query.trim();
    if (!typed) return;
    startTransition(async () => {
      const found = await visitorsInMatching(typed);
      if (!found) return void toast.error("You can't see the visitor book.");
      if (found.length === 1) {
        signOut({ id: found[0]!.id, name: found[0]!.name } as Entry);
        setQuery("");
        go({ q: null });
        findRef.current?.focus();
      } else if (found.length === 0) toast.error(`Nobody in the building matches “${typed}”.`);
      else toast.info(`${found.length >= 5 ? "Several" : found.length} people match — sign the right one out from their card.`);
    });
  }

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: "IN", label: book.range ? "In, of these days" : "In the building", count: book.counts.IN },
    { key: "OUT", label: "Signed out", count: book.counts.OUT },
    { key: "ALL", label: "All", count: book.counts.ALL },
  ];
  const dated = book.range ? (book.range.from === book.range.to ? clock.dayMonth(`${book.range.from}T12:00:00Z`) : `${book.range.from ? clock.dayMonth(`${book.range.from}T12:00:00Z`) : "…"} – ${book.range.to ? clock.dayMonth(`${book.range.to}T12:00:00Z`) : "…"}`) : null;

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-3 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-success-bg text-success">
                <Users aria-hidden="true" className="h-4 w-4" />
              </span>
              <span className="text-sm text-text">
                <span className="text-lg font-semibold">{book.inNow}</span> in the building now
              </span>
            </div>
            {book.stale > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-warning">{book.stale} never signed out from an earlier day</span>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={pending}
                  onClick={() =>
                    startTransition(async () => {
                      await closeStaleVisits();
                      router.refresh();
                    })
                  }
                >
                  Close them off
                </Button>
              </div>
            )}
          </div>
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              signOutTyped();
            }}
          >
            <div className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
              <Input
                ref={findRef}
                aria-label="Find a visitor"
                className="pl-9"
                aria-describedby="visitor-find-hint"
                placeholder="Badge no., name or phone"
                value={query}
                onChange={(ev) => setQuery(ev.target.value)}
              />
            </div>
            <p id="visitor-find-hint" className="mt-1 text-[11px] text-subtle">
              Someone leaving? Type their badge number and press Enter — when one person in the building matches, they&apos;re signed out.
            </p>
          </form>
          <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="tablist" aria-label="Show" className="flex flex-wrap gap-1.5">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => go({ status: t.key === "IN" ? null : t.key })}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium",
                  tab === t.key ? "border-brand bg-brand text-white" : "border-line bg-surface text-muted hover:text-text",
                )}
              >
                {t.label} <span className={tab === t.key ? "opacity-80" : "text-subtle"}>{t.count}</span>
              </button>
            ))}
          </div>
          {/* Who was here on a day, or between two (owner, 30 Nov 2026): the visits that began on those days. */}
          <div className="flex flex-wrap items-center gap-2">
            <DateRangePicker fromParam="from" toParam="to" label="Visited on" />
            {book.range && (
              <button type="button" className="text-xs text-muted hover:text-text" onClick={() => go({ from: null, to: null, onDate: null })}>
                Clear dates
              </button>
            )}
          </div>
          </div>
          {dated && (
            <p className="text-xs text-muted">
              Showing visitors who came in on {dated}
              {book.q ? `, matching “${book.q}”` : ""}.
            </p>
          )}
        </CardContent>
      </Card>

      {shown.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted">
            {book.q ? "Nobody matches that." : dated ? `Nobody here for ${dated}.` : tab === "IN" ? "Nobody is in the building." : "Nobody signed in during the last seven days."}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((e) => {
            const inside = e.status === "IN" && !leaving.has(e.id);
            const old = isStale(e);
            return (
              <Card key={e.id} className={cn("flex flex-col", !inside && "opacity-80")}>
                <CardContent className="flex flex-1 flex-col gap-3 py-4">
                  <div className="flex items-start gap-3">
                    {e.photoDataUrl ? (
                      // Opens larger on a click (owner, 18 Nov 2026: "on click photo expand of visitors").
                      <button
                        type="button"
                        onClick={() => setPhoto({ src: e.photoDataUrl!, name: e.name })}
                        className="shrink-0 cursor-zoom-in rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                        aria-label={`See ${e.name}'s photo larger`}
                        title="See it larger"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={e.photoDataUrl} alt="" className="h-16 w-16 rounded-xl object-cover" />
                      </button>
                    ) : (
                      <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-surface-sunken text-base font-semibold text-muted">{initials(e.name) || "—"}</div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="truncate text-sm font-semibold text-text" title={e.name}>
                          {e.name}
                        </p>
                        {e.badgeNo !== null && <span className="shrink-0 rounded-md bg-surface-sunken px-1.5 py-0.5 font-mono text-[11px] text-muted">#{e.badgeNo}</span>}
                      </div>
                      {e.company && <p className="truncate text-xs text-muted">{e.company}</p>}
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <Badge tone="default">{purposeLabels[e.purpose]}</Badge>
                        {inside ? (
                          <Badge tone={old ? "amber" : "green"}>{old ? `In since ${clock.dayMonth(e.checkedInAt)}` : "In"}</Badge>
                        ) : (
                          <Badge tone={e.status === "ABANDONED" ? "amber" : "default"}>{e.status === "ABANDONED" ? "Not signed out" : "Signed out"}</Badge>
                        )}
                      </div>
                    </div>
                  </div>

                  <dl className="space-y-1 text-xs">
                    <div className="flex items-center gap-1.5 text-text">
                      <UserRound aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-subtle" />
                      <dt className="sr-only">Host</dt>
                      <dd className="truncate">{e.host ? `To see ${e.host.name}` : e.department ? `For ${e.department.name}` : "No host recorded"}</dd>
                    </div>
                    <div className="flex items-center gap-1.5 text-muted">
                      <Clock aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-subtle" />
                      <dt className="sr-only">Time</dt>
                      <dd>
                        In {clock.time(e.checkedInAt)}
                        {e.checkedOutAt ? ` · out ${clock.time(e.checkedOutAt)}` : ""}
                        {e.selfOut === "TABLET" ? " at the tablet" : e.selfOut === "LINK" ? " by email link" : ""}
                        {e.status !== "ABANDONED" && <span className="text-subtle"> · {stayed(e.checkedInAt, e.checkedOutAt, now)}</span>}
                        {clock.dateKey(new Date(e.checkedInAt)) !== today && <span className="text-subtle"> · {clock.dayMonth(e.checkedInAt)}</span>}
                      </dd>
                    </div>
                    <div className="truncate pl-5 text-subtle">{[e.phone, e.email, e.kiosk?.name].filter(Boolean).join(" · ")}</div>
                    {e.companions.length > 0 && <div className="pl-5 text-muted">With {e.companions.map((c) => c.name).join(", ")}</div>}
                    {e.note && <p className="line-clamp-2 pl-5 text-muted">{e.note}</p>}
                  </dl>

                  {inside && (
                    <Button className="mt-auto w-full" variant="secondary" disabled={pending && leaving.has(e.id)} onClick={() => signOut(e)}>
                      <LogOut aria-hidden="true" className="mr-1.5 h-4 w-4" />
                      Sign out
                    </Button>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {book.totalPages > 1 && <Pagination page={book.page} pageSize={book.pageSize} total={book.total} totalPages={book.totalPages} pageSizes={[24, 48, 96]} label="visitors" />}

      <Dialog open={!!photo} onClose={() => setPhoto(null)} title={photo?.name ?? "Visitor"} wide>
        {photo && (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img src={photo.src} alt={`${photo.name}, as photographed at sign-in`} className="mx-auto max-h-[70vh] w-auto rounded-lg object-contain" />
        )}
      </Dialog>
    </div>
  );
}
