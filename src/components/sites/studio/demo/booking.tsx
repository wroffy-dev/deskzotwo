"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { clockText, nextDays, rupees, slotsOn, type SiteData } from "@/lib/sites/studio/data";
import { BOOKING_PATH, newPlaceKey } from "@/lib/sites/order-form";
import { Picture } from "@/components/sites/studio/art";
import { siteHref } from "@/components/sites/studio/href";
import { useDemo } from "@/components/sites/studio/demo/store";
import { placeOnSite } from "@/components/sites/studio/demo/place";
import { Confirmation, DemoNote, dayText, demoReference, emailLike, Field, focusFirstError, SendError, Summary, tenDigits, UpdatesConsent, type Errors } from "@/components/sites/studio/demo/form";

/**
 * A clinic's appointment journey: treatment, dentist, day and time, the patient's details, then a review. The times
 * come from the clinic's opening hours, the slot length, the notice it needs and the days each dentist works
 * (src/lib/sites/studio/data.ts slotsOn) — worked out in the visitor's browser, and again on the server. A link can
 * choose the treatment or the dentist in advance (?s=checkup, ?p=dr-ananya).
 *
 *   · On a demo, confirming shows a sample confirmation: nothing is booked, nobody is messaged, no patient record is made.
 *   · On a published site that takes appointment requests (Website › Settings), it sends the request to the site's host
 *     (src/lib/sites/order-form.ts): kept as a request the clinic confirms or declines in Website › Bookings.
 */

const STEPS = ["Treatment", "Dentist", "Day and time", "Your details", "Confirm"] as const;
const ANY = "any";

type Details = {
  name: string;
  phone: string;
  email: string;
  first: boolean;
  note: string;
  updates: boolean;
};
const SAMPLE: Details = {
  name: "Rohan Iyer",
  phone: "90000 00000",
  email: "rohan@example.com",
  first: true,
  note: "",
  updates: false,
};

