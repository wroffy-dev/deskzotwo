"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { clockText, nextDays, rupees, slotsOn, type SiteData } from "@/lib/sites/studio/data";
import { siteHref } from "@/components/sites/studio/href";
import { BagLines, useDemo, type BagLine } from "@/components/sites/studio/demo/store";
import { Confirmation, DemoNote, dayText, demoReference, Field, focusFirstError, Summary, tenDigits, type Errors } from "@/components/sites/studio/demo/form";

/**
 * A bakery's order to collect: the basket, a pickup day and time, and who is coming. The earliest time is the
 * bakery's own notice or the longest any item in the basket needs (a celebration cake, a day or two), whichever is
 * longer, inside its opening hours. On a demo, confirming shows a sample confirmation and empties the basket: nothing
 * reaches the bakery, nothing is paid and no order is written anywhere.
 */

type Contact = { name: string; phone: string; note: string; pay: "counter" | "online" };
const SAMPLE: Contact = { name: "Meera Shah", phone: "90000 00000", note: "", pay: "counter" };

type Placed = { reference: string; lines: BagLine[]; total: number; date: string; time: string; contact: Contact };

export function Pickup({ heading, intro, note, data, menuHref }: { heading: string; intro: string; note: string; data: Pick<SiteData, "hours" | "pickup" | "business" | "products">; menuHref: string }) {
  const demo = useDemo();
  const uid = useId();
  const root = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState<Date | null>(null);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [contact, setContact] = useState<Contact>({ name: "", phone: "", note: "", pay: "counter" });
  const [errors, setErrors] = useState<Errors>({});
  const [placed, setPlaced] = useState<Placed | null>(null);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- pickup times depend on the visitor's clock, known only in the browser
  useEffect(() => setNow(new Date()), []);

  const longest = demo.lines.reduce((n, l) => Math.max(n, l.noticeHours), 0);
  const notice = Math.max(data.pickup.leadHours, longest);
  const needsMost = demo.lines.find((l) => l.noticeHours === longest && longest > data.pickup.leadHours) ?? null;
  const days = useMemo(() => (now ? nextDays(now, data.pickup.daysAhead).map((d) => ({ date: d, slots: slotsOn(data.hours, d, data.pickup.slotMinutes, notice, now) })) : []), [now, data.hours, data.pickup, notice]);
  const first = days.find((d) => d.slots.length > 0) ?? null;
  const slots = days.find((d) => d.date === date)?.slots ?? [];
  const chosenStillFits = !date || slots.includes(time);

  if (placed)
    return (
      <Confirmation
        title="Your order is in"
        reference={placed.reference}
        notDone="This was a demo with sample data. Nothing was sent to the bakery, nothing was paid, and no order was created."
        actions={
          <a href={siteHref(demo.base, menuHref)} className="studio-btn">
            Back to the menu
          </a>
        }
      >
        <ul className="space-y-1 text-sm">
          {placed.lines.map((l) => (
            <li key={l.key} className="flex justify-between gap-3">
              <span>
                {l.qty} × {l.name}
                {l.summary && <span className="text-[var(--s-muted)]"> · {l.summary}</span>}
              </span>
              <span className="tabular-nums">{rupees(l.unit * l.qty)}</span>
            </li>
          ))}
        </ul>
        <Summary
          rows={[
            ["Collect", `${dayText(placed.date)}, ${clockText(placed.time)}`],
            ["From", data.business.address.join(", ")],
            ["Name", placed.contact.name],
            ["Pay", placed.contact.pay === "counter" ? `At the counter · ${rupees(placed.total)}` : `Online · ${rupees(placed.total)}`],
          ]}
        />
        {note && <p className="text-sm text-[var(--s-muted)]">{note}</p>}
      </Confirmation>
    );

  if (demo.lines.length === 0)
    return (
      <div className="space-y-4 py-10 text-center">
        <h1 className="studio-h text-4xl">{heading}</h1>
        <p className="text-[var(--s-muted)]">Your order is empty. Choose something from the menu, then come back here to pick a time.</p>
        <a href={siteHref(demo.base, menuHref)} className="studio-btn">
          See the menu
        </a>
      </div>
    );

  function confirm() {
    if (demo.mode === "edit") return;
    const e: Errors = {};
    if (!date || !time || !chosenStillFits) e.time = "Choose a pickup day, then a time.";
    if (!contact.name.trim()) e.name = "Enter the name for the order.";
    if (!tenDigits(contact.phone)) e.phone = "Enter a 10-digit mobile number.";
    setErrors(e);
    if (Object.keys(e).length) {
      demo.announce(Object.values(e)[0]!);
      focusFirstError(root.current);
      return;
    }
    setPlaced({ reference: demoReference(), lines: demo.lines, total: demo.subtotal, date, time, contact });
    demo.clear();
  }

  const live = demo.mode === "live";
  return (
    <div ref={root} className="grid gap-10 @5xl:grid-cols-[1fr_24rem] @5xl:gap-16">
      <div className="space-y-10">
        <div className="space-y-3">
          <h1 className="studio-h text-4xl @3xl:text-5xl">{heading}</h1>
          {intro && <p className="text-lg text-[var(--s-muted)]">{intro}</p>}
          {live ? (
            <DemoNote>Online orders aren&apos;t open yet. To order, call {data.business.phone || "the bakery"} or come to the counter.</DemoNote>
          ) : (
            <DemoNote>A demo order. Nothing reaches the bakery and nothing is paid.</DemoNote>
          )}
        </div>

        <section className="space-y-4" aria-labelledby={`${uid}-when`}>
          <h2 id={`${uid}-when`} className="studio-h text-2xl">
            When will you collect?
          </h2>
          {now && first && (
            <p className="text-sm text-[var(--s-muted)]">
              {needsMost
                ? `${needsMost.name} needs ${longest} hours' notice, so the earliest pickup is ${dayText(first.date, { weekday: "long", day: "numeric", month: "short" })} at ${clockText(first.slots[0]!)}.`
                : `The earliest pickup is ${dayText(first.date, { weekday: "long", day: "numeric", month: "short" })} at ${clockText(first.slots[0]!)}.`}
            </p>
          )}
          <fieldset>
            <legend className="mb-3 text-sm font-semibold">Day</legend>
            {!now ? (
              <p className="text-[var(--s-muted)]">Finding pickup times…</p>
            ) : (
              <div className="-mx-5 overflow-x-auto px-5 pb-2 @3xl:mx-0 @3xl:px-0">
                <div className="flex w-max gap-2">
                  {days.map((d) => {
                    const on = date === d.date;
                    const none = d.slots.length === 0;
                    const closed = !data.hours.some((h) => h.day === new Date(`${d.date}T00:00`).getDay());
                    return (
                      <label key={d.date} className={`studio-day ${on ? "studio-chip-on" : ""} ${none ? "opacity-45" : ""}`}>
                        <input type="radio" className="sr-only" name={`${uid}-day`} checked={on} disabled={none || live} onChange={() => (setDate(d.date), setTime(""))} />
                        <span className="text-xs uppercase tracking-wide">{dayText(d.date, { weekday: "short" })}</span>
                        <span className="text-xl font-semibold tabular-nums">{dayText(d.date, { day: "numeric" })}</span>
                        <span className="text-xs">{closed ? "Closed" : none ? "Too soon" : dayText(d.date, { month: "short" })}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </fieldset>
          {date && (
            <fieldset>
              <legend className="mb-3 text-sm font-semibold">Time on {dayText(date)}</legend>
              <div className="grid grid-cols-3 gap-2 @3xl:grid-cols-5">
                {slots.map((t) => (
                  <label key={t} className={`studio-chip justify-center ${time === t ? "studio-chip-on" : ""}`}>
                    <input type="radio" className="sr-only" name={`${uid}-time`} checked={time === t} onChange={() => setTime(t)} />
                    {clockText(t)}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {errors.time && (
            <p className="text-sm font-medium text-[var(--studio-error)]" aria-invalid="true" tabIndex={-1}>
              {errors.time}
            </p>
          )}
        </section>

        <section className="space-y-4" aria-labelledby={`${uid}-who`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id={`${uid}-who`} className="studio-h text-2xl">
              Who&apos;s collecting?
            </h2>
            {!live && (
              <button type="button" className="studio-btn-2 !min-h-11 text-sm" onClick={() => (setContact(SAMPLE), setErrors({}))}>
                Fill with sample details
              </button>
            )}
          </div>
          <fieldset className="space-y-4" disabled={live}>
            <legend className="sr-only">Contact</legend>
            <Field id={`${uid}-name`} label="Name for the order" autoComplete="name" value={contact.name} onChange={(v) => setContact((c) => ({ ...c, name: v }))} error={errors.name} />
            <Field id={`${uid}-phone`} label="Mobile number" type="tel" inputMode="tel" autoComplete="tel" value={contact.phone} onChange={(v) => setContact((c) => ({ ...c, phone: v }))} error={errors.phone} hint="We message you when it's ready." />
            <Field id={`${uid}-note`} label="A note for the baker" optional multiline maxLength={240} value={contact.note} onChange={(v) => setContact((c) => ({ ...c, note: v }))} hint="Allergies, candles, a different name on the box." />
          </fieldset>
          <fieldset className="space-y-2" disabled={live}>
            <legend className="mb-2 text-sm font-semibold">Pay</legend>
            {(
              [
                ["counter", "At the counter when you collect", "Cash, card or UPI"],
                ["online", "Online now", "You'd pay on the next screen; the demo has none"],
              ] as const
            ).map(([id, label, hint]) => (
              <label key={id} className={`studio-option ${contact.pay === id ? "studio-option-on" : ""}`}>
                <input type="radio" name={`${uid}-pay`} checked={contact.pay === id} onChange={() => setContact((c) => ({ ...c, pay: id }))} className="h-4 w-4 accent-[var(--s-accent)]" />
                <span>
                  <span className="block font-medium">{label}</span>
                  <span className="block text-sm text-[var(--s-muted)]">{hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
        </section>
      </div>

      <aside className="h-fit space-y-4 rounded-[var(--r)] bg-[var(--s-card)] p-5 @5xl:sticky @5xl:top-28" aria-label="Your basket">
        <h2 className="studio-h text-2xl">Your basket</h2>
        <BagLines />
        <div className="flex items-baseline justify-between border-t border-[var(--s-line)] pt-3 text-lg">
          <span>Total</span>
          <span className="tabular-nums">{rupees(demo.subtotal)}</span>
        </div>
        {date && time && chosenStillFits && <p className="text-sm">Collect {dayText(date, { weekday: "long", day: "numeric", month: "short" })} at {clockText(time)}</p>}
        <button type="button" onClick={confirm} disabled={live} className="studio-btn w-full disabled:cursor-not-allowed disabled:opacity-50">
          {live ? "Online orders open soon" : "Confirm pickup order"}
        </button>
        <a href={siteHref(demo.base, menuHref)} className="block text-center text-sm underline underline-offset-2">
          Add more from the menu
        </a>
      </aside>
    </div>
  );
}
