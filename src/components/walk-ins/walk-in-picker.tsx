"use client";

import { useState, useTransition } from "react";
import { UserRound } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { splitPhone } from "@/lib/phone";
import { lookUpWalkIn, pickWalkIn, type WalkInPick } from "@/actions/walk-ins";

/** A whole number: ten digits for India, at least six elsewhere — as the server keys it (src/lib/walk-ins/server.ts). */
function whole(phone: string): boolean {
  const { country, national } = splitPhone(phone, "IN");
  const digits = national.replace(/\D/g, "");
  return country === "IN" ? digits.length === 10 : digits.length >= 6;
}

/**
 * "Walk-in customer" beside a customer picker (owner, 5 Dec 2026 — Phase 0 A): the person at the counter, by their phone
 * number. A returning one is found with what they agreed to before; a new one is added with their name and the two
 * questions asked out loud — offers (DPDP) and WhatsApp — both unticked until they say yes.
 */
export function WalkInPicker({ onPicked, disabled }: { onPicked: (pick: WalkInPick) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [marketing, setMarketing] = useState(false);
  const [whatsapp, setWhatsapp] = useState(false);
  const [found, setFound] = useState<WalkInPick | null>(null);
  const [lookedUp, setLookedUp] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function reset() {
    setPhone("");
    setName("");
    setEmail("");
    setMarketing(false);
    setWhatsapp(false);
    setFound(null);
    setLookedUp("");
    setError(null);
  }

  function lookUp(number: string) {
    if (!whole(number) || number === lookedUp) return;
    setLookedUp(number);
    start(async () => {
      const result = await lookUpWalkIn(number);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setError(null);
      setFound(result.data);
      if (result.data) {
        setMarketing(result.data.consent.marketing.status === "GIVEN");
        setWhatsapp(result.data.consent.whatsapp.status === "GIVEN");
      }
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    // Drawn over the invoice form but inside it in React's tree: its submit mustn't reach the invoice's.
    e.stopPropagation();
    start(async () => {
      const result = await pickWalkIn({ phone, name, email, marketing, whatsapp });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onPicked(result.data);
      setOpen(false);
      reset();
    });
  }

  const namedByNumber = found && found.name === found.phone;

  return (
    <>
      <button
        type="button"
        className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline disabled:opacity-50"
        onClick={() => setOpen(true)}
        disabled={disabled}
      >
        <UserRound className="h-3.5 w-3.5" aria-hidden />
        Walk-in customer
      </button>
      <Dialog
        open={open}
        onClose={() => {
          setOpen(false);
          reset();
        }}
        title="Walk-in customer"
      >
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="walk-in-phone">Mobile number</Label>
            <PhoneInput
              id="walk-in-phone"
              value={phone}
              defaultCountry="IN"
              autoComplete="off"
              onChange={(value) => {
                setPhone(value);
                if (found && value !== found.phone) setFound(null);
                lookUp(value);
              }}
              onBlur={() => lookUp(phone)}
            />
          </div>

          {found ? (
            <p className="rounded-md bg-surface-sunken px-3 py-2 text-sm text-text">
              Returning customer: <span className="font-medium">{found.name}</span>
            </p>
          ) : null}

          {!found || namedByNumber ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="walk-in-name">Name</Label>
                <Input id="walk-in-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" placeholder="Optional" />
              </div>
              {!found ? (
                <div className="space-y-1.5">
                  <Label htmlFor="walk-in-email">Email</Label>
                  <Input id="walk-in-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} autoComplete="off" placeholder="Optional" />
                </div>
              ) : null}
            </div>
          ) : null}

          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium text-text">Ask them</legend>
            <label className="flex items-start gap-2 text-sm text-text">
              <input type="checkbox" className="mt-0.5" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} />
              <span>
                They agree to offers and news by SMS{whatsapp ? ", WhatsApp" : ""} and email
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm text-text">
              <input type="checkbox" className="mt-0.5" checked={whatsapp} onChange={(e) => setWhatsapp(e.target.checked)} />
              <span>They agree to messages on WhatsApp: receipts, confirmations and reminders</span>
            </label>
            <p className="text-xs text-muted">Recorded with today&apos;s date and your name. Leave a box unticked if they say no or weren&apos;t asked.</p>
          </fieldset>

          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setOpen(false);
                reset();
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !whole(phone)}>
              {found ? `Bill ${found.name}` : "Add and bill"}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
