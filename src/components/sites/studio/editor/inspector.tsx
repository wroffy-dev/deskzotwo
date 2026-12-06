"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronRight, Monitor, Smartphone, Tablet } from "lucide-react";
import { Input, Select } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { SiteData } from "@/lib/sites/studio/data";
import { updateSection } from "@/lib/sites/studio/ops";
import {
  ALIGNS,
  COLOR_KEYS,
  COLOR_LABELS,
  DEVICES,
  FONT_KEYS,
  FONT_LABELS,
  HEADING_SIZES,
  LOGO_SIZES,
  OVERLAYS,
  SPACES,
  TONES,
  WIDTHS,
  sectionDef,
  type Device,
  type ResponsiveStyle,
  type Section,
  type SectionStyle,
  type SiteDoc,
  type Tokens,
} from "@/lib/sites/studio/schema";
import { Field, PicturePicker, type FieldEnv } from "@/components/sites/studio/editor/fields";
import { DEVICE_LABEL, type Selection } from "@/components/sites/studio/editor/state";

/** Where a Pro control would be on Basic: what it is, and where the plans are. */
function ProLock({ what, href }: { what: string; href: string }) {
  return (
    <p className="flex items-start gap-2 rounded-md border border-violet-200 bg-violet-50 px-3 py-2 text-xs text-violet-950">
      <span className="mt-px rounded bg-violet-600 px-1 text-[9px] font-bold uppercase leading-[14px] text-white">Pro</span>
      <span>
        {what} {href && (
          <a href={href} className="font-semibold underline">
            See Pro plans
          </a>
        )}
      </span>
    </p>
  );
}

/**
 * What the editor's side panel shows to edit. With a section selected: its Content (the fields its kind has), its Style (layout,
 * background, width, heading font, and spacing, alignment and heading size per screen size) and its Visibility.
 * With nothing selected, or the header or footer: the site's own styles — colours, fonts, corners, buttons — and its
 * header and footer, which every page shares.
 */

export type Edit = (fn: (doc: SiteDoc) => SiteDoc, key?: string) => void;

const SPACE_LABEL: Record<(typeof SPACES)[number], string> = { none: "None", s: "Small", m: "Medium", l: "Large", xl: "Extra large" };
const TONE_LABEL: Record<(typeof TONES)[number], string> = { base: "Page", surface: "Panel", accent: "Brand", inverse: "Dark" };
const WIDTH_LABEL: Record<(typeof WIDTHS)[number], string> = { narrow: "Narrow", normal: "Normal", wide: "Wide", full: "Edge to edge" };
const ALIGN_LABEL: Record<(typeof ALIGNS)[number], string> = { start: "Left", center: "Centre" };
const HEADING_LABEL: Record<(typeof HEADING_SIZES)[number], string> = { s: "Small", m: "Medium", l: "Large", xl: "Extra large" };
const OVERLAY_LABEL: Record<(typeof OVERLAYS)[number], string> = { none: "None", light: "Light", medium: "Medium", strong: "Strong" };
const LOGO_SIZE_LABEL: Record<(typeof LOGO_SIZES)[number], string> = { s: "Small", m: "Medium", l: "Large" };
const DEVICE_ICON = { desktop: Monitor, tablet: Tablet, mobile: Smartphone } as const;

// ─── Contrast ────────────────────────────────────────────────────────────────────────────────────────────

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

