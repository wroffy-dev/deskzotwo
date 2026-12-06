"use client";

import { useId, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { newDataId } from "@/lib/sites/business-data";
import { DAY_NAMES, type SiteData } from "@/lib/sites/studio/data";
import type { Vertical } from "@/lib/sites/studio/schema";
import { CountInput, FieldRow, ItemTools, MoneyInput, moved } from "@/components/sites/admin/business/fields";

/**
 * Website › Business details › Contact and hours, and the tab for how customers get what they want: appointments for a
 * clinic, pickup for a bakery, delivery for a shop. What these tabs say about online booking and orders is what the
 * published website does today (src/components/sites/studio/demo): it shows the screens and asks visitors to call.
 */

type Change = (next: SiteData) => void;
const WEEK = [1, 2, 3, 4, 5, 6, 0];

export function ContactTab({ data, onChange, disabled }: { data: SiteData; onChange: Change; disabled: boolean }) {
  const id = useId();
  const b = data.business;
  const setB = (patch: Partial<SiteData["business"]>) => onChange({ ...data, business: { ...b, ...patch } });
  const setDay = (day: number, next: { open: string; close: string } | null) => {
    const rest = data.hours.filter((h) => h.day !== day);
    onChange({ ...data, hours: next ? [...rest, { day, ...next }].sort((x, y) => WEEK.indexOf(x.day) - WEEK.indexOf(y.day)) : rest });
  };
  return (
    <fieldset disabled={disabled} className="max-w-3xl space-y-4">
      <Card>
        <CardHeader className="text-sm font-medium text-text">How to reach you</CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FieldRow label="Phone" htmlFor={`${id}-phone`} help="Visitors can tap it to call.">
            <Input id={`${id}-phone`} type="tel" value={b.phone} maxLength={30} onChange={(e) => setB({ phone: e.target.value })} />
          </FieldRow>
          <FieldRow label="WhatsApp" htmlFor={`${id}-wa`} help="Leave it empty if you don't take WhatsApp messages.">
            <Input id={`${id}-wa`} type="tel" value={b.whatsapp} maxLength={30} onChange={(e) => setB({ whatsapp: e.target.value })} />
          </FieldRow>
          <FieldRow label="Email" htmlFor={`${id}-email`} className="sm:col-span-2">
            <Input id={`${id}-email`} type="email" value={b.email} maxLength={120} onChange={(e) => setB({ email: e.target.value })} />
          </FieldRow>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="text-sm font-medium text-text">Where you are</CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FieldRow label="Address" htmlFor={`${id}-addr`} help="Up to four lines, as you'd write it on an envelope." className="sm:col-span-2">
            <Textarea
              id={`${id}-addr`}
              rows={3}
              defaultValue={b.address.join("\n")}
              onChange={(e) =>
                setB({
                  address: e.target.value
                    .split("\n")
                    .map((l) => l.trim().slice(0, 120))
                    .filter(Boolean)
                    .slice(0, 4),
                })
              }
            />
          </FieldRow>
          <FieldRow label="Area" htmlFor={`${id}-area`} help="Like Indiranagar.">
            <Input id={`${id}-area`} value={b.area} maxLength={80} onChange={(e) => setB({ area: e.target.value })} />
          </FieldRow>
          <FieldRow label="City" htmlFor={`${id}-city`}>
            <Input id={`${id}-city`} value={b.city} maxLength={60} onChange={(e) => setB({ city: e.target.value })} />
          </FieldRow>
          <FieldRow label="How to find you" htmlFor={`${id}-dir`} help="A landmark, the floor, which gate." className="sm:col-span-2">
            <Textarea id={`${id}-dir`} rows={2} value={b.directions} maxLength={300} onChange={(e) => setB({ directions: e.target.value })} />
          </FieldRow>
          <FieldRow label="Parking" htmlFor={`${id}-park`}>
            <Input id={`${id}-park`} value={b.parking} maxLength={200} onChange={(e) => setB({ parking: e.target.value })} />
          </FieldRow>
          <FieldRow label="Step-free access" htmlFor={`${id}-access`} help="A lift, a ramp, or what to expect.">
            <Input id={`${id}-access`} value={b.access} maxLength={200} onChange={(e) => setB({ access: e.target.value })} />
          </FieldRow>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="text-sm font-medium text-text">Opening hours</CardHeader>
        <CardContent className="space-y-1">
          {WEEK.map((day) => {
            const h = data.hours.find((x) => x.day === day) ?? null;
            const bad = h && h.open >= h.close;
            return (
              <div key={day} className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line py-2 last:border-b-0">
                <span className="w-28 text-sm font-medium text-text">{DAY_NAMES[day]}</span>
                <Switch checked={!!h} onChange={(v) => setDay(day, v ? { open: "10:00", close: "19:00" } : null)} aria-label={`Open on ${DAY_NAMES[day]}`} size="sm" />
                {h ? (
                  <span className="flex flex-wrap items-center gap-2 text-sm text-muted">
                    <Input type="time" aria-label={`${DAY_NAMES[day]} opens at`} className="w-32" value={h.open} onChange={(e) => e.target.value && setDay(day, { open: e.target.value, close: h.close })} />
                    to
                    <Input type="time" aria-label={`${DAY_NAMES[day]} closes at`} className="w-32" value={h.close} aria-invalid={bad || undefined} onChange={(e) => e.target.value && setDay(day, { open: h.open, close: e.target.value })} />
                    {bad && <span className="text-xs text-danger">Closes before it opens.</span>}
                  </span>
                ) : (
                  <span className="text-sm text-muted">Closed</span>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>
    </fieldset>
  );
}

export function OrderingTab({ data, onChange, vertical, disabled }: { data: SiteData; onChange: Change; vertical: Vertical; disabled: boolean }) {
  const id = useId();
  if (vertical === "clinic") {
    const bk = data.booking;
    const set = (patch: Partial<SiteData["booking"]>) => onChange({ ...data, booking: { ...bk, ...patch } });
    return (
      <fieldset disabled={disabled} className="max-w-3xl space-y-4">
        <Note>The booking screens use these, with your opening hours and the days each person is in. On a published website, online booking isn&apos;t open yet: the booking page asks visitors to call you.</Note>
        <Card>
          <CardContent className="grid gap-4 pt-5 sm:grid-cols-3">
            <CountInput label="Appointment slots every" suffix="minutes" min={10} max={240} value={bk.slotMinutes} onChange={(n) => set({ slotMinutes: n })} />
            <CountInput label="Earliest booking" suffix="hours ahead" min={0} max={72} value={bk.leadHours} onChange={(n) => set({ leadHours: n })} />
            <CountInput label="Latest booking" suffix="days ahead" min={1} max={90} value={bk.daysAhead} onChange={(n) => set({ daysAhead: n })} />
          </CardContent>
        </Card>
      </fieldset>
    );
  }
  if (vertical === "bakery") {
    const pk = data.pickup;
    const set = (patch: Partial<SiteData["pickup"]>) => onChange({ ...data, pickup: { ...pk, ...patch } });
    return (
      <fieldset disabled={disabled} className="max-w-3xl space-y-4">
        <Note>The order screens use these, with your opening hours and the notice each bake needs. On a published website, online orders aren&apos;t open yet: the order page asks visitors to call you or come to the counter.</Note>
        <Card>
          <CardContent className="grid gap-4 pt-5 sm:grid-cols-3">
            <CountInput label="Pickup times every" suffix="minutes" min={15} max={240} value={pk.slotMinutes} onChange={(n) => set({ slotMinutes: n })} />
            <CountInput label="Shortest notice" suffix="hours" min={0} max={168} value={pk.leadHours} onChange={(n) => set({ leadHours: n })} />
            <CountInput label="Latest pickup" suffix="days ahead" min={1} max={60} value={pk.daysAhead} onChange={(n) => set({ daysAhead: n })} />
          </CardContent>
        </Card>
      </fieldset>
    );
  }
  const sh = data.shipping;
  const setMethods = (methods: SiteData["shipping"]["methods"]) => onChange({ ...data, shipping: { ...sh, methods } });
  return (
    <fieldset disabled={disabled} className="max-w-3xl space-y-4">
      <Note>The bag and checkout show these. On a published website, the last step of checkout says online orders aren&apos;t open yet and asks visitors to call or write to you.</Note>
      <Card>
        <CardHeader className="text-sm font-medium text-text">Ways to deliver</CardHeader>
        <CardContent className="space-y-3">
          {sh.methods.map((m, i) => (
            <div key={m.id} className="flex flex-wrap items-end gap-3 border-b border-line pb-3 last:border-b-0">
              <FieldRow label="Name" htmlFor={`${id}-${i}-l`} className="min-w-44 flex-1" error={m.label.trim() ? null : "A name is needed."}>
                <Input id={`${id}-${i}-l`} value={m.label} maxLength={60} placeholder="Standard delivery" onChange={(e) => setMethods(sh.methods.map((x, xi) => (xi === i ? { ...x, label: e.target.value } : x)))} />
              </FieldRow>
              <div className="w-36">
                <MoneyInput label="Costs" value={m.price} onChange={(p) => setMethods(sh.methods.map((x, xi) => (xi === i ? { ...x, price: p ?? 0 } : x)))} help="0 for free." />
              </div>
              <FieldRow label="How long it takes" htmlFor={`${id}-${i}-e`} className="min-w-44 flex-1">
                <Input id={`${id}-${i}-e`} value={m.eta} maxLength={60} placeholder="3 to 5 working days" onChange={(e) => setMethods(sh.methods.map((x, xi) => (xi === i ? { ...x, eta: e.target.value } : x)))} />
              </FieldRow>
              <ItemTools index={i} count={sh.methods.length} name={m.label || "this way to deliver"} onMove={(by) => setMethods(moved(sh.methods, i, by))} onDelete={() => setMethods(sh.methods.filter((_, xi) => xi !== i))} />
            </div>
          ))}
          {sh.methods.length < 4 && (
            <button type="button" onClick={() => setMethods([...sh.methods, { id: newDataId("ship", sh.methods.map((m) => m.id)), label: "", price: 0, eta: "" }])} className="inline-flex h-8 items-center gap-1.5 rounded-base border border-line-strong px-2.5 text-[13px] font-medium hover:bg-surface-sunken">
              <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a way to deliver
            </button>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="pt-5">
          <MoneyInput label="Free delivery over" optional value={sh.freeOver} onChange={(p) => onChange({ ...data, shipping: { ...sh, freeOver: p } })} help="Leave it empty if delivery is never free." />
        </CardContent>
      </Card>
    </fieldset>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-line bg-surface-sunken px-4 py-3 text-sm text-muted">{children}</p>;
}
