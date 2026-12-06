"use client";

import { createContext, useContext, useEffect, useId, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Plus, Search, Trash2 } from "lucide-react";
import { Input, Label } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { paiseFrom, rupeesText } from "@/lib/sites/business-data";

/**
 * The pieces Website › Business details is made of (./business-details.tsx): a field with its label and help, money in
 * rupees, a whole number, and a list beside the item open in it.
 */

/**
 * Fields whose text isn't a value yet ("14.5.0" for a price) tell the screen, which won't save while any does: the
 * value they last handed on is not what the person sees.
 */
export const InvalidFields = createContext<(key: string, invalid: boolean) => void>(() => {});

function useReportInvalid(key: string, invalid: boolean) {
  const report = useContext(InvalidFields);
  useEffect(() => {
    report(key, invalid);
    return () => report(key, false);
  }, [report, key, invalid]);
}

export function FieldRow({ label, help, error, children, htmlFor, className }: { label: string; help?: ReactNode; error?: string | null; children: ReactNode; htmlFor?: string; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : help ? (
        <p className="text-xs text-muted">{help}</p>
      ) : null}
    </div>
  );
}

/**
 * Rupees, kept as typed while they're typed ("14." on its way to "14.50") and handed on as paise once they read as a
 * price. `optional`: empty is allowed, and means none.
 */
export function MoneyInput({ id, value, onChange, optional = false, label, help, disabled }: { id?: string; value: number | null; onChange: (paise: number | null) => void; optional?: boolean; label: string; help?: ReactNode; disabled?: boolean }) {
  const auto = useId();
  const fieldId = id ?? auto;
  const [text, setText] = useState(rupeesText(value));
  // A value changed from outside (Discard, another item opened) replaces what is typed; one this field sent doesn't.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (paiseFrom(text) !== value) setText(rupeesText(value));
  }
  const parsed = paiseFrom(text);
  const error = parsed === undefined ? "Write a price in rupees, like 1450 or 1450.50." : parsed === null && !optional ? "A price is needed." : null;
  useReportInvalid(fieldId, !!error);
  return (
    <FieldRow label={label} help={help} error={error} htmlFor={fieldId}>
      <div className="relative max-w-48">
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted">
          ₹
        </span>
        <Input
          id={fieldId}
          inputMode="decimal"
          autoComplete="off"
          className="pl-7"
          value={text}
          disabled={disabled}
          aria-invalid={!!error || undefined}
          onChange={(e) => {
            const t = e.target.value;
            setText(t);
            const p = paiseFrom(t);
            if (p !== undefined && (p !== null || optional)) onChange(p);
          }}
        />
      </div>
    </FieldRow>
  );
}

/** A whole number between `min` and `max`, kept as typed until it is one. */
export function CountInput({ value, onChange, min, max, label, help, suffix, disabled }: { value: number; onChange: (n: number) => void; min: number; max: number; label: string; help?: ReactNode; suffix?: string; disabled?: boolean }) {
  const id = useId();
  const [text, setText] = useState(String(value));
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (Number(text) !== value) setText(String(value));
  }
  const n = Number(text);
  const ok = text.trim() !== "" && Number.isInteger(n) && n >= min && n <= max;
  useReportInvalid(id, !ok);
  return (
    <FieldRow label={label} help={help} error={ok ? null : `A whole number from ${min} to ${max}.`} htmlFor={id}>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          inputMode="numeric"
          className="max-w-28"
          value={text}
          disabled={disabled}
          aria-invalid={!ok || undefined}
          onChange={(e) => {
            setText(e.target.value);
            const next = Number(e.target.value);
            if (e.target.value.trim() !== "" && Number.isInteger(next) && next >= min && next <= max) onChange(next);
          }}
        />
        {suffix && <span className="text-sm text-muted">{suffix}</span>}
      </div>
    </FieldRow>
  );
}

/** Moves an item one place up or down in a list. */
export function moved<T>(list: T[], index: number, by: -1 | 1): T[] {
  const to = index + by;
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[index], next[to]] = [next[to]!, next[index]!];
  return next;
}

