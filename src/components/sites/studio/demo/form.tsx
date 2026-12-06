"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { CircleCheck, Info } from "lucide-react";

/**
 * Form pieces the checkout, pickup and booking journeys share: a labelled field with its error tied to it, the note that
 * says a demo is a demo, and the confirmation it ends in. Nothing here sends anything anywhere (./place.ts does).
 */

export type Errors = Record<string, string>;

/** "Send me updates": the visitor's say on whether the business may email or message them about this one order. */
export function UpdatesConsent({ id, checked, onChange, children }: { id: string; checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-3 text-sm">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--s-accent)]" />
      <span>{children}</span>
    </label>
  );
}

/** A message for the visitor when sending failed, read out as it appears. */
export function SendError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-sm font-medium text-[var(--studio-error)]">
      {children}
    </p>
  );
}

export function Field({
  id,
  label,
  value,
  onChange,
  error,
  type = "text",
  autoComplete,
  inputMode,
  optional,
  hint,
  multiline,
  maxLength,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  type?: string;
  autoComplete?: string;
  inputMode?: "text" | "tel" | "email" | "numeric";
  optional?: boolean;
  hint?: string;
  multiline?: boolean;
  maxLength?: number;
}) {
  const described = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  const common = {
    id,
    name: id,
    value,
    maxLength: maxLength ?? (multiline ? 500 : 120),
    "aria-invalid": error ? true : undefined,
    "aria-describedby": described,
    className: `studio-input ${error ? "studio-input-error" : ""}`,
  } as const;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">
        {label} {optional && <span className="font-normal text-[var(--s-muted)]">(optional)</span>}
      </label>
      {multiline ? <textarea {...common} rows={3} onChange={(e) => onChange(e.target.value)} /> : <input {...common} type={type} autoComplete={autoComplete} inputMode={inputMode} onChange={(e) => onChange(e.target.value)} />}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-[var(--s-muted)]">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm font-medium text-[var(--studio-error)]">
          {error}
        </p>
      )}
    </div>
  );
}

/** Moves focus to the first field with an error, after the errors are shown. */
export function focusFirstError(root: HTMLElement | null) {
  window.setTimeout(() => root?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus(), 0);
}

export const tenDigits = (v: string) => /^(\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}$/.test(v.trim());
export const emailLike = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

/** "DEMO-4821": a reference that says what it is. */
export const demoReference = () => `DEMO-${String(Math.floor(1000 + Math.random() * 9000))}`;

/** The line on every demo form: what happens, and what doesn't. */
export function DemoNote({ children }: { children: ReactNode }) {
  return (
    <p className="flex gap-2 rounded-[var(--r)] border border-dashed border-[var(--s-line-strong)] px-4 py-3 text-sm text-[var(--s-muted)]">
      <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/** Where a journey ends: a heading that takes focus, what was done and, on a demo, what was not (`notDone`). */
export function Confirmation({ title, reference, children, notDone, after, actions }: { title: string; reference: string; children: ReactNode; notDone?: string; after?: ReactNode; actions: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
    heading.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, []);
  return (
    <div className="mx-auto max-w-xl space-y-6 py-6 text-center" role="status">
      <CircleCheck className="mx-auto h-12 w-12 text-[var(--s-accent)]" aria-hidden="true" strokeWidth={1.4} />
      <div className="space-y-2">
        <h2 ref={heading} tabIndex={-1} className="studio-h text-3xl outline-none @3xl:text-4xl">
          {title}
        </h2>
        <p className="text-sm text-[var(--s-muted)]">
          Reference <span className="font-mono font-semibold text-[var(--s-fg)]">{reference}</span>
        </p>
      </div>
      <div className="space-y-3 rounded-[var(--r)] bg-[var(--s-card)] p-5 text-left">{children}</div>
      {notDone && <DemoNote>{notDone}</DemoNote>}
      {after && <p className="text-sm text-[var(--s-muted)]">{after}</p>}
      <div className="flex flex-wrap justify-center gap-3">{actions}</div>
    </div>
  );
}

/** A list of label-and-value lines, for a summary. */
export function Summary({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="space-y-2 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-4">
          <dt className="text-[var(--s-muted)]">{k}</dt>
          <dd className="text-right font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** "Thursday 12 December" from "2026-12-12". */
export function dayText(date: string, opts: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" }): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", opts);
}
