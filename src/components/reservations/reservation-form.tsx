"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { changeReservation, takeReservation, type DayResource } from "@/actions/reservations";
import type { ReservationView } from "@/lib/reservations/server";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { toast } from "@/components/ui/toast";

/** "yyyy-mm-ddThh:mm" for an instant, on the business's clock — what a datetime-local box holds. */
export function localInput(iso: string, zone: string): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone })
      .formatToParts(new Date(iso))
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/**
 * Taking a reservation at the desk or on the phone, seating somebody who walked in, or changing one (src/actions/
 * reservations.ts): the table or room (or the smallest free one that holds them), when, how many, who. A walk-in is
 * seated now. What the guest agreed to when asked is recorded as told.
 */
export function ReservationForm({
  resources,
  zone,
  day,
  editing,
  walkIn = false,
  preset,
  onClose,
}: {
  resources: DayResource[];
  zone: string;
  day: string;
  editing?: ReservationView | null;
  walkIn?: boolean;
  preset?: { resourceId?: string; at?: string };
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const initialResource = editing?.resourceId ?? preset?.resourceId ?? "";
  const modeOf = (id: string) => resources.find((r) => r.id === id)?.mode ?? null;
  const [form, setForm] = useState(() => ({
    resourceId: initialResource,
    nightsMode: (editing?.mode ?? modeOf(initialResource)) === "NIGHTS",
    at: editing ? localInput(editing.startsAt, zone) : (preset?.at ?? `${day}T19:30`),
    duration: editing ? Math.round((new Date(editing.endsAt).getTime() - new Date(editing.startsAt).getTime()) / 60_000) : 90,
    stayDay: editing ? localInput(editing.startsAt, zone).slice(0, 10) : day,
    nights: editing?.nights ?? 1,
    party: editing?.partySize ?? 2,
    name: editing?.guestName ?? "",
    phone: editing?.guestPhone ?? "",
    email: editing?.guestEmail ?? "",
    notes: editing?.notes ?? "",
    staffNotes: editing?.staffNotes ?? "",
    whatsapp: false,
    marketing: false,
  }));
  const hasRooms = resources.some((r) => r.mode === "NIGHTS");
  const shown = resources.filter((r) => (r.mode === "NIGHTS") === form.nightsMode);

  function save() {
    setError(null);
    const input = {
      resourceId: form.resourceId || null,
      ...(form.nightsMode ? { day: form.stayDay, nights: form.nights } : walkIn && !editing ? { durationMinutes: form.duration } : { at: form.at, durationMinutes: form.duration }),
      party: form.party,
      name: form.name,
      phone: form.phone,
      email: form.email,
      notes: form.notes,
      staffNotes: form.staffNotes,
      walkIn: walkIn && !editing,
      whatsapp: form.whatsapp,
      marketing: form.marketing,
    };
    run(async () => {
      try {
        if (editing) {
          const done = await changeReservation(editing.id, input);
          if (!done.ok) return void setError(done.error);
          toast.success("Reservation changed");
        } else {
          const done = await takeReservation(input);
          if (!done.ok) return void setError(done.error);
          toast.success(`${walkIn ? "Seated" : "Reserved"} — ${done.data.ref}`);
        }
        onClose();
        router.refresh();
      } catch {
        setError("That didn't go through — try again.");
      }
    });
  }

  const title = editing ? `Change ${editing.ref}` : walkIn ? "Seat a walk-in" : "New reservation";
  return (
    <Dialog open onClose={onClose} title={title} wide>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {error && (
          <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">
            {error}
          </p>
        )}
        {hasRooms && !walkIn && !editing && (
          <div className="flex gap-2 text-sm">
            {[false, true].map((nights) => (
              <button
                key={String(nights)}
                type="button"
                aria-pressed={form.nightsMode === nights}
                onClick={() => setForm({ ...form, nightsMode: nights, resourceId: "" })}
                className={`rounded-md border px-3 py-1.5 ${form.nightsMode === nights ? "border-brand bg-brand-subtle text-brand" : "border-line text-muted"}`}
              >
                {nights ? "A room, by the night" : "A table, by the time"}
              </button>
            ))}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="resv-party">Guests *</Label>
            <Input id="resv-party" type="number" min={1} max={500} required value={form.party} onChange={(e) => setForm({ ...form, party: Number(e.target.value) })} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="resv-resource">{form.nightsMode ? "Room" : "Table"}</Label>
            <Select id="resv-resource" value={form.resourceId} onChange={(e) => setForm({ ...form, resourceId: e.target.value })}>
              <option value="">{form.nightsMode ? "Any free room that fits" : "Any free table that fits"}</option>
              {shown.map((r) => (
                <option key={r.id} value={r.id} disabled={r.capacity < form.party}>
                  {r.name}
                  {r.area ? ` · ${r.area}` : ""} · {r.capacity} seats
                </option>
              ))}
            </Select>
          </div>
        </div>
        {form.nightsMode ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="resv-day">Check in *</Label>
              <Input id="resv-day" type="date" required value={form.stayDay} onChange={(e) => setForm({ ...form, stayDay: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="resv-nights">Nights *</Label>
              <Input id="resv-nights" type="number" min={1} max={365} required value={form.nights} onChange={(e) => setForm({ ...form, nights: Number(e.target.value) })} />
            </div>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {!(walkIn && !editing) && (
              <div className="space-y-1.5">
                <Label htmlFor="resv-at">When *</Label>
                <Input id="resv-at" type="datetime-local" required value={form.at} onChange={(e) => setForm({ ...form, at: e.target.value })} />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="resv-duration">For</Label>
              <Select id="resv-duration" value={form.duration} onChange={(e) => setForm({ ...form, duration: Number(e.target.value) })}>
                {[30, 45, 60, 75, 90, 105, 120, 150, 180, 240].map((m) => (
                  <option key={m} value={m}>
                    {m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="resv-name">Guest&apos;s name *</Label>
            <Input id="resv-name" required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="resv-phone">Mobile number</Label>
            <PhoneInput id="resv-phone" value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="resv-email">Email</Label>
            <Input id="resv-email" type="email" maxLength={254} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="resv-notes">Guest&apos;s note</Label>
            <Input id="resv-notes" maxLength={500} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Birthday, high chair, allergies…" />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="resv-staff-notes">For the team only</Label>
          <Textarea id="resv-staff-notes" rows={2} maxLength={1000} value={form.staffNotes} onChange={(e) => setForm({ ...form, staffNotes: e.target.value })} />
        </div>
        {!editing && form.phone.trim() && (
          <fieldset className="space-y-1.5 text-sm text-text">
            <legend className="mb-1 text-xs font-medium text-muted">Asked the guest, and they said yes to:</legend>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.whatsapp} onChange={(e) => setForm({ ...form, whatsapp: e.target.checked })} />
              Confirmation and reminder on WhatsApp
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.marketing} onChange={(e) => setForm({ ...form, marketing: e.target.checked })} />
              Offers and news
            </label>
          </fieldset>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button type="submit" disabled={pending || !form.name.trim()}>
            {pending ? "Saving…" : editing ? "Save" : walkIn ? "Seat them" : "Reserve"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