/** Up, down and delete, for an item in a list. */
export function ItemTools({ index, count, onMove, onDelete, name, disabled }: { index: number; count: number; onMove: (by: -1 | 1) => void; onDelete: () => void; name: string; disabled?: boolean }) {
  const btn = "inline-flex h-8 w-8 items-center justify-center rounded-base text-muted hover:bg-surface-sunken hover:text-text disabled:opacity-40";
  return (
    <div className="flex shrink-0 items-center">
      <button type="button" className={btn} disabled={disabled || index === 0} onClick={() => onMove(-1)} aria-label={`Move ${name} up`}>
        <ArrowUp className="h-4 w-4" aria-hidden="true" />
      </button>
      <button type="button" className={btn} disabled={disabled || index === count - 1} onClick={() => onMove(1)} aria-label={`Move ${name} down`}>
        <ArrowDown className="h-4 w-4" aria-hidden="true" />
      </button>
      <button type="button" className={cn(btn, "hover:text-danger")} disabled={disabled} onClick={onDelete} aria-label={`Delete ${name}`}>
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * A list of items on the left, the one open on the right: products, services, the team. Searchable once there are
 * more than eight. On a phone, the list above and the item below.
 */
export function ListDetail<T extends { id: string }>({
  items,
  openId,
  onOpen,
  onAdd,
  addLabel,
  emptyText,
  title,
  meta,
  thumb,
  matches,
  disabled,
  children,
}: {
  items: T[];
  openId: string | null;
  onOpen: (id: string) => void;
  onAdd: () => void;
  addLabel: string;
  emptyText: string;
  title: (item: T, index: number) => string;
  meta?: (item: T) => ReactNode;
  thumb?: (item: T) => ReactNode;
  matches?: (item: T, q: string) => boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  const [q, setQ] = useState("");
  const query = q.trim().toLowerCase();
  const shown = query && matches ? items.filter((it) => matches(it, query)) : items;
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:items-start">
      <div className="space-y-2 rounded-xl border border-line bg-surface p-3 lg:sticky lg:top-4">
        {items.length > 8 && matches && (
          <div className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
            <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search the list" className="pl-8" />
          </div>
        )}
        {items.length === 0 ? (
          <p className="px-1 py-3 text-sm text-muted">{emptyText}</p>
        ) : (
          <ul className="max-h-[60vh] space-y-0.5 overflow-y-auto" aria-label="The list">
            {shown.map((it) => {
              const i = items.indexOf(it);
              const open = it.id === openId;
              return (
                <li key={it.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(it.id)}
                    aria-current={open || undefined}
                    className={cn("flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors", open ? "bg-brand-subtle" : "hover:bg-surface-sunken")}
                  >
                    {thumb?.(it)}
                    <span className="min-w-0 flex-1">
                      <span className={cn("block truncate text-sm font-medium", open ? "text-brand" : "text-text")}>{title(it, i)}</span>
                      {meta && <span className="block truncate text-xs text-muted">{meta(it)}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
            {shown.length === 0 && <li className="px-1 py-3 text-sm text-muted">Nothing matches.</li>}
          </ul>
        )}
        <button type="button" disabled={disabled} onClick={onAdd} className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-line-strong text-sm font-medium text-text hover:bg-surface-sunken disabled:opacity-50">
          <Plus className="h-4 w-4" aria-hidden="true" />
          {addLabel}
        </button>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A box for one item's fields, with its name and its tools along the top. `disabled`: to read, not to change. */
export function ItemPanel({ heading, tools, disabled, children }: { heading: string; tools?: ReactNode; disabled?: boolean; children: ReactNode }) {
  return (
    <section aria-label={heading} className="space-y-5 rounded-xl border border-line bg-surface p-5">
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 truncate text-base font-semibold text-text">{heading}</h2>
        {tools}
      </div>
      <fieldset disabled={disabled} className="min-w-0">
        {children}
      </fieldset>
    </section>
  );
}
