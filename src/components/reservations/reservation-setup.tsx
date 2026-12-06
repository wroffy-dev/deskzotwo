"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, ExternalLink, Plus } from "lucide-react";
import { saveReservationPage, saveResource, setReservationPageActive, setResourceActive, type PageView, type ReservationSetup, type ResourceView } from "@/actions/reservations";
import { KIND_WORDS, RESERVATION_LIMITS, RESOURCE_KINDS, SLOT_LENGTHS, STEPS, type ReservationMode, type ResourceKind } from "@/lib/reservations/rules";
import { WEEKDAYS, WEEKDAY_NAMES, type WeekHours } from "@/lib/booking/rules";
import { Badge, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";

/**
 * Tables & pages (src/actions/reservations.ts): the tables, rooms, chairs and courts guests reserve, and the pages they
 * reserve them on. A resource is never deleted — taken out of use, it keeps its history. A café adds its tables in one go
 * ("T1" to "T12", four seats each), then a page with its hours.
 */

const RESTAURANT_HOURS = (): WeekHours => {
  const day: [string, string][] = [
    ["12:00", "15:30"],
    ["19:00", "23:00"],
  ];
  return { "1": day, "2": day, "3": day, "4": day, "5": day, "6": day, "7": day };
};

const minutesWords = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`);

export function ReservationSetupScreen({ setup, zone }: { setup: ReservationSetup; zone: string }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const [resource, setResource] = useState<(Omit<ResourceView, "id" | "upcoming" | "sortOrder"> & { id: string | null; count: number }) | null>(null);
  const [page, setPage] = useState<(Omit<PageView, "id" | "url"> & { id: string | null }) | null>(null);
  const [error, setError] = useState<string | null>(null);

  function act(fn: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string, after?: () => void) {
    setError(null);
    run(async () => {
      try {
        const r = await fn();
        if (!r.ok) {
          setError(r.error);
          toast.error(r.error);
          return;
        }
        toast.success(done);
        after?.();
        router.refresh();
      } catch {
        toast.error("That didn't go through — try again.");
      }
    });
  }

  function saveResources() {
    if (!resource) return;
    const { id, count, ...rest } = resource;
    const base = { kind: rest.kind, mode: rest.mode, capacity: rest.capacity, minParty: rest.minParty, area: rest.area ?? "", online: rest.online, notes: rest.notes ?? "", hours: rest.hours };
    if (id || count <= 1) return act(() => saveResource(id, { ...base, name: rest.name }), id ? "Saved" : `${rest.name} added`, () => setResource(null));
    act(
      async () => {
        for (let i = 1; i <= count; i++) {
          const r = await saveResource(null, { ...base, name: `${rest.name}${i}` });
          if (!r.ok) return { ok: false as const, error: `${rest.name}${i}: ${r.error}` };
        }
        return { ok: true as const };
      },
      `${count} added: ${rest.name}1 to ${rest.name}${count}`,
      () => setResource(null),
    );
  }

  function savePage() {
    if (!page) return;
    const { id, active: _active, ...input } = page;
    void _active;
    act(() => saveReservationPage(id, { ...input, description: input.description ?? "", policy: input.policy ?? "" }), id ? "Page saved" : "Page made", () => setPage(null));
  }

  const copy = (url: string) => {
    void navigator.clipboard?.writeText(url).then(
      () => toast.success("Link copied"),
      () => toast.error("Couldn't copy it — select the link instead."),
    );
  };

  const active = setup.resources.filter((r) => r.active);
  const retired = setup.resources.filter((r) => !r.active);

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-text">Tables, rooms and more</h2>
            <p className="text-sm text-muted">What a guest reserves. Group them by area — Indoor, Terrace, First floor.</p>
          </div>
          <Button
            onClick={() =>
              setResource({ id: null, count: active.length ? 1 : 10, kind: "TABLE", name: active.length ? "" : "T", mode: "SLOT", capacity: 4, minParty: 1, area: null, hours: null, active: true, online: true, notes: null })
            }
          >
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            Add
          </Button>
        </div>
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[40rem] text-sm">
            <thead className="bg-surface-sunken text-left text-[11px] font-semibold uppercase tracking-[0.04em] text-muted">
              <tr>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">What</th>
                <th className="px-3 py-2">Seats</th>
                <th className="px-3 py-2">Area</th>
                <th className="px-3 py-2">Online</th>
                <th className="px-3 py-2">Coming up</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {setup.resources.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-muted">
                    None yet. Add your tables — ten at once if you like.
                  </td>
                </tr>
              )}
              {[...active, ...retired].map((r) => (
                <tr key={r.id} className={`border-t border-line/70 ${r.active ? "" : "opacity-60"}`}>
                  <td className="px-3 py-2 font-medium text-text">{r.name}</td>
                  <td className="px-3 py-2 text-muted">
                    {KIND_WORDS[r.kind].one}
                    {r.mode === "NIGHTS" ? " · by the night" : ""}
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {r.minParty > 1 ? `${r.minParty}–` : ""}
                    {r.capacity}
                  </td>
                  <td className="px-3 py-2 text-muted">{r.area ?? "—"}</td>
                  <td className="px-3 py-2">{r.online ? <Badge tone="green">Yes</Badge> : <Badge>Staff only</Badge>}</td>
                  <td className="px-3 py-2 tabular-nums text-muted">{r.upcoming}</td>
                  <td className="px-3 py-2 text-right">
                    <div className="flex justify-end gap-1">
                      {r.active && (
                        <Button size="sm" variant="ghost" onClick={() => setResource({ ...r, count: 1 })}>
                          Change
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => setResourceActive(r.id, !r.active), r.active ? `${r.name} taken out of use` : `${r.name} back in use`)}>
                        {r.active ? "Take out of use" : "Use again"}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-text">Reservation pages</h2>
            <p className="text-sm text-muted">The link guests book on — share it, put it on your website or Google profile.</p>
          </div>
          <Button
            variant="secondary"
            disabled={active.length === 0}
            onClick={() =>
              setPage({
                id: null,
                slug: "",
                title: "Reserve a table",
                description: null,
                mode: "SLOT",
                resourceIds: [],
                hours: RESTAURANT_HOURS(),
                durationMinutes: 90,
                stepMinutes: 30,
                bufferMinutes: 0,
                daysAhead: 30,
                minNoticeMinutes: 60,
                maxPartySize: 8,
                checkInTime: "14:00",
                checkOutTime: "11:00",
                maxNights: 14,
                waitlist: true,
                depositPerPerson: null,
                policy: null,
                active: true,
              })
            }
          >
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            New page
          </Button>
        </div>
        {setup.pages.length === 0 ? (
          <Card className="px-4 py-6 text-center text-sm text-muted">{active.length ? "No pages yet." : "Add a table first, then a page to book it on."}</Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {setup.pages.map((p) => (
              <Card key={p.id} className="space-y-2 px-4 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium text-text">{p.title}</p>
                    <p className="text-xs text-muted">
                      {p.mode === "NIGHTS" ? `Rooms, up to ${p.maxNights} nights` : `Tables, ${minutesWords(p.durationMinutes)} each`} · up to {p.maxPartySize} guests · {p.resourceIds.length ? `${p.resourceIds.length} chosen` : "every one shown online"}
                    </p>
                  </div>
                  {p.active ? <Badge tone="green">Open</Badge> : <Badge>Closed</Badge>}
                </div>
                <div className="flex items-center gap-2 rounded-md bg-surface-sunken px-2 py-1.5 text-xs">
                  <span className="min-w-0 flex-1 truncate font-mono text-text">{p.url}</span>
                  <button type="button" aria-label="Copy the link" onClick={() => copy(p.url)} className="text-muted hover:text-text">
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                  <a href={p.url} target="_blank" rel="noreferrer" aria-label="Open the page" className="text-muted hover:text-text">
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
                <div className="flex justify-end gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setPage({ ...p, id: p.id })}>
                    Change
                  </Button>
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => setReservationPageActive(p.id, !p.active), p.active ? "Page closed" : "Page open")}>
                    {p.active ? "Close" : "Open"}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
        {!setup.depositsReady && <p className="text-xs text-subtle">Deposits on bookings arrive with the walk-in customers and deposits update; a deposit set on a page is asked once it does.</p>}
      </section>

      {resource && (
        <Dialog open onClose={() => setResource(null)} title={resource.id ? `Change ${resource.name}` : "Add tables, rooms or more"} wide>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              saveResources();
            }}
          >
            {error && (
              <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">
                {error}
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="res-kind">What</Label>
                <Select
                  id="res-kind"
                  value={resource.kind}
                  onChange={(e) => {
                    const kind = e.target.value as ResourceKind;
                    setResource({ ...resource, kind, mode: resource.id ? resource.mode : KIND_WORDS[kind].mode });
                  }}
                >
                  {RESOURCE_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {KIND_WORDS[k].one}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="res-mode">Booked</Label>
                <Select id="res-mode" value={resource.mode} onChange={(e) => setResource({ ...resource, mode: e.target.value as ReservationMode })}>
                  <option value="SLOT">By the time</option>
                  <option value="NIGHTS">By the night</option>
                </Select>
              </div>
              {!resource.id && (
                <div className="space-y-1.5">
                  <Label htmlFor="res-count">How many</Label>
                  <Input id="res-count" type="number" min={1} max={50} value={resource.count} onChange={(e) => setResource({ ...resource, count: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })} />
                </div>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="res-name">{resource.count > 1 && !resource.id ? "Names start with" : "Name"}</Label>
                <Input id="res-name" required maxLength={RESERVATION_LIMITS.resourceName} value={resource.name} onChange={(e) => setResource({ ...resource, name: e.target.value })} placeholder="T" />
                {resource.count > 1 && !resource.id && (
                  <p className="text-xs text-muted">
                    {resource.name || "T"}1 to {resource.name || "T"}
                    {resource.count}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="res-capacity">Seats</Label>
                <Input id="res-capacity" type="number" min={1} max={RESERVATION_LIMITS.capacity} value={resource.capacity} onChange={(e) => setResource({ ...resource, capacity: Number(e.target.value) })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="res-min">Smallest party online</Label>
                <Input id="res-min" type="number" min={1} max={resource.capacity} value={resource.minParty} onChange={(e) => setResource({ ...resource, minParty: Number(e.target.value) })} />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="res-area">Area</Label>
                <Input id="res-area" maxLength={RESERVATION_LIMITS.area} value={resource.area ?? ""} onChange={(e) => setResource({ ...resource, area: e.target.value || null })} placeholder="Indoor, Terrace…" />
              </div>
              <label className="flex items-center gap-2 pt-6 text-sm text-text">
                <input type="checkbox" checked={resource.online} onChange={(e) => setResource({ ...resource, online: e.target.checked })} />
                Guests can book it online
              </label>
            </div>
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-sm text-text">
                <input type="checkbox" checked={!!resource.hours} onChange={(e) => setResource({ ...resource, hours: e.target.checked ? RESTAURANT_HOURS() : null })} />
                Its own hours (otherwise the page&apos;s)
              </label>
              {resource.hours && <HoursEditor hours={resource.hours} zone={zone} onChange={(hours) => setResource({ ...resource, hours })} />}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="res-notes">Notes for the team</Label>
              <Input id="res-notes" maxLength={RESERVATION_LIMITS.resourceNotes} value={resource.notes ?? ""} onChange={(e) => setResource({ ...resource, notes: e.target.value || null })} placeholder="By the window, wheelchair friendly…" />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setResource(null)}>
                Close
              </Button>
              <Button type="submit" disabled={pending || !resource.name.trim()}>
                {pending ? "Saving…" : resource.id ? "Save" : resource.count > 1 ? `Add ${resource.count}` : "Add"}
              </Button>
            </div>
          </form>
        </Dialog>
      )}

      {page && (
        <Dialog open onClose={() => setPage(null)} title={page.id ? `Change ${page.title}` : "New reservation page"} wide>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              savePage();
            }}
          >
            {error && (
              <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">
                {error}
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="page-title">Title</Label>
                <Input id="page-title" required maxLength={RESERVATION_LIMITS.title} value={page.title} onChange={(e) => setPage({ ...page, title: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="page-slug">Address</Label>
                <div className="flex items-center gap-1 text-sm text-muted">
                  <span className="shrink-0">/reserve/</span>
                  <Input id="page-slug" required pattern="[a-z0-9][a-z0-9\-]{2,40}" title="3 to 41 lower-case letters, digits and hyphens, starting with a letter or digit" value={page.slug} onChange={(e) => setPage({ ...page, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })} placeholder="table" />
                </div>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="page-description">What guests read first</Label>
              <Textarea id="page-description" rows={2} maxLength={RESERVATION_LIMITS.description} value={page.description ?? ""} onChange={(e) => setPage({ ...page, description: e.target.value || null })} />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="page-mode">It books</Label>
                <Select id="page-mode" value={page.mode} disabled={!!page.id} onChange={(e) => setPage({ ...page, mode: e.target.value as ReservationMode, resourceIds: [] })}>
                  <option value="SLOT">Tables, by the time</option>
                  <option value="NIGHTS">Rooms, by the night</option>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="page-party">Largest party online</Label>
                <Input id="page-party" type="number" min={1} max={RESERVATION_LIMITS.party} value={page.maxPartySize} onChange={(e) => setPage({ ...page, maxPartySize: Number(e.target.value) })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="page-ahead">Days ahead</Label>
                <Input id="page-ahead" type="number" min={1} max={365} value={page.daysAhead} onChange={(e) => setPage({ ...page, daysAhead: Number(e.target.value) })} />
              </div>
            </div>
            {page.mode === "SLOT" ? (
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="page-duration">A booking holds the table</Label>
                  <Select id="page-duration" value={page.durationMinutes} onChange={(e) => setPage({ ...page, durationMinutes: Number(e.target.value) })}>
                    {SLOT_LENGTHS.map((m) => (
                      <option key={m} value={m}>
                        {minutesWords(m)}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="page-step">Start every</Label>
                  <Select id="page-step" value={page.stepMinutes} onChange={(e) => setPage({ ...page, stepMinutes: Number(e.target.value) })}>
                    {STEPS.map((m) => (
                      <option key={m} value={m}>
                        {minutesWords(m)}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="page-buffer">Gap to reset (min)</Label>
                  <Input id="page-buffer" type="number" min={0} max={120} value={page.bufferMinutes} onChange={(e) => setPage({ ...page, bufferMinutes: Number(e.target.value) })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="page-notice">Notice (min)</Label>
                  <Input id="page-notice" type="number" min={0} max={20160} value={page.minNoticeMinutes} onChange={(e) => setPage({ ...page, minNoticeMinutes: Number(e.target.value) })} />
                </div>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="page-in">Check in from</Label>
                  <Input id="page-in" type="time" value={page.checkInTime} onChange={(e) => setPage({ ...page, checkInTime: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="page-out">Check out by</Label>
                  <Input id="page-out" type="time" value={page.checkOutTime} onChange={(e) => setPage({ ...page, checkOutTime: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="page-nights">Longest stay online</Label>
                  <Input id="page-nights" type="number" min={1} max={60} value={page.maxNights} onChange={(e) => setPage({ ...page, maxNights: Number(e.target.value) })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="page-notice-n">Notice (min)</Label>
                  <Input id="page-notice-n" type="number" min={0} max={20160} value={page.minNoticeMinutes} onChange={(e) => setPage({ ...page, minNoticeMinutes: Number(e.target.value) })} />
                </div>
              </div>
            )}
            <fieldset className="space-y-1.5">
              <legend className="text-xs font-medium text-text">Offered on this page (none ticked: every one bookable online)</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {active
                  .filter((r) => r.mode === page.mode)
                  .map((r) => (
                    <label key={r.id} className="flex items-center gap-1.5 text-sm">
                      <input
                        type="checkbox"
                        checked={page.resourceIds.includes(r.id)}
                        onChange={(e) => setPage({ ...page, resourceIds: e.target.checked ? [...page.resourceIds, r.id] : page.resourceIds.filter((x) => x !== r.id) })}
                      />
                      {r.name} <span className="text-xs text-muted">({r.capacity})</span>
                    </label>
                  ))}
              </div>
            </fieldset>
            {page.mode === "SLOT" && <HoursEditor hours={page.hours} zone={zone} onChange={(hours) => setPage({ ...page, hours })} />}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-sm text-text">
                <input type="checkbox" checked={page.waitlist} onChange={(e) => setPage({ ...page, waitlist: e.target.checked })} />
                Keep a waitlist when nothing is free
              </label>
              <div className="space-y-1.5">
                <Label htmlFor="page-deposit">Deposit per guest (₹, optional)</Label>
                <Input
                  id="page-deposit"
                  type="number"
                  min={0}
                  step="1"
                  value={page.depositPerPerson ?? ""}
                  onChange={(e) => setPage({ ...page, depositPerPerson: e.target.value === "" ? null : Number(e.target.value) })}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="page-policy">Your policy (shown before they book)</Label>
              <Textarea id="page-policy" rows={2} maxLength={RESERVATION_LIMITS.policy} value={page.policy ?? ""} onChange={(e) => setPage({ ...page, policy: e.target.value || null })} placeholder="We hold a table for 15 minutes." />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setPage(null)}>
                Close
              </Button>
              <Button type="submit" disabled={pending || !page.title.trim() || !page.slug.trim()}>
                {pending ? "Saving…" : page.id ? "Save" : "Make the page"}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}

/** A week's hours: each day closed, or open for one or two sittings (lunch and dinner). */
function HoursEditor({ hours, zone, onChange }: { hours: WeekHours; zone: string; onChange: (hours: WeekHours) => void }) {
  const set = (d: (typeof WEEKDAYS)[number], ranges: [string, string][]) => onChange({ ...hours, [d]: ranges } as WeekHours);
  return (
    <fieldset className="space-y-2">
      <legend className="text-xs font-medium text-text">Hours ({zone.replace(/_/g, " ")})</legend>
      {WEEKDAYS.map((d) => {
        const ranges = hours[d] ?? [];
        return (
          <div key={d} className="flex flex-wrap items-center gap-2 text-sm">
            <label className="flex w-28 items-center gap-2">
              <input type="checkbox" checked={ranges.length > 0} onChange={(e) => set(d, e.target.checked ? [["12:00", "23:00"]] : [])} />
              {WEEKDAY_NAMES[d].slice(0, 3)}
            </label>
            {ranges.length === 0 ? (
              <span className="text-xs text-subtle">Closed</span>
            ) : (
              <>
                {ranges.map((range, i) => (
                  <span key={i} className="flex items-center gap-1">
                    {i > 0 && <span className="text-muted">and</span>}
                    <Input aria-label={`${WEEKDAY_NAMES[d]} from`} type="time" className="w-28" value={range[0]} onChange={(e) => set(d, ranges.map((r, j) => (j === i ? [e.target.value, r[1]] : r)))} />
                    <span className="text-muted">–</span>
                    <Input aria-label={`${WEEKDAY_NAMES[d]} to`} type="time" className="w-28" value={range[1]} onChange={(e) => set(d, ranges.map((r, j) => (j === i ? [r[0], e.target.value] : r)))} />
                  </span>
                ))}
                {ranges.length === 1 ? (
                  <button type="button" className="text-xs text-brand hover:underline" onClick={() => set(d, [...ranges, ["19:00", "23:00"]])}>
                    + second sitting
                  </button>
                ) : (
                  <button type="button" className="text-xs text-muted hover:underline" onClick={() => set(d, ranges.slice(0, 1))}>
                    one sitting
                  </button>
                )}
              </>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}