/** WCAG contrast ratio of two "#rrggbb" colours. */
export function contrast(a: string, b: string): number {
  if (!/^#[0-9a-f]{6}$/i.test(a) || !/^#[0-9a-f]{6}$/i.test(b)) return 21;
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

function ContrastNote({ fg, bg, what, large }: { fg: string; bg: string; what: string; large?: boolean }) {
  const ratio = contrast(fg, bg);
  const need = large ? 3 : 4.5;
  if (ratio >= need) return null;
  return (
    <p className="flex gap-1.5 rounded bg-warning-bg px-2 py-1.5 text-xs text-warning">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {what} is hard to read ({ratio.toFixed(1)}:1; aim for {need}:1).
    </p>
  );
}

// ─── Small controls ──────────────────────────────────────────────────────────────────────────────────────

function Segmented<T extends string>({ label, value, options, onChange, inherit }: { label: string; value: T | undefined; options: readonly { value: T; label: string }[]; onChange: (v: T | undefined) => void; inherit?: string }) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-[13px] font-medium text-text">{label}</legend>
      <div className="flex flex-wrap gap-1">
        {inherit && (
          <button type="button" aria-pressed={value === undefined} onClick={() => onChange(undefined)} className={chip(value === undefined)}>
            {inherit}
          </button>
        )}
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={chip(value === o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

const chip = (on: boolean) => `inline-flex min-h-8 items-center rounded-base border px-2.5 text-[13px] ${on ? "border-brand bg-brand/10 font-medium text-brand" : "border-line text-text hover:border-line-strong"}`;

function ColorInput({ label, value, onChange, onClear, path }: { label: string; value: string | undefined; onChange: (v: string) => void; onClear?: () => void; path?: string }) {
  const id = useId();
  const [text, setText] = useState(value ?? "");
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setText(value ?? "");
  }
  return (
    <div data-edit-field={path} className="flex items-center gap-2">
      <input type="color" aria-label={`${label}: pick`} value={value ?? "#ffffff"} onChange={(e) => onChange(e.target.value)} className="h-8 w-9 shrink-0 cursor-pointer rounded border border-line-strong bg-surface p-0.5" />
      <label htmlFor={id} className="min-w-0 flex-1 truncate text-[13px] text-text">
        {label}
      </label>
      <Input
        id={id}
        value={text}
        placeholder={onClear ? "As the tone" : ""}
        className="!h-8 w-24 font-mono text-xs"
        onChange={(e) => {
          setText(e.target.value);
          const v = e.target.value.trim().toLowerCase();
          if (/^#[0-9a-f]{6}$/.test(v)) onChange(v);
        }}
      />
      {onClear && value && (
        <button type="button" onClick={onClear} className="text-xs text-muted hover:text-text hover:underline">
          Clear
        </button>
      )}
    </div>
  );
}

/** A group of settings that folds away, as in a page builder: open to start with, its heading the toggle. */
function Group({ title, children, closed }: { title: string; children: React.ReactNode; closed?: boolean }) {
  return (
    <details open={!closed} className="group/g border-b border-line last:border-b-0">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1.5 px-4 text-[13px] font-semibold text-text hover:bg-surface-sunken focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-3.5 w-3.5 text-muted transition-transform group-open/g:rotate-90 motion-reduce:transition-none" aria-hidden="true" />
        {title}
      </summary>
      <div className="space-y-3 px-4 pb-4 pt-1">{children}</div>
    </details>
  );
}

function DevicePicker({ device, onChange }: { device: Device; onChange: (d: Device) => void }) {
  return (
    <div role="group" aria-label="Screen size these settings are for" className="inline-flex rounded-lg border border-line bg-surface-sunken p-0.5">
      {DEVICES.map((d) => {
        const I = DEVICE_ICON[d];
        return (
          <button key={d} type="button" aria-pressed={device === d} onClick={() => onChange(d)} className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium ${device === d ? "bg-surface text-text shadow-sm" : "text-muted hover:text-text"}`}>
            <I className="h-3.5 w-3.5" aria-hidden="true" /> {DEVICE_LABEL[d]}
          </button>
        );
      })}
    </div>
  );
}

// ─── A section ───────────────────────────────────────────────────────────────────────────────────────────

/** Sets one of the per-screen settings: the desktop's is the section's own, a tablet's or phone's overrides it there. */
function withResponsive(style: SectionStyle, device: Device, key: keyof ResponsiveStyle, value: string | undefined): SectionStyle {
  if (device === "desktop") {
    const next = { ...style } as Record<string, unknown>;
    if (value === undefined) delete next[key];
    else next[key] = value;
    return next as SectionStyle;
  }
  const own = { ...(style[device] ?? {}) } as Record<string, unknown>;
  if (value === undefined) delete own[key];
  else own[key] = value;
  const next = { ...style } as Record<string, unknown>;
  if (Object.keys(own).length) next[device] = own;
  else delete next[device];
  return next as SectionStyle;
}

type Tab = "content" | "style" | "advanced";
const TAB_LABEL: Record<Tab, string> = { content: "Content", style: "Style", advanced: "Advanced" };

export function SectionPanel({ section, doc, data, device, setDevice, selection, edit, pro, proHref }: { section: Section; doc: SiteDoc; data: SiteData; device: Device; setDevice: (d: Device) => void; selection: Selection; edit: Edit; /** Pro's controls are open (src/lib/sites/studio/editions.ts). */ pro: boolean; proHref: string }) {
  const def = sectionDef(section.type);
  const [tab, setTab] = useState<Tab>("content");
  const panel = useRef<HTMLDivElement>(null);
  const tabsId = useId();

  // What was clicked on the canvas opens here: the Content tab, the field's box, the cursor in it.
  const openItem = useMemo(() => {
    const m = selection.field?.match(/^([a-zA-Z]+)\.(\d+)/);
    return m ? { path: m[1]!, index: Number(m[2]) } : null;
  }, [selection.field]);
  const [lastPick, setLastPick] = useState<string | null>(null);
  const pick = selection.field ? `${selection.section}|${selection.field}` : null;
  if (pick !== lastPick) {
    setLastPick(pick);
    if (pick) setTab("content");
  }
  useEffect(() => {
    if (!selection.field || !panel.current) return;
    const parts = selection.field.split(".");
    const handle = window.requestAnimationFrame(() => {
      for (let n = parts.length; n > 0; n--) {
        const box = panel.current?.querySelector<HTMLElement>(`[data-edit-field="${parts.slice(0, n).join(".")}"]`);
        if (!box) continue;
        box.scrollIntoView({ block: "nearest" });
        box.querySelector<HTMLElement>("input:not([type=color]):not([type=checkbox]), textarea, select, button")?.focus({ preventScroll: true });
        return;
      }
    });
    return () => window.cancelAnimationFrame(handle);
  }, [selection.field, selection.section]);

  const env: FieldEnv = { doc, data, openItem };
  const setProp = (key: string, v: unknown, joinKey?: string) => edit((d) => updateSection(d, section.id, (s) => ({ ...s, props: { ...s.props, [key]: v } })), joinKey ? `${section.id}:${joinKey}` : undefined);
  const setStyle = (fn: (st: SectionStyle) => SectionStyle) => edit((d) => updateSection(d, section.id, (s) => ({ ...s, style: fn(s.style) })));
  const st = section.style;
  const own = device === "desktop" ? st : (st[device] ?? {});
  const inherit = device === "desktop" ? undefined : device === "tablet" ? "Same as desktop" : "Same as tablet";
  const tones = { base: doc.tokens.colors.bg, surface: doc.tokens.colors.surface, accent: doc.tokens.colors.accent, inverse: doc.tokens.colors.text };

  return (
    <div ref={panel} className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-line">
        <div role="tablist" aria-label="Section settings" className="-mb-px grid grid-cols-3">
          {(["content", "style", "advanced"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              id={`${tabsId}-${t}`}
              aria-selected={tab === t}
              aria-controls={`${tabsId}-${t}-panel`}
              tabIndex={tab === t ? 0 : -1}
              onClick={() => setTab(t)}
              onKeyDown={(e) => {
                const order = ["content", "style", "advanced"] as const;
                const i = order.indexOf(t);
                if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                  const next = order[(i + (e.key === "ArrowRight" ? 1 : 2)) % 3]!;
                  setTab(next);
                  document.getElementById(`${tabsId}-${next}`)?.focus();
                }
              }}
              className={`h-10 border-b-2 text-[13px] font-medium ${tab === t ? "border-brand text-brand" : "border-transparent text-muted hover:text-text"}`}
            >
              {TAB_LABEL[t]}
            </button>
          ))}
        </div>
      </div>

      <div role="tabpanel" id={`${tabsId}-${tab}-panel`} aria-labelledby={`${tabsId}-${tab}`} className="min-h-0 flex-1 overflow-y-auto">
        {tab === "content" && (
          <div className="space-y-4 p-4">
            <p className="text-xs text-muted">{def.description}</p>
            {def.fields.map((f) => (
              <Field key={f.key} def={f} value={section.props[f.key]} path={f.key} env={env} onChange={(v, key) => setProp(f.key, v, key)} />
            ))}
          </div>
        )}

        {tab === "style" && (
          <>
            {def.layouts.length > 1 && (
              <Group title="Layout">
                <div className="grid gap-1.5" role="radiogroup" aria-label="Layout">
                  {def.layouts.map((l, i) => {
                    const on = (st.layout ?? def.layouts[0]!.value) === l.value;
                    return (
                      <button key={l.value} type="button" role="radio" aria-checked={on} onClick={() => setStyle((s) => ({ ...s, layout: i === 0 ? undefined : l.value }))} className={`flex min-h-9 items-center rounded-base border px-3 text-left text-[13px] ${on ? "border-brand bg-brand/10 font-medium text-brand" : "border-line hover:border-line-strong"}`}>
                        {l.label}
                      </button>
                    );
                  })}
                </div>
              </Group>
            )}
            <Group title="Background">
              <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Background">
                {TONES.map((t) => {
                  const on = (st.tone ?? "base") === t;
                  return (
                    <button key={t} type="button" role="radio" aria-checked={on} onClick={() => setStyle((s) => ({ ...s, tone: t === "base" ? undefined : t }))} className={`flex flex-col items-center gap-1 rounded-base border p-1.5 text-xs ${on ? "border-brand ring-1 ring-brand" : "border-line hover:border-line-strong"}`}>
                      <span className="h-6 w-full rounded border border-black/10" style={{ background: tones[t] }} />
                      {TONE_LABEL[t]}
                    </button>
                  );
                })}
              </div>
              {pro ? (
                <>
                  <ColorInput label="Own background" value={st.bg} onChange={(v) => setStyle((s) => ({ ...s, bg: v }))} onClear={() => setStyle((s) => ({ ...s, bg: undefined }))} />
                  <ColorInput label="Own text colour" value={st.fg} onChange={(v) => setStyle((s) => ({ ...s, fg: v }))} onClear={() => setStyle((s) => ({ ...s, fg: undefined }))} />
                </>
              ) : (
                <ProLock what="A section's own background and text colours." href={proHref} />
              )}
              {(st.bg || st.fg) && <ContrastNote fg={st.fg ?? (st.tone === "inverse" || st.tone === "accent" ? doc.tokens.colors.bg : doc.tokens.colors.text)} bg={st.bg ?? tones[st.tone ?? "base"]} what="Text on this background" />}
              <PicturePicker
                label="Background picture"
                value={st.bgImage ?? null}
                path={`${section.id}.style.bgImage`}
                describe={false}
                help="Fills the section behind its words. Busy pictures read best with a stronger overlay."
                onChange={(v) => setStyle((s) => (v ? { ...s, bgImage: { ...v, alt: "" } } : { ...s, bgImage: undefined, overlay: undefined }))}
              />
              {st.bgImage && (
                <Segmented label="Darken the picture" value={st.overlay ?? "medium"} options={OVERLAYS.map((o) => ({ value: o, label: OVERLAY_LABEL[o] }))} onChange={(v) => setStyle((s) => ({ ...s, overlay: v ?? "medium" }))} />
              )}
            </Group>
            <Group title="Size and type">
              <Segmented label="Width" value={st.width} options={WIDTHS.map((w) => ({ value: w, label: WIDTH_LABEL[w] }))} inherit="As designed" onChange={(v) => setStyle((s) => ({ ...s, width: v }))} />
              {pro ? (
              <div className="space-y-1.5">
                <label htmlFor={`${tabsId}-hf`} className="text-[13px] font-medium text-text">
                  Heading font
                </label>
                <Select id={`${tabsId}-hf`} value={st.headingFont ?? ""} onChange={(e) => setStyle((s) => ({ ...s, headingFont: (e.target.value || undefined) as SectionStyle["headingFont"] }))}>
                  <option value="">The site&apos;s ({FONT_LABELS[doc.tokens.fonts.heading]})</option>
                  {FONT_KEYS.map((f) => (
                    <option key={f} value={f}>
                      {FONT_LABELS[f]}
                    </option>
                  ))}
                </Select>
              </div>
              ) : (
                <ProLock what="A section's own heading font." href={proHref} />
              )}
            </Group>
            <Group title="Per screen size">
              {!pro ? (
                <ProLock what="Spacing, alignment and heading size for each screen size." href={proHref} />
              ) : (
              <>
              <DevicePicker device={device} onChange={setDevice} />
              <p className="text-xs text-muted">{device === "desktop" ? "Desktop settings apply everywhere unless a tablet or phone setting is chosen." : `Only for the ${DEVICE_LABEL[device].toLowerCase()}. The canvas shows it.`}</p>
              <Segmented label="Space above" value={own.padTop} options={SPACES.map((s) => ({ value: s, label: SPACE_LABEL[s] }))} inherit={inherit ?? "As designed"} onChange={(v) => setStyle((s) => withResponsive(s, device, "padTop", v))} />
              <Segmented label="Space below" value={own.padBottom} options={SPACES.map((s) => ({ value: s, label: SPACE_LABEL[s] }))} inherit={inherit ?? "As designed"} onChange={(v) => setStyle((s) => withResponsive(s, device, "padBottom", v))} />
              <Segmented label="Text alignment" value={own.align} options={ALIGNS.map((a) => ({ value: a, label: ALIGN_LABEL[a] }))} inherit={inherit ?? "As designed"} onChange={(v) => setStyle((s) => withResponsive(s, device, "align", v))} />
              <Segmented label="Heading size" value={own.headingSize} options={HEADING_SIZES.map((h) => ({ value: h, label: HEADING_LABEL[h] }))} inherit={inherit ?? "As designed"} onChange={(v) => setStyle((s) => withResponsive(s, device, "headingSize", v))} />
              </>
              )}
            </Group>
          </>
        )}

        {tab === "advanced" && (
          <>
            <Group title="Visibility">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[13px] font-medium text-text">Show this section</span>
                <Switch size="sm" checked={!section.hidden} aria-label="Show this section" onChange={(on) => edit((d) => updateSection(d, section.id, (s) => ({ ...s, hidden: on ? undefined : true })))} />
              </div>
              <p className="text-xs text-muted">A hidden section stays in the draft, faded on the canvas, and visitors don&apos;t see it.</p>
            </Group>
            <Group title="Responsive: hide on">
              {!pro && <ProLock what="Hiding a section on a phone or tablet only." href={proHref} />}
              {pro && DEVICES.map((d) => {
                const I = DEVICE_ICON[d];
                const on = (section.hideOn ?? []).includes(d);
                return (
                  <label key={d} className="flex min-h-8 cursor-pointer items-center gap-2 text-[13px]">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() =>
                        edit((doc2) =>
                          updateSection(doc2, section.id, (s) => {
                            const list = on ? (s.hideOn ?? []).filter((x) => x !== d) : [...(s.hideOn ?? []), d];
                            return { ...s, hideOn: list.length ? list : undefined };
                          }),
                        )
                      }
                      className="h-4 w-4 accent-[var(--color-brand)]"
                    />
                    <I className="h-4 w-4 text-muted" aria-hidden="true" /> {DEVICE_LABEL[d]}
                  </label>
                );
              })}
              <p className="text-xs text-muted">For a section that suits one screen only. Switch the canvas to that screen to see it go.</p>
            </Group>
            <Group title="Anchor">
              <p className="text-[13px] text-text">
                A button can jump here with <code className="rounded bg-surface-sunken px-1 py-0.5 text-xs">#{section.id}</code>.
              </p>
            </Group>
          </>
        )}
      </div>
    </div>
  );
}

// ─── The site ────────────────────────────────────────────────────────────────────────────────────────────

const RADIUS = [
  { value: "none", label: "Square" },
  { value: "soft", label: "Soft" },
  { value: "round", label: "Round" },
] as const;
const BUTTONS = [
  { value: "solid", label: "Filled" },
  { value: "outline", label: "Outlined" },
  { value: "pill", label: "Pill" },
] as const;
const SCALE = [
  { value: "s", label: "Smaller" },
  { value: "m", label: "As designed" },
  { value: "l", label: "Larger" },
] as const;

export function SitePanel({ doc, data, selection, edit }: { doc: SiteDoc; data: SiteData; selection: Selection; edit: Edit }) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const t = doc.tokens;
  const setTokens = (patch: Partial<Tokens>, key?: string) => edit((d) => ({ ...d, tokens: { ...d.tokens, ...patch } }), key);
  const setColor = (k: (typeof COLOR_KEYS)[number], v: string) => edit((d) => ({ ...d, tokens: { ...d.tokens, colors: { ...d.tokens.colors, [k]: v } } }), `color:${k}`);
  const header = doc.chrome.header;
  const footer = doc.chrome.footer;
  const setHeader = (patch: Partial<SiteDoc["chrome"]["header"]>, key?: string) => edit((d) => ({ ...d, chrome: { ...d.chrome, header: { ...d.chrome.header, ...patch } } }), key);
  const setFooter = (patch: Partial<SiteDoc["chrome"]["footer"]>, key?: string) => edit((d) => ({ ...d, chrome: { ...d.chrome, footer: { ...d.chrome.footer, ...patch } } }), key);
  const env: FieldEnv = { doc, data, openItem: null };

  useEffect(() => {
    const want = selection.field ?? (selection.chrome ? `chrome.${selection.chrome}` : null);
    if (!want || !panel.current) return;
    const box = panel.current.querySelector<HTMLElement>(`[data-edit-field="${want}"]`) ?? panel.current.querySelector<HTMLElement>(`[data-edit-field="chrome.${selection.chrome}"]`);
    if (!box) return;
    box.scrollIntoView({ block: "nearest" });
    box.querySelector<HTMLElement>("input:not([type=color]), textarea, select")?.focus({ preventScroll: true });
  }, [selection.field, selection.chrome]);

  return (
    <div ref={panel} className="min-h-0 flex-1 overflow-y-auto">
      <div className="border-b border-line px-4 py-3">
        <p className="text-xs text-muted">Global colours, fonts and shapes, set once for every page, and the header and footer every page shares. A section&apos;s own style can still differ.</p>
      </div>
      <Group title="Name, logo and icon">
        <div data-edit-field="name" className="space-y-1.5">
          <label htmlFor={`${id}-name`} className="text-[13px] font-medium text-text">
            Business name
          </label>
          <Input id={`${id}-name`} value={doc.name} maxLength={120} onChange={(e) => edit((d) => ({ ...d, name: e.target.value }), "name")} />
        </div>
        <PicturePicker
          label="Logo"
          value={header.logo ?? null}
          path="chrome.header.logo"
          drawings={false}
          describe={false}
          crop={false}
          help="Shown in the header instead of the drawn mark. A PNG with a see-through background looks best."
          onChange={(v) => setHeader({ logo: v ? { ...v, alt: "" } : null })}
        />
        {header.logo && (
          <>
            <Segmented label="Logo size" value={header.logoSize ?? "m"} options={LOGO_SIZES.map((v) => ({ value: v, label: LOGO_SIZE_LABEL[v] }))} onChange={(v) => setHeader({ logoSize: v ?? "m" })} />
            <div className="flex items-center justify-between gap-3">
              <span className="text-[13px] font-medium text-text">Name beside the logo</span>
              <Switch size="sm" checked={header.showName !== false} aria-label="Show the business name beside the logo" onChange={(v) => setHeader({ showName: v })} />
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-[13px] font-medium text-text">Logo in the footer too</span>
              <Switch size="sm" checked={footer.showLogo === true} aria-label="Show the logo in the footer" onChange={(v) => setFooter({ showLogo: v })} />
            </div>
          </>
        )}
        <PicturePicker
          label="Site icon"
          value={doc.icon ?? null}
          path="icon"
          drawings={false}
          address={false}
          describe={false}
          crop={false}
          help="The small picture in browser tabs and on phones' home screens. Square, at least 512 × 512 pixels."
          onChange={(v) => edit((d) => ({ ...d, icon: v?.media ? { media: v.media, alt: "" } : null }))}
        />
      </Group>
      <Group title="Colours">
        {COLOR_KEYS.map((k) => (
          <ColorInput key={k} label={COLOR_LABELS[k]} value={t.colors[k]} onChange={(v) => setColor(k, v)} />
        ))}
        <ContrastNote fg={t.colors.text} bg={t.colors.bg} what="Text on the page background" />
        <ContrastNote fg={t.colors.muted} bg={t.colors.bg} what="Quiet text on the page background" />
        <ContrastNote fg={t.colors.onAccent} bg={t.colors.accent} what="Button text on the brand colour" />
      </Group>
      <Group title="Fonts">
        {(["heading", "body"] as const).map((k) => (
          <div key={k} className="space-y-1.5">
            <label htmlFor={`${id}-${k}`} className="text-[13px] font-medium text-text">
              {k === "heading" ? "Headings" : "Text"}
            </label>
            <Select id={`${id}-${k}`} value={t.fonts[k]} onChange={(e) => setTokens({ fonts: { ...t.fonts, [k]: e.target.value as Tokens["fonts"]["heading"] } })}>
              {FONT_KEYS.map((f) => (
                <option key={f} value={f}>
                  {FONT_LABELS[f]}
                </option>
              ))}
            </Select>
          </div>
        ))}
        <Segmented label="Heading sizes" value={t.scale} options={SCALE} onChange={(v) => setTokens({ scale: v ?? "m" })} />
        <Segmented
          label="Small labels"
          value={t.eyebrowCase}
          options={[
            { value: "upper", label: "CAPITALS" },
            { value: "normal", label: "As written" },
          ]}
          onChange={(v) => setTokens({ eyebrowCase: v ?? "upper" })}
        />
      </Group>
      <Group title="Shape">
        <Segmented label="Corners" value={t.radius} options={RADIUS} onChange={(v) => setTokens({ radius: v ?? "soft" })} />
        <Segmented label="Buttons" value={t.buttons} options={BUTTONS} onChange={(v) => setTokens({ buttons: v ?? "solid" })} />
      </Group>
      <div data-edit-field="chrome.header">
        <Group title="Header">
          <Segmented
            label="Header style"
            value={header.style}
            options={[
              { value: "editorial", label: "Centred name" },
              { value: "clinic", label: "Name and button" },
              { value: "bakery", label: "Name, menu chips" },
            ]}
            onChange={(v) => setHeader({ style: v ?? header.style })}
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-[13px] font-medium text-text">Stays on screen while scrolling</span>
            <Switch size="sm" checked={header.sticky} aria-label="Header stays on screen while scrolling" onChange={(v) => setHeader({ sticky: v })} />
          </div>
          <div data-edit-field="chrome.header.announcement" className="space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor={`${id}-ann`} className="text-[13px] font-medium text-text">
                Announcement bar
              </label>
              <Switch size="sm" checked={header.showAnnouncement} aria-label="Show the announcement bar" onChange={(v) => setHeader({ showAnnouncement: v })} />
            </div>
            <Input id={`${id}-ann`} value={header.announcement} maxLength={140} onChange={(e) => setHeader({ announcement: e.target.value }, "ann")} />
          </div>
          <Field def={{ key: "action", label: "Header button", kind: "action" }} value={header.action} path="chrome.header.action" env={env} onChange={(v, key) => setHeader({ action: (v as SiteDoc["chrome"]["header"]["action"]) ?? null }, key)} />
        </Group>
      </div>
      <div data-edit-field="chrome.footer">
        <Group title="Footer">
          <Field def={{ key: "blurb", label: "A line about the business", kind: "text", max: 300, multiline: true }} value={footer.blurb} path="chrome.footer.blurb" env={env} onChange={(v, key) => setFooter({ blurb: String(v ?? "") }, key)} />
          <Field def={{ key: "note", label: "Small print", kind: "text", max: 200 }} value={footer.note} path="chrome.footer.note" env={env} onChange={(v, key) => setFooter({ note: String(v ?? "") }, key)} />
          <div className="flex items-center justify-between gap-3">
            <span className="text-[13px] font-medium text-text">Show opening hours</span>
            <Switch size="sm" checked={footer.showHours} aria-label="Show opening hours in the footer" onChange={(v) => setFooter({ showHours: v })} />
          </div>
        </Group>
      </div>
    </div>
  );
}
