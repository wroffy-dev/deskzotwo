"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CircleCheck } from "lucide-react";
import { ENQUIRY_LIMITS, ENQUIRY_PATH, ENQUIRY_THANKS, enquiryErrors, type EnquiryErrors, type EnquiryFields } from "@/lib/sites/enquiry-form";
import { useDemo } from "@/components/sites/studio/demo/store";
import { DemoNote, Field, focusFirstError } from "@/components/sites/studio/demo/form";

/**
 * The enquiry form section's form (owner, 6 Dec 2026 — src/lib/sites/enquiry-form.ts). On the published site it posts
 * to the site's own /enquiry.json and each enquiry becomes a lead (Website › Enquiries); in a preview it ends in a
 * sample confirmation and sends nothing; on the editor's canvas nothing reacts.
 *
 * A field people never see catches scripts, and so does sending within moments of the form being shown: the server
 * drops both and answers as if it kept them.
 */

const EMPTY: EnquiryFields = { name: "", phone: "", email: "", message: "" };

export function EnquiryForm({ sectionId, page, askMessage, button, thanks, buttonField }: { sectionId: string; page: string; askMessage: boolean; button: string; thanks: string; /** The editor's handle on the button's words. */ buttonField?: { "data-field"?: string } }) {
  const demo = useDemo();
  const uid = useId();
  const root = useRef<HTMLFormElement>(null);
  const done = useRef<HTMLHeadingElement>(null);
  const shownAt = useRef(0);
  const [fields, setFields] = useState<EnquiryFields>(EMPTY);
  const [trap, setTrap] = useState("");
  const [errors, setErrors] = useState<EnquiryErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const editing = demo.mode === "edit";

  useEffect(() => {
    shownAt.current = Date.now();
  }, []);
  useEffect(() => {
    if (sent) done.current?.focus();
  }, [sent]);

  const set = (key: keyof EnquiryFields) => (v: string) => setFields((f) => ({ ...f, [key]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (editing || sending) return;
    setProblem(null);
    const found = enquiryErrors(fields, { askMessage });
    setErrors(found);
    if (Object.keys(found).length) return focusFirstError(root.current);
    if (demo.mode !== "live") return setSent(true);
    setSending(true);
    try {
      const res = await fetch(ENQUIRY_PATH, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...fields, message: askMessage ? fields.message : "", section: sectionId, page, website: trap, shownMs: Date.now() - shownAt.current }),
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; errors?: EnquiryErrors } | null;
      if (res.ok && body?.ok) return setSent(true);
      if (body?.errors) {
        setErrors(body.errors);
        return focusFirstError(root.current);
      }
      setProblem(body?.error ?? "It couldn't be sent. Please try again, or call us.");
    } catch {
      setProblem("It couldn't be sent. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  };

  if (sent)
    return (
      <div className="space-y-4 rounded-[var(--r)] bg-[var(--s-card)] p-6 text-center" role="status">
        <CircleCheck className="mx-auto h-10 w-10 text-[var(--s-accent)]" aria-hidden="true" strokeWidth={1.4} />
        <h3 ref={done} tabIndex={-1} className="studio-h text-2xl outline-none">
          Message sent
        </h3>
        <p className="text-[var(--s-muted)]">{thanks || ENQUIRY_THANKS}</p>
        {demo.mode !== "live" && <DemoNote>This is a preview. Nothing was sent. On your published website, each message becomes a lead and is listed in Website › Enquiries.</DemoNote>}
      </div>
    );

  return (
    <form ref={root} onSubmit={submit} noValidate aria-describedby={problem ? `${uid}-problem` : undefined} className="relative space-y-4 rounded-[var(--r)] bg-[var(--s-card)] p-5 @3xl:p-7">
      <fieldset disabled={editing} className="space-y-4">
        <Field id={`${uid}-name`} label="Your name" value={fields.name} onChange={set("name")} error={errors.name} autoComplete="name" maxLength={ENQUIRY_LIMITS.name} />
        <div className="grid gap-4 @xl:grid-cols-2">
          <Field id={`${uid}-phone`} label="Phone" value={fields.phone} onChange={set("phone")} error={errors.phone} type="tel" inputMode="tel" autoComplete="tel" maxLength={ENQUIRY_LIMITS.phone} />
          <Field id={`${uid}-email`} label="Email" value={fields.email} onChange={set("email")} error={errors.email} type="email" inputMode="email" autoComplete="email" maxLength={ENQUIRY_LIMITS.email} />
        </div>
        {askMessage && <Field id={`${uid}-message`} label="How can we help?" value={fields.message} onChange={set("message")} error={errors.message} multiline optional maxLength={ENQUIRY_LIMITS.message} />}
        {/* Never seen by people, and skipped by keyboards and screen readers: whatever is typed here is a script's. */}
        <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
          <label htmlFor={`${uid}-website`}>Leave this empty</label>
          <input id={`${uid}-website`} name="website" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
        </div>
        <p className="text-xs text-[var(--s-muted)]">We use these details only to reply to you.</p>
        {problem && (
          <p id={`${uid}-problem`} role="alert" className="text-sm font-medium text-[var(--studio-error)]">
            {problem}
          </p>
        )}
        <button type="submit" className="studio-btn w-full @xl:w-auto" disabled={sending} {...buttonField}>
          {sending ? "Sending…" : button || "Send"}
        </button>
      </fieldset>
    </form>
  );
}