export function Booking({
  heading,
  intro,
  note,
  data,
  place,
}: {
  heading: string;
  intro: string;
  note: string;
  data: Pick<SiteData, "services" | "people" | "hours" | "booking" | "business">;
  place: { page: string; section: string };
}) {
  const demo = useDemo();
  const takes = demo.mode === "live" && demo.takes.bookings;
  const uid = useId();
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [service, setService] = useState("");
  const [person, setPerson] = useState(ANY);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [details, setDetails] = useState<Details>({
    name: "",
    phone: "",
    email: "",
    first: true,
    note: "",
    updates: false,
  });
  const [errors, setErrors] = useState<Errors>({});
  const [now, setNow] = useState<Date | null>(null);
  const [done, setDone] = useState<{ reference: string; real: boolean } | null>(null);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState("");
  const moved = useRef(false);
  const shownAt = useRef(0);
  const placeKey = useRef("");

  useEffect(() => {
    shownAt.current = Date.now();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- times depend on the visitor's clock, known only in the browser
    setNow(new Date());
    if (demo.mode === "edit") return;
    const q = new URLSearchParams(window.location.search);
    const s = q.get("s");
    const p = q.get("p");
    if (s && data.services.some((x) => x.id === s)) {
      setService(s);
      setStep(1);
    }
    if (p && data.people.some((x) => x.id === p)) {
      setPerson(p);
      const doesIt = data.people.find((x) => x.id === p)?.services ?? [];
      if (!s && doesIt.length === 1) setService(doesIt[0]!);
    }
  }, [demo.mode, data.services, data.people]);

  useEffect(() => {
    if (!moved.current) return;
    stepHeading.current?.focus();
  }, [step]);

  const chosen = data.services.find((s) => s.id === service) ?? null;
  const who = data.people.filter((p) => !service || p.services.length === 0 || p.services.includes(service));
  const dentist = data.people.find((p) => p.id === person) ?? null;
  const workingDays = useMemo(() => {
    const team = dentist ? [dentist] : who;
    if (!team.length) return null;
    return new Set(team.flatMap((p) => p.days));
  }, [dentist, who]);
  const days = useMemo(() => {
    if (!now) return [];
    return nextDays(now, data.booking.daysAhead).map((d) => {
      const [y, m, dd] = d.split("-").map(Number) as [number, number, number];
      const dow = new Date(y, m - 1, dd).getDay();
      const slots = workingDays && !workingDays.has(dow) ? [] : slotsOn(data.hours, d, data.booking.slotMinutes, data.booking.leadHours, now);
      return { date: d, slots };
    });
  }, [now, data.hours, data.booking, workingDays]);
  const slots = days.find((d) => d.date === date)?.slots ?? [];

  function go(next: number) {
    moved.current = true;
    setErrors({});
    setStep(next);
  }

  function continueFrom() {
    if (demo.mode === "edit") return;
    const e: Errors = {};
    if (step === 0 && !service) e.service = "Choose a treatment.";
    if (step === 2 && (!date || !time)) e.time = "Choose a day, then a time.";
    if (step === 3) {
      if (!details.name.trim()) e.name = "Enter the patient's name.";
      if (!tenDigits(details.phone)) e.phone = "Enter a 10-digit mobile number.";
      if (details.email.trim() && !emailLike(details.email)) e.email = "Enter an email address, like name@example.com, or leave it empty.";
    }
    setErrors(e);
    if (Object.keys(e).length) {
      focusFirstError(form.current);
      demo.announce(Object.values(e)[0]!);
      return;
    }
    if (step === 0 && person !== ANY && !who.some((p) => p.id === person)) setPerson(ANY);
    go(step + 1);
  }

  async function send() {
    setSending(true);
    setFailure("");
    placeKey.current ||= newPlaceKey();
    const got = await placeOnSite(
      siteHref(demo.base, BOOKING_PATH),
      {
        page: place.page,
        section: place.section,
        service,
        person: person === ANY ? "" : person,
        date,
        time,
        name: details.name,
        phone: details.phone,
        email: details.email,
        first: details.first,
        note: details.note,
        updates: details.updates,
        key: placeKey.current,
      },
      shownAt.current,
    );
    setSending(false);
    if (!got.ok) {
      if (got.errors && (got.errors.name || got.errors.phone || got.errors.email)) {
        setErrors(got.errors);
        go(3);
      } else if (got.stale) {
        // The time, the dentist or the treatment can't be had now: back to choosing a time, from this moment.
        setNow(new Date());
        setTime("");
        go(2);
      }
      setFailure(got.message);
      demo.announce(got.message);
      return;
    }
    placeKey.current = "";
    setDone({ reference: got.reference, real: true });
  }

  function confirmBooking() {
    if (demo.mode === "edit" || sending) return;
    if (takes) return void send();
    setDone({ reference: demoReference(), real: false });
  }

  if (done)
    return (
      <Confirmation
        title="Your appointment is requested"
        reference={done.reference}
        notDone={done.real ? undefined : "This was a demo with sample data. No appointment was booked, nobody was called or messaged, and no patient record was made."}
        after={done.real ? `The clinic will call you${details.updates ? " or message you on WhatsApp" : ""} to confirm it.${data.business.phone ? ` Questions? Call ${data.business.phone}.` : ""}` : undefined}
        actions={
          <a href={siteHref(demo.base, "/")} className="studio-btn">
            Back to the home page
          </a>
        }
      >
        <Summary
          rows={[
            ["Treatment", chosen?.name ?? ""],
            ["Dentist", dentist?.name ?? "Any available dentist"],
            ["When", `${dayText(date)}, ${clockText(time)}`],
            ["Patient", `${details.name} · ${details.phone}`],
          ]}
        />
        {note && <p className="text-sm text-[var(--s-muted)]">{note}</p>}
      </Confirmation>
    );

  // A published site that doesn't take appointment requests: the journey is shown, and can't be used.
  const live = demo.mode === "live" && !takes;
  const groups = [...new Set(data.services.map((s) => s.category))];

  return (
    <div className="grid gap-10 @5xl:grid-cols-[1fr_22rem] @5xl:gap-16">
      <div className="space-y-8" ref={form}>
        <div className="space-y-3">
          <h1 className="studio-h text-4xl @3xl:text-5xl">{heading}</h1>
          {intro && <p className="text-lg text-[var(--s-muted)]">{intro}</p>}
          {live ? (
            <DemoNote>
              Online booking isn&apos;t open yet. To book, call {data.business.phone || "the clinic"}.
            </DemoNote>
          ) : takes ? null : (
            <DemoNote>A demo booking with sample dentists and times. Nothing is booked or sent.</DemoNote>
          )}
        </div>

        <ol className="flex flex-wrap gap-x-5 gap-y-2 text-sm" aria-label="Steps">
          {STEPS.map((label, i) => (
            <li key={label} className="flex items-center gap-2" aria-current={i === step ? "step" : undefined}>
              <span className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${i < step ? "bg-[var(--s-accent)] text-[var(--s-on-accent)]" : i === step ? "border-2 border-[var(--s-accent)]" : "border border-[var(--s-line-strong)] text-[var(--s-muted)]"}`}>
                {i < step ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : i + 1}
              </span>
              {i < step ? (
                <button type="button" className="underline underline-offset-2" onClick={() => go(i)}>
                  {label}
                  <span className="sr-only"> (change)</span>
                </button>
              ) : (
                <span className={i === step ? "font-semibold" : "text-[var(--s-muted)]"}>{label}</span>
              )}
            </li>
          ))}
        </ol>

        <section aria-labelledby={`${uid}-step`} className="space-y-5">
          <h2 id={`${uid}-step`} ref={stepHeading} tabIndex={-1} className="studio-h text-2xl outline-none">
            {["Which treatment?", "Who would you like to see?", "When suits you?", "Who is the appointment for?", "Check and confirm"][step]}
          </h2>

          {step === 0 && (
            <fieldset aria-describedby={errors.service ? `${uid}-service-error` : undefined} aria-invalid={errors.service ? true : undefined} className="space-y-6">
              <legend className="sr-only">Treatment</legend>
              {groups.map((g) => (
                <div key={g} className="space-y-2">
                  <p className="text-sm font-semibold text-[var(--s-muted)]">{g}</p>
                  <div className="grid gap-2 @3xl:grid-cols-2">
                    {data.services
                      .filter((s) => s.category === g)
                      .map((s) => (
                        <label key={s.id} className={`studio-option ${service === s.id ? "studio-option-on" : ""}`}>
                          <input type="radio" name={`${uid}-service`} checked={service === s.id} onChange={() => setService(s.id)} className="h-4 w-4 accent-[var(--s-accent)]" disabled={live} />
                          <span className="flex-1">
                            <span className="block font-medium">{s.name}</span>
                            <span className="block text-sm text-[var(--s-muted)]">
                              About {s.durationMin} min
                              {s.priceFrom !== null ? ` · from ${rupees(s.priceFrom)}` : " · priced at your visit"}
                            </span>
                          </span>
                        </label>
                      ))}
                  </div>
                </div>
              ))}
              {errors.service && (
                <p id={`${uid}-service-error`} className="text-sm font-medium text-[var(--studio-error)]">
                  {errors.service}
                </p>
              )}
            </fieldset>
          )}

          {step === 1 && (
            <fieldset className="grid gap-3 @3xl:grid-cols-2">
              <legend className="sr-only">Dentist</legend>
              <label className={`studio-option ${person === ANY ? "studio-option-on" : ""}`}>
                <input type="radio" name={`${uid}-person`} checked={person === ANY} onChange={() => setPerson(ANY)} className="h-4 w-4 accent-[var(--s-accent)]" />
                <span>
                  <span className="block font-medium">Any available dentist</span>
                  <span className="block text-sm text-[var(--s-muted)]">The most times to choose from</span>
                </span>
              </label>
              {who.map((p) => (
                <label key={p.id} className={`studio-option ${person === p.id ? "studio-option-on" : ""}`}>
                  <input type="radio" name={`${uid}-person`} checked={person === p.id} onChange={() => setPerson(p.id)} className="h-4 w-4 accent-[var(--s-accent)]" />
                  <span className="h-12 w-12 shrink-0 overflow-hidden rounded-full bg-[var(--s-card)]">
                    <Picture image={p.image} className="h-full w-full" decorative />
                  </span>
                  <span className="min-w-0">
                    <span className="block font-medium">{p.name}</span>
                    <span className="block text-sm text-[var(--s-muted)]">{p.role}</span>
                    {p.languages.length > 0 && <span className="block text-xs text-[var(--s-muted)]">Speaks {p.languages.join(", ")}</span>}
                  </span>
                </label>
              ))}
            </fieldset>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <fieldset>
                <legend className="mb-3 text-sm font-semibold">Day</legend>
                {!now ? (
                  <p className="text-[var(--s-muted)]">Finding times…</p>
                ) : (
                  <div className="-mx-5 overflow-x-auto px-5 pb-2 @3xl:mx-0 @3xl:px-0">
                    <div className="flex w-max gap-2">
                      {days.map((d) => {
                        const on = date === d.date;
                        const none = d.slots.length === 0;
                        return (
                          <label key={d.date} className={`studio-day ${on ? "studio-chip-on" : ""} ${none ? "opacity-45" : ""}`}>
                            <input type="radio" className="sr-only" name={`${uid}-day`} checked={on} disabled={none} onChange={() => (setDate(d.date), setTime(""))} />
                            <span className="text-xs uppercase tracking-wide">{dayText(d.date, { weekday: "short" })}</span>
                            <span className="text-xl font-semibold tabular-nums">{dayText(d.date, { day: "numeric" })}</span>
                            <span className="text-xs">{none ? "Full or closed" : dayText(d.date, { month: "short" })}</span>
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
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              {!takes && (
                <div className="flex justify-end">
                  <button type="button" className="studio-btn-2 !min-h-11 text-sm" onClick={() => (setDetails(SAMPLE), setErrors({}))}>
                    Fill with sample details
                  </button>
                </div>
              )}
              <Field id={`${uid}-name`} label="Patient's full name" autoComplete="name" value={details.name} onChange={(v) => setDetails((d) => ({ ...d, name: v }))} error={errors.name} />
              <Field id={`${uid}-phone`} label="Mobile number" type="tel" inputMode="tel" autoComplete="tel" value={details.phone} onChange={(v) => setDetails((d) => ({ ...d, phone: v }))} error={errors.phone} hint="We call this number to confirm." />
              <Field id={`${uid}-email`} label="Email" optional type="email" inputMode="email" autoComplete="email" value={details.email} onChange={(v) => setDetails((d) => ({ ...d, email: v }))} error={errors.email} />
              <label className="flex min-h-11 items-center gap-3">
                <input type="checkbox" checked={details.first} onChange={(e) => setDetails((d) => ({ ...d, first: e.target.checked }))} className="h-5 w-5 accent-[var(--s-accent)]" />
                This is my first visit to the clinic
              </label>
              <Field id={`${uid}-note`} label="Anything we should know?" optional multiline maxLength={240} value={details.note} onChange={(v) => setDetails((d) => ({ ...d, note: v }))} hint="Pain, a medical condition, or if you're anxious about treatment." />
              <UpdatesConsent id={`${uid}-updates`} checked={details.updates} onChange={(v) => setDetails((d) => ({ ...d, updates: v }))}>
                Message me on WhatsApp about this appointment.
              </UpdatesConsent>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <Summary
                rows={[
                  ["Treatment", chosen?.name ?? ""],
                  ["Dentist", dentist?.name ?? "Any available dentist"],
                  ["When", `${dayText(date)}, ${clockText(time)}`],
                  ["Patient", details.name],
                  ["Mobile", details.phone],
                  ...(details.first ? ([["First visit", "Yes"]] as [string, string][]) : []),
                ]}
              />
              {note && <p className="text-sm text-[var(--s-muted)]">{note}</p>}
            </div>
          )}
        </section>

        <div className="flex flex-wrap items-center gap-3 border-t border-[var(--s-line)] pt-6">
          {step > 0 && (
            <button type="button" className="studio-btn-2" onClick={() => go(step - 1)}>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back
            </button>
          )}
          {step < 4 ? (
            <button type="button" className="studio-btn" onClick={continueFrom} disabled={live}>
              Continue
            </button>
          ) : (
            <button type="button" className="studio-btn" onClick={confirmBooking} disabled={live || sending} aria-busy={sending || undefined}>
              {sending ? "Sending your request…" : takes ? "Request appointment" : "Confirm appointment"}
            </button>
          )}
        </div>
        {failure && <SendError>{failure}</SendError>}
      </div>

      <aside className="h-fit space-y-4 rounded-[var(--r)] bg-[var(--s-card)] p-5 @5xl:sticky @5xl:top-28" aria-label="Your appointment so far">
        <h2 className="studio-h text-xl">Your appointment</h2>
        <Summary
          rows={[
            ["Treatment", chosen ? chosen.name : "—"],
            ["Takes about", chosen ? `${chosen.durationMin} min` : "—"],
            ["Dentist", step > 1 ? (dentist?.name ?? "Any available") : "—"],
            ["When", date && time ? `${dayText(date, { weekday: "short", day: "numeric", month: "short" })}, ${clockText(time)}` : "—"],
          ]}
        />
        <div className="space-y-1 border-t border-[var(--s-line)] pt-3 text-sm text-[var(--s-muted)]">
          <p>{data.business.address.join(", ")}</p>
          {data.business.phone && (
            <p>
              Prefer to call? <a href={`tel:${data.business.phone.replace(/\s/g, "")}`} className="font-medium text-[var(--s-fg)] underline underline-offset-2">{data.business.phone}</a>
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
