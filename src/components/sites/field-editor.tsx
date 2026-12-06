"use client";

import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

/**
 * Edits a block's props as a form, whatever the block: text as inputs, lists of text as one line each,
 * objects as nested fields and lists of objects as repeatable groups. What may be stored is decided by
 * the server's checks (src/lib/sites/spec.ts), not here — this only offers the fields a block already has.
 *
 * Keys it never shows: ids and anchors (kept as they are), and the few fields that choose a kind rather
 * than hold words ("kind", "type", "tone", "variant", "mediaSide", "columns").
 *
 * Yes-or-no fields are ticks. A field named in `choices` is a list to pick from (how a booking shows, which form) —
 * with what it holds now kept as a choice, so a value the list no longer has isn't lost by opening the form.
 */

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/** Fields to pick from a list rather than type, by key. */
export type FieldChoices = Record<string, readonly { value: string; label: string }[]>;

const HIDDEN = new Set(["id", "anchor", "kind", "type", "tone", "variant", "mediaSide", "columns", "level", "ordered", "strong", "em"]);
const LONG = new Set(["body", "subheading", "intro", "text", "answer", "note", "quote", "content"]);

const LABELS: Record<string, string> = {
  eyebrow: "Small line above the heading",
  heading: "Heading",
  subheading: "Text under the heading",
  intro: "Introduction",
  body: "Text",
  title: "Title",
  question: "Question",
  answer: "Answer",
  label: "Button text",
  href: "Link (a page like /contact, or https://…)",
  value: "Value",
  primary: "Main button",
  secondary: "Second button",
  tertiary: "Third button",
  action: "Button",
  items: "Items",
  alt: "Describe the picture",
  // A business's own blocks (booking, menu, plans, enquiry form).
  page: "Reservation page (its address, after /reserve/)",
  display: "Shown as",
  form: "Form",
  categories: "Only these categories, in this order (empty: every one)",
  hidePrices: "Leave prices off",
  hideSoldOut: "Leave out sold-out dishes",
  price: "Price",
  period: "Per (a month, 3 months, the course)",
  features: "What's included",
  highlight: "Make this one stand out",
};

function labelFor(key: string): string {
  return LABELS[key] ?? key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
}

function blankLike(sample: Json): Json {
  if (typeof sample === "string") return "";
  // A new plan doesn't stand out because the one before it does.
  if (typeof sample === "boolean") return false;
  if (Array.isArray(sample)) return [];
  if (sample && typeof sample === "object") return Object.fromEntries(Object.entries(sample).map(([k, v]) => [k, HIDDEN.has(k) ? v : blankLike(v)]));
  return sample;
}

const isRecord = (v: Json | undefined): v is { [key: string]: Json } => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * A block's fields with the ones its checks dropped put back, blank, from what a new one starts with (`starter`). The
 * checks keep no empty text, empty list or unticked box (src/lib/cms/validate.ts), and this editor only offers the
 * fields a block holds — so a plan saved without a period, a button or "stand out" would lose those boxes for good.
 * A list of things (a block's plans) gets the starter's first one under each of its own. What the block holds always
 * wins, and fields the starter doesn't name stay, after the starter's.
 */
export function withStarter(starter: Json | undefined, value: Json): Json {
  if (starter === undefined) return value;
  if (Array.isArray(starter) && Array.isArray(value)) {
    const item = starter[0];
    return isRecord(item) ? value.map((v) => withStarter(item, v)) : value;
  }
  if (isRecord(starter) && isRecord(value)) {
    const out: { [key: string]: Json } = {};
    for (const [k, s] of Object.entries(starter)) out[k] = k in value ? withStarter(s, value[k]!) : s;
    for (const [k, v] of Object.entries(value)) if (!(k in out)) out[k] = v;
    return out;
  }
  return value;
}

export function FieldEditor({ value, onChange, path, disabled, choices }: { value: Json; onChange: (next: Json) => void; path: string; disabled?: boolean; choices?: FieldChoices }) {
  const key = path.split(".").pop() ?? "";
  if (typeof value === "boolean") {
    const id = `f-${path}`;
    return (
      <label htmlFor={id} className="flex items-center gap-2 text-sm text-text">
        <input id={id} type="checkbox" className="h-4 w-4" checked={value} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        {labelFor(key)}
      </label>
    );
  }
  if (typeof value === "string" && choices?.[key]) {
    const id = `f-${path}`;
    const options = choices[key]!;
    return (
      <div className="space-y-1">
        <Label htmlFor={id}>{labelFor(key)}</Label>
        <Select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          {!options.some((o) => o.value === value) && <option value={value}>{value ? `${value} (not available)` : "Choose…"}</option>}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      </div>
    );
  }
  if (typeof value === "string") {
    const id = `f-${path}`;
    return (
      <div className="space-y-1">
        <Label htmlFor={id}>{labelFor(key)}</Label>
        {LONG.has(key) ? (
          <Textarea id={id} rows={3} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
        ) : (
          <Input id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
        )}
      </div>
    );
  }
  if (Array.isArray(value)) {
    if (value.every((v) => typeof v === "string")) {
      const id = `f-${path}`;
      return (
        <div className="space-y-1">
          <Label htmlFor={id}>{labelFor(key)} (one per line)</Label>
          <Textarea id={id} rows={Math.max(2, value.length + 1)} value={(value as string[]).join("\n")} disabled={disabled} onChange={(e) => onChange(e.target.value.split("\n"))} />
        </div>
      );
    }
    return (
      <fieldset className="space-y-2 rounded-md border border-line p-3">
        <legend className="px-1 text-xs font-medium text-muted">{labelFor(key)}</legend>
        {value.map((item, i) => (
          <div key={i} className="space-y-2 rounded-md bg-surface-sunken p-2">
            <FieldEditor value={item} path={`${path}.${i}`} disabled={disabled} choices={choices} onChange={(next) => onChange(value.map((v, j) => (j === i ? next : v)))} />
            <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => onChange(value.filter((_, j) => j !== i))}>
              Remove
            </Button>
          </div>
        ))}
        {value.length > 0 && (
          <Button type="button" variant="secondary" size="sm" disabled={disabled} onClick={() => onChange([...value, blankLike(value[value.length - 1])])}>
            Add another
          </Button>
        )}
      </fieldset>
    );
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value).filter(([k]) => !HIDDEN.has(k));
    if (!entries.length) return null;
    const nested = path.includes(".");
    const body = entries.map(([k, v]) => (
      <FieldEditor key={k} value={v} path={`${path}.${k}`} disabled={disabled} choices={choices} onChange={(next) => onChange({ ...value, [k]: next })} />
    ));
    return nested && !/\.\d+$/.test(path) ? (
      <fieldset className="space-y-2 rounded-md border border-line p-3">
        <legend className="px-1 text-xs font-medium text-muted">{labelFor(key)}</legend>
        {body}
      </fieldset>
    ) : (
      <div className="space-y-3">{body}</div>
    );
  }
  return null;
}

export type { Json };
