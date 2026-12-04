"use client";

import { Input, Label, Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

/**
 * Edits a block's props as a form, whatever the block: text as inputs, lists of text as one line each,
 * objects as nested fields and lists of objects as repeatable groups. What may be stored is decided by
 * the server's checks (src/lib/sites/spec.ts), not here — this only offers the fields a block already has.
 *
 * Keys it never shows: ids and anchors (kept as they are), and the few fields that choose a kind rather
 * than hold words ("kind", "type", "tone", "variant", "mediaSide", "columns").
 */

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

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
};

function labelFor(key: string): string {
  return LABELS[key] ?? key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
}

function blankLike(sample: Json): Json {
  if (typeof sample === "string") return "";
  if (Array.isArray(sample)) return [];
  if (sample && typeof sample === "object") return Object.fromEntries(Object.entries(sample).map(([k, v]) => [k, HIDDEN.has(k) ? v : blankLike(v)]));
  return sample;
}

export function FieldEditor({ value, onChange, path, disabled }: { value: Json; onChange: (next: Json) => void; path: string; disabled?: boolean }) {
  const key = path.split(".").pop() ?? "";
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
            <FieldEditor value={item} path={`${path}.${i}`} disabled={disabled} onChange={(next) => onChange(value.map((v, j) => (j === i ? next : v)))} />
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
      <FieldEditor key={k} value={v} path={`${path}.${k}`} disabled={disabled} onChange={(next) => onChange({ ...value, [k]: next })} />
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
