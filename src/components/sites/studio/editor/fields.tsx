"use client";

import { useId, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, ImageIcon, Plus, Trash2, X } from "lucide-react";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ART_LIBRARY, Picture } from "@/components/sites/studio/art";
import { Icon } from "@/components/sites/studio/ui";
import type { SiteData } from "@/lib/sites/studio/data";
import { cleanHref, ICONS, IMAGE_FOCUS, pageHref, type Action, type FieldDef, type ImageRef, type SiteDoc } from "@/lib/sites/studio/schema";

/**
 * One editor per kind of field (src/lib/sites/studio/schema.ts `FieldDef`). Each reports a whole new value; the
 * Content panel puts it in the section. Every field's box carries `data-edit-field` with its path, so a click on the
 * canvas can find it and put the cursor in it.
 */

export type FieldEnv = { doc: SiteDoc; data: SiteData; openItem: { path: string; index: number } | null };
type Props = { def: FieldDef; value: unknown; path: string; env: FieldEnv; onChange: (v: unknown, key?: string) => void };

const FOCUS_LABEL: Record<(typeof IMAGE_FOCUS)[number], string> = { center: "the middle", top: "the top", bottom: "the bottom", left: "the left", right: "the right" };

export function Field(props: Props) {
  const { def } = props;
  switch (def.kind) {
    case "text":
      return <TextField {...props} def={def} />;
    case "lines":
      return <LinesField {...props} def={def} />;
    case "image":
      return <ImageField {...props} />;
    case "action":
      return <ActionField {...props} />;
    case "select":
      return (
        <Row label={def.label} path={props.path}>
          {(id) => (
            <Select id={id} value={typeof props.value === "string" ? props.value : def.options[0]?.value} onChange={(e) => props.onChange(e.target.value)}>
              {def.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          )}
        </Row>
      );
    case "toggle":
      return (
        <div data-edit-field={props.path} className="flex items-center justify-between gap-3 py-1">
          <span className="text-[13px] font-medium text-text">{def.label}</span>
          <Switch size="sm" checked={props.value === true} onChange={(v) => props.onChange(v)} aria-label={def.label} />
        </div>
      );
    case "icon":
      return <IconField {...props} />;
    case "product":
    case "collection":
    case "person":
      return <RefField {...props} def={def} />;
    case "products":
    case "services":
    case "people":
      return <RefsField {...props} def={def} />;
    case "list":
      return <ListField {...props} def={def} />;
  }
}

function Row({ label, path, help, count, children }: { label: string; path: string; help?: string; count?: string; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return (
    <div data-edit-field={path} className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-medium text-text">
          {label}
        </label>
        {count && <span className="text-xs tabular-nums text-subtle">{count}</span>}
      </div>
      {children(id)}
      {help && <p className="text-xs text-muted">{help}</p>}
    </div>
  );
}

function TextField({ def, value, path, onChange }: Props & { def: Extract<FieldDef, { kind: "text" }> }) {
  const v = typeof value === "string" ? value : "";
  return (
    <Row label={def.label} path={path} help={def.help} count={`${v.length}/${def.max}`}>
      {(id) =>
        def.multiline ? (
          <Textarea id={id} value={v} maxLength={def.max} rows={Math.min(8, Math.max(3, Math.ceil(v.length / 46)))} onChange={(e) => onChange(e.target.value, path)} />
        ) : (
          <Input id={id} value={v} maxLength={def.max} required={def.required} onChange={(e) => onChange(e.target.value, path)} />
        )
      }
    </Row>
  );
}

function LinesField({ def, value, path, onChange }: Props & { def: Extract<FieldDef, { kind: "lines" }> }) {
  const lines = Array.isArray(value) ? value.map((l) => (typeof l === "string" ? l : "")) : [];
  const set = (next: string[], key?: string) => onChange(next, key);
  return (
    <fieldset data-edit-field={path} className="space-y-2">
      <legend className="text-[13px] font-medium text-text">{def.label}</legend>
      {lines.map((l, i) => (
        <div key={i} data-edit-field={`${path}.${i}`} className="flex gap-1.5">
          <Textarea aria-label={`${def.label}: paragraph ${i + 1}`} value={l} maxLength={def.max} rows={Math.min(8, Math.max(2, Math.ceil(l.length / 46)))} onChange={(e) => set(lines.map((x, j) => (j === i ? e.target.value : x)), `${path}.${i}`)} />
          <button type="button" className="mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-muted hover:bg-surface-sunken hover:text-danger" aria-label={`Remove paragraph ${i + 1}`} onClick={() => set(lines.filter((_, j) => j !== i))}>
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ))}
      {lines.length < def.maxItems && (
        <button type="button" className="inline-flex items-center gap-1 text-[13px] font-medium text-brand hover:underline" onClick={() => set([...lines, ""])}>
          <Plus className="h-3.5 w-3.5" /> Add a paragraph
        </button>
      )}
    </fieldset>
  );
}

function ImageField({ def, value, path, onChange }: Props) {
  const image = value && typeof value === "object" ? (value as ImageRef) : null;
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState(image?.src ?? "");
  const id = useId();
  const addressOk = /^https:\/\/[^\s"'<>\\]+$/.test(address.trim());
  const choose = (next: ImageRef | null) => onChange(next);
  return (
    <div data-edit-field={path} className="space-y-2">
      <p className="text-[13px] font-medium text-text">{def.label}</p>
      <div className="flex items-start gap-3">
        <div className="relative h-16 w-24 shrink-0 overflow-hidden rounded border border-line bg-surface-sunken">
          {image ? <Picture image={image} className="h-full w-full" decorative /> : <ImageIcon className="absolute inset-0 m-auto h-5 w-5 text-subtle" aria-hidden="true" />}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="inline-flex h-8 items-center rounded-base border border-line-strong bg-surface px-2.5 text-[13px] font-medium hover:bg-surface-sunken">
            {image ? "Change picture" : "Choose a picture"}
          </button>
          {image && (
            <button type="button" onClick={() => choose(null)} className="inline-flex h-8 items-center rounded-base px-2 text-[13px] text-muted hover:bg-surface-sunken hover:text-danger">
              Remove
            </button>
          )}
        </div>
      </div>
      {open && (
        <div className="space-y-3 rounded-lg border border-line bg-surface-raised p-3">
          {ART_LIBRARY.map((g) => (
            <div key={g.group} className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">{g.group} drawings</p>
              <div className="grid grid-cols-3 gap-1.5">
                {g.keys.map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={image?.art === k}
                    aria-label={`Drawing ${k.split(".")[1]?.replace(/-/g, " ")}`}
                    onClick={() => {
                      choose({ art: k, alt: image?.alt || (k.split(".")[1] ?? "").replace(/-/g, " "), ...(image?.focus ? { focus: image.focus } : {}) });
                    }}
                    className={`aspect-[4/3] overflow-hidden rounded border ${image?.art === k ? "border-brand ring-2 ring-brand" : "border-line hover:border-line-strong"}`}
                  >
                    <Picture image={{ art: k, alt: "" }} className="h-full w-full" decorative />
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div className="space-y-1.5">
            <label htmlFor={`${id}-src`} className="text-xs font-semibold uppercase tracking-wide text-muted">
              Or your own picture&apos;s address
            </label>
            <div className="flex gap-1.5">
              <Input id={`${id}-src`} value={address} placeholder="https://…" inputMode="url" onChange={(e) => setAddress(e.target.value)} />
              <button type="button" disabled={!addressOk} onClick={() => choose({ src: address.trim(), alt: image?.alt ?? "", ...(image?.focus ? { focus: image.focus } : {}) })} className="inline-flex h-9 shrink-0 items-center rounded-base bg-brand px-3 text-[13px] font-medium text-brand-contrast disabled:opacity-45">
                Use
              </button>
            </div>
            <p className="text-xs text-muted">A picture you have the rights to, at an https address.</p>
          </div>
        </div>
      )}
      {image && (
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <div className="space-y-1">
            <label htmlFor={`${id}-alt`} className="text-xs font-medium text-muted">
              What it shows (for screen readers)
            </label>
            <Input id={`${id}-alt`} value={image.alt} maxLength={200} onChange={(e) => onChange({ ...image, alt: e.target.value }, `${path}.alt`)} />
          </div>
          <div className="space-y-1">
            <label htmlFor={`${id}-focus`} className="text-xs font-medium text-muted">
              When cropped, keep
            </label>
            <Select id={`${id}-focus`} value={image.focus ?? "center"} onChange={(e) => onChange({ ...image, focus: e.target.value as ImageRef["focus"] })}>
              {IMAGE_FOCUS.map((f) => (
                <option key={f} value={f}>
                  {FOCUS_LABEL[f]}
                </option>
              ))}
            </Select>
          </div>
        </div>
      )}
    </div>
  );
}

function ActionField({ def, value, path, env, onChange }: Props) {
  const action = value && typeof value === "object" ? (value as Action) : null;
  const id = useId();
  const pages = env.doc.pages.filter((p) => p.kind === "standard").map((p) => ({ href: pageHref(p), title: p.title }));
  const known = action && pages.some((p) => p.href === action.href);
  const [custom, setCustom] = useState(!!action && !known);
  const hrefOk = !action?.href || cleanHref(action.href) !== null;
  if (!action) {
    return (
      <div data-edit-field={path} className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-medium text-text">{def.label}</span>
        <button type="button" className="inline-flex items-center gap-1 text-[13px] font-medium text-brand hover:underline" onClick={() => onChange({ label: "Find out more", href: pages[0]?.href ?? "/" })}>
          <Plus className="h-3.5 w-3.5" /> Add a button
        </button>
      </div>
    );
  }
  return (
    <fieldset data-edit-field={path} className="space-y-2 rounded-lg border border-line p-2.5">
      <div className="flex items-center justify-between">
        <legend className="text-[13px] font-medium text-text">{def.label}</legend>
        <button type="button" onClick={() => onChange(null)} className="inline-flex h-7 items-center gap-1 rounded px-1.5 text-xs text-muted hover:bg-surface-sunken hover:text-danger" aria-label={`Remove ${def.label.toLowerCase()}`}>
          <X className="h-3.5 w-3.5" /> Remove
        </button>
      </div>
      <div className="space-y-1">
        <label htmlFor={`${id}-label`} className="text-xs font-medium text-muted">
          Words on it
        </label>
        <Input id={`${id}-label`} value={action.label} maxLength={60} onChange={(e) => onChange({ ...action, label: e.target.value }, `${path}.label`)} />
      </div>
      <div className="space-y-1">
        <label htmlFor={`${id}-to`} className="text-xs font-medium text-muted">
          Goes to
        </label>
        <Select
          id={`${id}-to`}
          value={custom ? "__other" : action.href}
          onChange={(e) => {
            if (e.target.value === "__other") setCustom(true);
            else {
              setCustom(false);
              onChange({ ...action, href: e.target.value });
            }
          }}
        >
          {pages.map((p) => (
            <option key={p.href} value={p.href}>
              {p.title} ({p.href})
            </option>
          ))}
          <option value="__other">Another address…</option>
        </Select>
        {custom && (
          <>
            <Input aria-label="Address" value={action.href} placeholder="https://…, /page, #section, tel: or mailto:" onChange={(e) => onChange({ ...action, href: e.target.value }, `${path}.href`)} aria-invalid={!hrefOk} />
            {!hrefOk && <p className="text-xs text-danger">Use a page on this site (/…), a section (#…), https://, tel: or mailto:.</p>}
          </>
        )}
      </div>
    </fieldset>
  );
}

function IconField({ def, value, path, onChange }: Props) {
  const v = typeof value === "string" ? value : "check";
  return (
    <fieldset data-edit-field={path} className="space-y-1.5">
      <legend className="text-[13px] font-medium text-text">{def.label}</legend>
      <div className="grid grid-cols-8 gap-1">
        {ICONS.map((k) => (
          <button key={k} type="button" aria-pressed={v === k} aria-label={k.replace(/-/g, " ")} title={k.replace(/-/g, " ")} onClick={() => onChange(k)} className={`inline-flex aspect-square items-center justify-center rounded border ${v === k ? "border-brand bg-brand/10 text-brand" : "border-line text-muted hover:text-text"}`}>
            <Icon name={k} className="h-4 w-4" />
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function refOptions(kind: string, data: SiteData): { id: string; name: string }[] {
  if (kind === "product" || kind === "products") return data.products.map((p) => ({ id: p.id, name: p.name }));
  if (kind === "collection") return data.collections.map((c) => ({ id: c.id, name: c.name }));
  if (kind === "services") return data.services.map((s) => ({ id: s.id, name: s.name }));
  return data.people.map((p) => ({ id: p.id, name: p.name }));
}

function RefField({ def, value, path, env, onChange }: Props & { def: Extract<FieldDef, { kind: "product" | "collection" | "person" }> }) {
  const options = refOptions(def.kind, env.data);
  return (
    <Row label={def.label} path={path}>
      {(id) => (
        <Select id={id} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value)}>
          <option value="">{def.kind === "collection" ? "Every product" : "None"}</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </Select>
      )}
    </Row>
  );
}

function RefsField({ def, value, path, env, onChange }: Props & { def: Extract<FieldDef, { kind: "products" | "services" | "people" }> }) {
  const chosen = Array.isArray(value) ? value.filter((x): x is string => typeof x === "string") : [];
  const options = refOptions(def.kind, env.data);
  const full = chosen.length >= def.maxItems;
  return (
    <fieldset data-edit-field={path} className="space-y-1.5">
      <legend className="text-[13px] font-medium text-text">{def.label}</legend>
      {def.help && <p className="text-xs text-muted">{def.help}</p>}
      <ul className="max-h-48 space-y-0.5 overflow-auto rounded-lg border border-line p-1.5">
        {options.map((o) => {
          const on = chosen.includes(o.id);
          return (
            <li key={o.id}>
              <label className="flex min-h-8 cursor-pointer items-center gap-2 rounded px-1.5 text-[13px] hover:bg-surface-sunken">
                <input type="checkbox" checked={on} disabled={!on && full} onChange={() => onChange(on ? chosen.filter((x) => x !== o.id) : [...chosen, o.id])} className="h-4 w-4 accent-[var(--color-brand)]" />
                <span className="min-w-0 flex-1 truncate">{o.name}</span>
                {on && <span className="text-xs tabular-nums text-subtle">{chosen.indexOf(o.id) + 1}</span>}
              </label>
            </li>
          );
        })}
        {options.length === 0 && <li className="px-1.5 py-1 text-xs text-muted">None yet. Add them under Business details.</li>}
      </ul>
    </fieldset>
  );
}

/** What a new item in a list starts as: each of its fields empty, as the checks would leave it. */
function freshItem(fields: readonly FieldDef[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    out[f.key] =
      f.kind === "text" ? (f.key === "title" || f.key === "q" || f.key === "label" ? "New item" : "") : f.kind === "lines" || f.kind === "products" || f.kind === "services" || f.kind === "people" || f.kind === "list" ? [] : f.kind === "select" ? f.options[0]?.value : f.kind === "toggle" ? false : f.kind === "icon" ? "check" : f.kind === "image" || f.kind === "action" ? null : "";
  }
  return out;
}

function itemTitle(item: Record<string, unknown>, fields: readonly FieldDef[], fallback: string): string {
  for (const f of fields) if (f.kind === "text" && typeof item[f.key] === "string" && (item[f.key] as string).trim()) return (item[f.key] as string).trim();
  return fallback;
}

function ListField({ def, value, path, env, onChange }: Props & { def: Extract<FieldDef, { kind: "list" }> }) {
  const items = Array.isArray(value) ? value.map((x) => (x && typeof x === "object" ? (x as Record<string, unknown>) : {})) : [];
  const [open, setOpen] = useState<number | null>(env.openItem?.path === path ? env.openItem.index : null);
  // A click on an item on the canvas opens it here; after that the person opens and closes items as they like.
  const [asked, setAsked] = useState(env.openItem);
  if (env.openItem !== asked) {
    setAsked(env.openItem);
    if (env.openItem && env.openItem.path === path) setOpen(env.openItem.index);
  }
  const shown = open;
  const set = (next: Record<string, unknown>[], key?: string) => onChange(next, key);
  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j]!, next[i]!];
    set(next);
    setOpen(j);
  };
  return (
    <fieldset data-edit-field={path} className="space-y-1.5">
      <legend className="text-[13px] font-medium text-text">
        {def.label} <span className="font-normal text-subtle">({items.length}/{def.maxItems})</span>
      </legend>
      <ul className="space-y-1">
        {items.map((item, i) => {
          const isOpen = shown === i;
          return (
            <li key={i} data-edit-field={`${path}.${i}`} className="rounded-lg border border-line bg-surface">
              <div className="flex items-center gap-1 pr-1">
                <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? -1 : i)} className="flex min-h-9 min-w-0 flex-1 items-center gap-1.5 rounded-l-lg px-2 text-left text-[13px] font-medium hover:bg-surface-sunken">
                  {isOpen ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
                  <span className="truncate">{itemTitle(item, def.fields, `${def.itemLabel} ${i + 1}`)}</span>
                </button>
                <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="inline-flex h-7 w-7 items-center justify-center rounded text-muted hover:bg-surface-sunken disabled:opacity-30" aria-label={`Move ${def.itemLabel.toLowerCase()} ${i + 1} up`}>
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button type="button" disabled={i === items.length - 1} onClick={() => move(i, 1)} className="inline-flex h-7 w-7 items-center justify-center rounded text-muted hover:bg-surface-sunken disabled:opacity-30" aria-label={`Move ${def.itemLabel.toLowerCase()} ${i + 1} down`}>
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button type="button" disabled={items.length <= (def.minItems ?? 0)} onClick={() => set(items.filter((_, j) => j !== i))} className="inline-flex h-7 w-7 items-center justify-center rounded text-muted hover:bg-surface-sunken hover:text-danger disabled:opacity-30" aria-label={`Remove ${def.itemLabel.toLowerCase()} ${i + 1}`}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              {isOpen && (
                <div className="space-y-3 border-t border-line p-2.5">
                  {def.fields.map((sub) => (
                    <Field key={sub.key} def={sub} value={item[sub.key]} path={`${path}.${i}.${sub.key}`} env={env} onChange={(v, key) => set(items.map((x, j) => (j === i ? { ...x, [sub.key]: v } : x)), key)} />
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {items.length < def.maxItems && (
        <button
          type="button"
          className="inline-flex items-center gap-1 text-[13px] font-medium text-brand hover:underline"
          onClick={() => {
            set([...items, freshItem(def.fields)]);
            setOpen(items.length);
          }}
        >
          <Plus className="h-3.5 w-3.5" /> Add {def.itemLabel.toLowerCase()}
        </button>
      )}
    </fieldset>
  );
}
