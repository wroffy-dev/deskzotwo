"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateOwnContact, updateOwnName } from "@/actions/profile";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";

/**
 * The number a customer is given when this person sends them a quote.
 *
 * Their own, and only their own — the action takes no id. Somebody else's contact details are a
 * Users & Access matter, not something a person edits from their own profile page.
 */
export function ContactForm({ email, phone, name: savedName }: { email: string; phone: string | null; name: string }) {
  const router = useRouter();
  const [name, setName] = useState(savedName);
  const [nameSaved, setNameSaved] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [value, setValue] = useState(phone ?? "");
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const result = await updateOwnContact({ phone: value });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSaved(true);
    });
  }

  function saveName() {
    setNameError(null);
    setNameSaved(false);
    startTransition(async () => {
      const result = await updateOwnName({ name });
      if (!result.ok) return setNameError(result.error);
      setName(result.data.name);
      setNameSaved(true);
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="own-name">Name</Label>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id="own-name"
            value={name}
            maxLength={200}
            className="max-w-xs"
            onChange={(e) => {
              setName(e.target.value);
              setNameSaved(false);
            }}
          />
          <Button size="sm" variant="secondary" onClick={saveName} disabled={pending || name.trim() === savedName}>
            {pending ? "Saving…" : "Save"}
          </Button>
          {nameSaved && <span className="text-xs text-success">Saved.</span>}
        </div>
        {nameError && <p className="text-xs text-danger">{nameError}</p>}
        <p className="text-xs text-subtle">How you appear to your team and on quotes, invoices and customer conversations.</p>
      </div>

      <div className="space-y-1.5">
        <Label>Email</Label>
        {/* Not editable here: an address is how somebody signs in, so changing it is an account
            change rather than a contact one. */}
        <p className="text-sm text-text">{email}</p>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="work-phone">Work phone</Label>
        <div className="flex flex-wrap items-center gap-2">
          <PhoneInput
            id="work-phone"
            value={value}
            onChange={(v) => {
              setValue(v);
              setSaved(false);
            }}
            placeholder="98765 43210"
            className="max-w-xs"
          />
          <Button size="sm" variant="secondary" onClick={save} disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
          {saved && <span className="text-xs text-success">Saved.</span>}
        </div>
        {error && <p className="text-xs text-danger">{error}</p>}
        <p className="text-xs text-subtle">
          Shown on quotes and invoices you raise, so the customer can reach you. Leave it blank and only your
          email is given.
        </p>
      </div>
    </div>
  );
}
