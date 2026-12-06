"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronRight, ClipboardCopy, ClipboardPaste, Monitor, Plus, Smartphone, Tablet, Trash2 } from "lucide-react";
import { uploadSiteFont } from "@/actions/site-fonts";
import { saveSiteSection } from "@/actions/site-saved-sections";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { pastedStyle, readCopiedStyle, STYLE_CLIPBOARD_KEY } from "@/lib/sites/studio/style-clipboard";
import type { SiteData } from "@/lib/sites/studio/data";
import { updateSection } from "@/lib/sites/studio/ops";
import {
  ALIGNS,
  CARD_SHADOWS,
  colourValue,
  CUSTOM_FONT_IDS,
  CUSTOM_FONT_WEIGHTS,
  MAX_BG_SLIDES,
  MAX_PALETTE,
  PALETTE_IDS,
  STICKY,
  type CustomFont,
  type PaletteColour,
  COLOR_KEYS,
  COLOR_LABELS,
  DEVICES,
  FONT_KEYS,
  FONT_LABELS,
  GRADIENTS,
  HEADING_SIZES,
  LOGO_SIZES,
  MAX_FOOTER_SOCIAL,
  MAX_POPUPS,
  MOTIONS,
  OVERLAYS,
  POPUP_DELAYS,
  SHAPES,
  SOCIAL_LABELS,
  SOCIAL_NETWORKS,
  SPACES,
  TONES,
  WIDTHS,
  COOKIE_TEXT,
  NOT_FOUND_DEFAULT,
  newId,
  sectionDef,
  sectionTitle,
  type FieldDef,
  type Popup,
  type Device,
  type ResponsiveStyle,
  type Section,
  type SectionStyle,
  type SiteDoc,
  type Tokens,
} from "@/lib/sites/studio/schema";
import { Field, PicturePicker, type FieldEnv } from "@/components/sites/studio/editor/fields";
import { DEVICE_LABEL, type Selection } from "@/components/sites/studio/editor/state";
import { offers } from "@/lib/sites/studio/features";
import { SAVED_SECTIONS_CHANGED } from "@/components/sites/studio/editor/navigator";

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
const GRADIENT_LABEL: Record<(typeof GRADIENTS)[number], string> = { down: "Down", across: "Across", corner: "Corner to corner" };
const SHAPE_LABEL: Record<(typeof SHAPES)[number], string> = { wave: "Wave", curve: "Curve", slant: "Slant", triangle: "Point", zigzag: "Zigzag", mountains: "Peaks" };
const MOTION_LABEL: Record<(typeof MOTIONS)[number], string> = { fade: "Fade in", rise: "Rise", zoom: "Zoom in", left: "From the left", right: "From the right" };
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

/**
 * A colour: picked, typed as hex, or (for a section's own colours) one of the site's own colours, which keeps pointing
 * at it (`@c3`) so changing it in Site design changes it here too.
 */
function ColorInput({ label, value, onChange, onClear, path, palette }: { label: string; value: string | undefined; onChange: (v: string) => void; onClear?: () => void; path?: string; palette?: readonly PaletteColour[] }) {
  const id = useId();
  const linked = value?.startsWith("@") ? palette?.find((c) => `@${c.id}` === value) : undefined;
  const hex = linked?.hex ?? (value?.startsWith("@") ? undefined : value);
  const [text, setText] = useState(hex ?? "");
  const [seen, setSeen] = useState(hex);
  if (hex !== seen) {
    setSeen(hex);
    setText(hex ?? "");
  }
  return (
    <div data-edit-field={path} className="space-y-1.5">
      <div className="flex items-center gap-2">
        <input type="color" aria-label={`${label}: pick`} value={hex ?? "#ffffff"} onChange={(e) => onChange(e.target.value)} className="h-8 w-9 shrink-0 cursor-pointer rounded border border-line-strong bg-surface p-0.5" />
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
      {palette && palette.length > 0 && (
        <div role="group" aria-label={`${label}: your colours`} className="flex flex-wrap gap-1.5 pl-11">
          {palette.map((c) => {
            const on = value === `@${c.id}`;
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                aria-label={`${c.name} (${c.hex})`}
                title={c.name}
                onClick={() => onChange(`@${c.id}`)}
                className={`h-6 w-6 rounded-full border border-black/15 ${on ? "ring-2 ring-brand ring-offset-1" : "hover:scale-110"}`}
                style={{ background: c.hex }}
              />
            );
          })}
          {linked && <span className="self-center text-xs text-muted">{linked.name}: changes with Site design</span>}
        </div>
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

export function SectionPanel({ section, doc, data, device, setDevice, selection, edit, pro, proHref, off = [] }: { section: Section; doc: SiteDoc; data: SiteData; device: Device; setDevice: (d: Device) => void; selection: Selection; edit: Edit; /** Pro's controls are open (src/lib/sites/studio/editions.ts). */ pro: boolean; proHref: string; /** What Website › Features switched off (src/lib/sites/studio/features.ts). */ off?: readonly string[] }) {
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
  // The site's own colours, offered for a section's own (unless switched off and not used here).
  const usesPalette = [st.bg, st.fg, st.bg2].some((v) => v?.startsWith("@"));
  const palette = offers(off, "palette", usesPalette) ? doc.tokens.palette : undefined;
  const ownBg = colourValue(doc.tokens, st.bg) ?? undefined;
  const ownFg = colourValue(doc.tokens, st.fg) ?? undefined;
  const [saveName, setSaveName] = useState("");
  const [saving, setSaving] = useState(false);

  /** Keeps this section's style on the device, to paste onto another section, on any page or website. */
  function copyStyle() {
    try {
      window.localStorage.setItem(STYLE_CLIPBOARD_KEY, JSON.stringify({ type: section.type, style: section.style }));
      toast.success("Style copied. Select another section and paste it.");
    } catch {
      toast.error("This browser won't keep the style. Check that it allows websites to store data.");
    }
  }
  function pasteStyle() {
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(STYLE_CLIPBOARD_KEY);
    } catch {
      raw = null;
    }
    const copied = readCopiedStyle(raw);
    if (!copied) return toast.info("Copy a section's style first.");
    const out = pastedStyle(copied, section, { pro, off });
    setStyle(() => out.style);
    if (out.left.length) toast.info(`Style pasted, without ${out.left.join(", ")}.`);
    else toast.success("Style pasted.");
  }
  async function saveToReuse() {
    setSaving(true);
    const r = await saveSiteSection(section, saveName);
    setSaving(false);
    if (!r.ok) return toast.error(r.error);
    setSaveName("");
    window.dispatchEvent(new Event(SAVED_SECTIONS_CHANGED));
    toast.success(`Saved as “${r.data.name}”. It's in the library under Saved, on all your websites.`);
  }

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
            <div className="flex gap-2 border-b border-line px-4 py-3">
              <Button size="sm" variant="secondary" onClick={copyStyle} className="flex-1 gap-1.5">
                <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" /> Copy style
              </Button>
              <Button size="sm" variant="secondary" onClick={pasteStyle} className="flex-1 gap-1.5">
                <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" /> Paste style
              </Button>
            </div>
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
                  <ColorInput label="Own background" value={st.bg} palette={palette} onChange={(v) => setStyle((s) => ({ ...s, bg: v }))} onClear={() => setStyle((s) => ({ ...s, bg: undefined }))} />
                  <ColorInput label="Own text colour" value={st.fg} palette={palette} onChange={(v) => setStyle((s) => ({ ...s, fg: v }))} onClear={() => setStyle((s) => ({ ...s, fg: undefined }))} />
                </>
              ) : (
                <ProLock what="A section's own background and text colours." href={proHref} />
              )}
              {(ownBg || ownFg) && <ContrastNote fg={ownFg ?? (st.tone === "inverse" || st.tone === "accent" ? doc.tokens.colors.bg : doc.tokens.colors.text)} bg={ownBg ?? tones[st.tone ?? "base"]} what="Text on this background" />}
              {offers(off, "gradient", !!st.bg2) &&
                (pro ? (
                  <>
                    <ColorInput label="Fade to a second colour" value={st.bg2} palette={palette} onChange={(v) => setStyle((s) => ({ ...s, bg2: v }))} onClear={() => setStyle((s) => ({ ...s, bg2: undefined, gradient: undefined }))} />
                    {st.bg2 && <Segmented label="Fades" value={st.gradient ?? "down"} options={GRADIENTS.map((g) => ({ value: g, label: GRADIENT_LABEL[g] }))} onChange={(v) => setStyle((s) => ({ ...s, gradient: v === "down" ? undefined : v }))} />}
                  </>
                ) : (
                  <ProLock what="A background fading from one colour to another." href={proHref} />
                ))}
              {offers(off, "bgPicture", !!st.bgImage) && (
              <PicturePicker
                label="Background picture"
                value={st.bgImage ?? null}
                path={`${section.id}.style.bgImage`}
                describe={false}
                help="Fills the section behind its words. Busy pictures read best with a stronger overlay."
                onChange={(v) => setStyle((s) => (v ? { ...s, bgImage: { ...v, alt: "" } } : { ...s, bgImage: undefined, overlay: s.bgVideo ? s.overlay : undefined, parallax: undefined, bgSlides: undefined }))}
              />
              )}
              {st.bgImage && offers(off, "bgSlides", !!st.bgSlides?.length) && (
                <div className="space-y-2 rounded-md border border-line p-2.5">
                  <p className="text-[13px] font-medium text-text">
                    Slideshow <span className="font-normal text-muted">({(st.bgSlides ?? []).length}/{MAX_BG_SLIDES} more pictures)</span>
                  </p>
                  {(st.bgSlides ?? []).map((img, i) => (
                    <PicturePicker
                      key={`${i}-${img.media ?? img.src ?? img.art}`}
                      label={`Picture ${i + 2}`}
                      value={img}
                      path={`${section.id}.style.bgSlides.${i}`}
                      describe={false}
                      onChange={(v) => setStyle((s) => {
                        const list = [...(s.bgSlides ?? [])];
                        if (v) list[i] = { ...v, alt: "" };
                        else list.splice(i, 1);
                        return { ...s, bgSlides: list.length ? list : undefined };
                      })}
                    />
                  ))}
                  {(st.bgSlides ?? []).length < MAX_BG_SLIDES && (
                    <PicturePicker
                      key={`add-${(st.bgSlides ?? []).length}`}
                      label="Add a picture"
                      value={null}
                      path={`${section.id}.style.bgSlides.new`}
                      describe={false}
                      onChange={(v) => v && setStyle((s) => ({ ...s, bgSlides: [...(s.bgSlides ?? []), { ...v, alt: "" }] }))}
                    />
                  )}
                  <p className="text-xs text-muted">The pictures take turns behind the words, a few seconds each, on the site and in the preview. People who asked for less motion see the first one.</p>
                </div>
              )}
              {offers(off, "bgVideo", !!st.bgVideo) && (
                <div className="space-y-1.5">
                  <label htmlFor={`${tabsId}-bgv`} className="text-[13px] font-medium text-text">
                    Background video
                  </label>
                  <Input id={`${tabsId}-bgv`} value={st.bgVideo ?? ""} maxLength={300} placeholder="https://www.youtube.com/watch?v=…" onChange={(e) => setStyle((s) => ({ ...s, bgVideo: e.target.value || undefined }))} />
                  <p className="text-xs text-muted">A YouTube or Vimeo address. It plays silently behind the words from a tablet up; phones, and people who asked for less motion, see the background picture instead.</p>
                </div>
              )}
              {(st.bgImage || st.bgVideo) && (
                <Segmented label="Darken the background" value={st.overlay ?? "medium"} options={OVERLAYS.map((o) => ({ value: o, label: OVERLAY_LABEL[o] }))} onChange={(v) => setStyle((s) => ({ ...s, overlay: v ?? "medium" }))} />
              )}
              {st.bgImage && offers(off, "parallax", !!st.parallax) && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13px] font-medium text-text">Picture scrolls slower than the page</span>
                  <Switch size="sm" checked={st.parallax === true} aria-label="Background picture scrolls slower than the page" onChange={(v) => setStyle((s) => ({ ...s, parallax: v ? true : undefined }))} />
                </div>
              )}
            </Group>
            {(offers(off, "shapes", !!(st.shapeTop || st.shapeBottom)) || offers(off, "motion", !!st.motion) || offers(off, "sticky", !!st.sticky)) && (
              <Group title="Effects">
                {offers(off, "shapes", !!(st.shapeTop || st.shapeBottom)) && (
                  <>
                    {(["shapeTop", "shapeBottom"] as const).map((k) => (
                      <div key={k} className="space-y-1.5">
                        <label htmlFor={`${tabsId}-${k}`} className="text-[13px] font-medium text-text">
                          {k === "shapeTop" ? "Shape along the top" : "Shape along the bottom"}
                        </label>
                        <Select id={`${tabsId}-${k}`} value={st[k] ?? ""} onChange={(e) => setStyle((s) => ({ ...s, [k]: (e.target.value || undefined) as SectionStyle["shapeTop"] }))}>
                          <option value="">None</option>
                          {SHAPES.map((sh) => (
                            <option key={sh} value={sh}>
                              {SHAPE_LABEL[sh]}
                            </option>
                          ))}
                        </Select>
                      </div>
                    ))}
                    {(st.shapeTop || st.shapeBottom) && (
                      <Segmented label="Shape colour" value={st.shapeTone ?? "base"} options={TONES.map((t) => ({ value: t, label: TONE_LABEL[t] }))} onChange={(v) => setStyle((s) => ({ ...s, shapeTone: v === "base" ? undefined : v }))} />
                    )}
                    {(st.shapeTop || st.shapeBottom) && <p className="text-xs text-muted">Pick the colour of the section next to it, so the shape runs into it.</p>}
                  </>
                )}
                {offers(off, "motion", !!st.motion) && (
                  <div className="space-y-1.5">
                    <label htmlFor={`${tabsId}-motion`} className="text-[13px] font-medium text-text">
                      Coming into view
                    </label>
                    <Select id={`${tabsId}-motion`} value={st.motion ?? ""} onChange={(e) => setStyle((s) => ({ ...s, motion: (e.target.value || undefined) as SectionStyle["motion"] }))}>
                      <option value="">No animation</option>
                      {MOTIONS.map((m) => (
                        <option key={m} value={m}>
                          {MOTION_LABEL[m]}
                        </option>
                      ))}
                    </Select>
                    <p className="text-xs text-muted">Plays once as visitors scroll to it, in the preview and on the site, never for people who asked for less motion. The editor keeps it still.</p>
                  </div>
                )}
                {offers(off, "sticky", !!st.sticky) && (
                  <div className="space-y-1.5">
                    <label htmlFor={`${tabsId}-sticky`} className="text-[13px] font-medium text-text">
                      While the page scrolls
                    </label>
                    <Select id={`${tabsId}-sticky`} value={st.sticky ?? ""} onChange={(e) => setStyle((s) => ({ ...s, sticky: (e.target.value || undefined) as SectionStyle["sticky"] }))}>
                      <option value="">It scrolls with the page</option>
                      {STICKY.map((v) => (
                        <option key={v} value={v}>
                          {v === "top" ? "It stays at the top" : "It stays at the bottom"}
                        </option>
                      ))}
                    </Select>
                    <p className="text-xs text-muted">For a short section: a notice, a row of buttons. From a tablet up; on phones it scrolls with the page. The editor keeps it in place.</p>
                  </div>
                )}
              </Group>
            )}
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
            <Group title="Save to reuse">
              <div className="space-y-1.5">
                <label htmlFor={`${tabsId}-save`} className="text-[13px] font-medium text-text">
                  Name
                </label>
                <Input id={`${tabsId}-save`} value={saveName} maxLength={80} placeholder={sectionTitle(section)} onChange={(e) => setSaveName(e.target.value)} />
              </div>
              <Button size="sm" variant="secondary" disabled={saving} onClick={() => void saveToReuse()}>
                {saving ? "Saving…" : "Save this section"}
              </Button>
              <p className="text-xs text-muted">Keeps a copy, words, pictures and style, in the library under Saved, to add on any page of any of your websites. Changing this one later doesn&apos;t change the copy.</p>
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

/** Site design › Colours › Your own colours: up to eight, named, each kept in its slot so sections pointing at it follow. */
function OwnColours({ palette, onChange }: { palette: readonly PaletteColour[]; onChange: (p: PaletteColour[]) => void }) {
  const id = useId();
  const free = PALETTE_IDS.find((x) => !palette.some((c) => c.id === x));
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <p className="text-[13px] font-medium text-text">
        Your own colours <span className="font-normal text-muted">({palette.length}/{MAX_PALETTE})</span>
      </p>
      {palette.map((c, i) => (
        <div key={c.id} className="space-y-1.5 rounded-md border border-line p-2">
          <div className="flex items-center gap-2">
            <label htmlFor={`${id}-${c.id}`} className="sr-only">
              Name of colour {i + 1}
            </label>
            <Input id={`${id}-${c.id}`} value={c.name} maxLength={40} className="!h-8 text-[13px]" onChange={(e) => onChange(palette.map((x) => (x.id === c.id ? { ...x, name: e.target.value } : x)))} />
            <button type="button" aria-label={`Take away ${c.name}`} onClick={() => onChange(palette.filter((x) => x.id !== c.id))} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-muted hover:bg-surface-sunken hover:text-danger">
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <ColorInput label="Colour" value={c.hex} onChange={(v) => onChange(palette.map((x) => (x.id === c.id ? { ...x, hex: v } : x)))} />
        </div>
      ))}
      {free && (
        <Button size="sm" variant="secondary" className="gap-1.5" onClick={() => onChange([...palette, { id: free, name: `Colour ${palette.length + 1}`, hex: "#3b6e5a" }])}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a colour
        </Button>
      )}
      <p className="text-xs text-muted">Offered for a section&apos;s own colours. Change one here and every section using it changes. Taken away, those sections go back to their background&apos;s colours.</p>
    </div>
  );
}

/** Site design › Fonts › Your fonts: uploaded font files, at most four, with a name and a weight each. */
function OwnFonts({ fonts, onChange }: { fonts: readonly CustomFont[]; onChange: (f: CustomFont[]) => void }) {
  const id = useId();
  const [licensed, setLicensed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const free = CUSTOM_FONT_IDS.find((x) => !fonts.some((f) => f.id === x));
  async function send(file: File) {
    if (!free) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set("file", file);
    form.set("licensed", licensed ? "yes" : "no");
    const r = await uploadSiteFont(form);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    if (fonts.some((f) => f.media === r.data.row.id)) return setError("That font is here already.");
    onChange([...fonts, { id: free, name: r.data.row.name, media: r.data.row.id, weight: /bold/i.test(r.data.row.name) ? "700" : "400" }]);
    toast.success(`${r.data.row.name} added. Choose it for headings or text above.`);
  }
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <p className="text-[13px] font-medium text-text">
        Your fonts <span className="font-normal text-muted">({fonts.length}/{CUSTOM_FONT_IDS.length})</span>
      </p>
      {fonts.map((f, i) => (
        <div key={f.id} className="space-y-2 rounded-md border border-line p-2.5">
          <div className="flex items-center gap-2">
            <label htmlFor={`${id}-${f.id}`} className="sr-only">
              Name of font {i + 1}
            </label>
            <Input id={`${id}-${f.id}`} value={f.name} maxLength={60} className="!h-8 min-w-0 flex-1 text-[13px]" onChange={(e) => onChange(fonts.map((x) => (x.id === f.id ? { ...x, name: e.target.value } : x)))} />
            <button type="button" aria-label={`Take away ${f.name}`} onClick={() => onChange(fonts.filter((x) => x.id !== f.id))} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-muted hover:bg-surface-sunken hover:text-danger">
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor={`${id}-${f.id}-w`} className="flex-1 text-xs text-muted">
              Its weight
            </label>
            <Select id={`${id}-${f.id}-w`} value={f.weight} className="!h-8 w-32 text-xs" onChange={(e) => onChange(fonts.map((x) => (x.id === f.id ? { ...x, weight: e.target.value as CustomFont["weight"] } : x)))}>
              {CUSTOM_FONT_WEIGHTS.map((w) => (
                <option key={w} value={w}>
                  {w === "400" ? "Regular" : w === "500" ? "Medium" : w === "600" ? "Semibold" : "Bold"}
                </option>
              ))}
            </Select>
          </div>
        </div>
      ))}
      {free && (
        <div className="space-y-2 rounded-md border border-dashed border-line-strong p-2.5">
          <label className="flex items-start gap-2 text-xs text-text">
            <input type="checkbox" checked={licensed} onChange={(e) => setLicensed(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-brand)]" />
            The business may use this font on its website: its licence allows web use.
          </label>
          <input
            ref={input}
            type="file"
            aria-label="Font file"
            accept=".woff2,.woff,.ttf,.otf"
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void send(file);
            }}
          />
          <Button size="sm" variant="secondary" disabled={!licensed || busy} onClick={() => input.current?.click()}>
            {busy ? "Uploading…" : "Upload a font"}
          </Button>
          <p className="text-xs text-muted">WOFF2 is best; WOFF, TrueType and OpenType work too, up to 2 MB. One file is one weight: upload the bold too if headings use it.</p>
          {error && (
            <p role="alert" className="text-xs text-danger">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function SitePanel({ doc, data, selection, edit, off = [] }: { doc: SiteDoc; data: SiteData; selection: Selection; edit: Edit; /** What Website › Features switched off. */ off?: readonly string[] }) {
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
        {offers(off, "palette", !!t.palette?.length) && <OwnColours palette={t.palette ?? []} onChange={(palette) => setTokens({ palette: palette.length ? palette : undefined }, "palette")} />}
      </Group>
      <Group title="Fonts">
        {(["heading", "body"] as const).map((k) => (
          <div key={k} className="space-y-1.5">
            <label htmlFor={`${id}-${k}`} className="text-[13px] font-medium text-text">
              {k === "heading" ? "Headings" : "Text"}
            </label>
            <Select
              id={`${id}-${k}`}
              value={t.fonts[k === "heading" ? "headingOwn" : "bodyOwn"] ? `own:${t.fonts[k === "heading" ? "headingOwn" : "bodyOwn"]}` : t.fonts[k]}
              onChange={(e) => {
                const v = e.target.value;
                const ownKey = k === "heading" ? "headingOwn" : "bodyOwn";
                const next = { ...t.fonts };
                if (v.startsWith("own:")) next[ownKey] = v.slice(4) as CustomFont["id"];
                else {
                  delete next[ownKey];
                  next[k] = v as Tokens["fonts"]["heading"];
                }
                setTokens({ fonts: next });
              }}
            >
              {(t.customFonts ?? []).length > 0 && (
                <optgroup label="Your fonts">
                  {(t.customFonts ?? []).map((f) => (
                    <option key={f.id} value={`own:${f.id}`}>
                      {f.name}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Deskzo's fonts">
                {FONT_KEYS.map((f) => (
                  <option key={f} value={f}>
                    {FONT_LABELS[f]}
                  </option>
                ))}
              </optgroup>
            </Select>
            {t.fonts[k === "heading" ? "headingOwn" : "bodyOwn"] && <p className="text-xs text-muted">While it loads, and if it can&apos;t, {FONT_LABELS[t.fonts[k]]} stands in.</p>}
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
        {offers(off, "customFonts", !!t.customFonts?.length) && (
          <OwnFonts
            fonts={t.customFonts ?? []}
            onChange={(fonts) =>
              edit((d) => {
                const kept = new Set(fonts.map((f) => f.id));
                const f2 = { ...d.tokens.fonts };
                if (f2.headingOwn && !kept.has(f2.headingOwn)) delete f2.headingOwn;
                if (f2.bodyOwn && !kept.has(f2.bodyOwn)) delete f2.bodyOwn;
                return { ...d, tokens: { ...d.tokens, fonts: f2, customFonts: fonts.length ? fonts : undefined } };
              }, "customFonts")
            }
          />
        )}
      </Group>
      <Group title="Shape">
        <Segmented label="Corners" value={t.radius} options={RADIUS} onChange={(v) => setTokens({ radius: v ?? "soft" })} />
        <Segmented label="Buttons" value={t.buttons} options={BUTTONS} onChange={(v) => setTokens({ buttons: v ?? "solid" })} />
        {offers(off, "cardStyle", !!(t.cardBorder || t.cardShadow)) && (
          <>
            <div className="flex items-center justify-between gap-3">
              <span className="text-[13px] font-medium text-text">A line around cards</span>
              <Switch size="sm" checked={t.cardBorder === true} aria-label="Draw a line around cards" onChange={(v) => setTokens({ cardBorder: v ? true : undefined })} />
            </div>
            <Segmented
              label="Card shadow"
              value={t.cardShadow ?? "none"}
              options={[{ value: "none", label: "None" }, ...CARD_SHADOWS.map((v) => ({ value: v, label: v === "soft" ? "Soft" : "Lifted" }))]}
              onChange={(v) => setTokens({ cardShadow: !v || v === "none" ? undefined : v })}
            />
            <p className="text-xs text-muted">Cards are the boxes testimonials, prices, notices and the like sit in.</p>
          </>
        )}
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
          {offers(off, "footerSocial", (footer.social ?? []).length > 0) && (
            <Field def={SOCIAL_FIELD} value={footer.social ?? []} path="chrome.footer.social" env={env} onChange={(v, key) => setFooter({ social: (Array.isArray(v) ? v : []) as NonNullable<SiteDoc["chrome"]["footer"]["social"]> }, key)} />
          )}
        </Group>
      </div>
      {offers(off, "chatButton", !!doc.chrome.chat) && <ChatGroup doc={doc} edit={edit} />}
      {offers(off, "popups", (doc.popups ?? []).length > 0) && (
        <div data-edit-field="popups">
          <Group title="Popups" closed={!doc.popups?.length}>
            <p className="text-xs text-muted">Boxes that open over the page. They open in the preview every time, to be checked; visitors see each as often as you choose.</p>
            <Field def={popupField(doc)} value={doc.popups ?? []} path="popups" env={env} onChange={(v, key) => edit((d) => ({ ...d, popups: withIds(Array.isArray(v) ? v : []) }), key)} />
          </Group>
        </div>
      )}
      {offers(off, "cookieNotice", !!doc.cookies) && (
        <div data-edit-field="cookies">
          <Group title="Cookie notice" closed={!doc.cookies}>
            <div className="flex items-center justify-between gap-3">
              <span className="text-[13px] font-medium text-text">Show a cookie notice</span>
              <Switch size="sm" checked={!!doc.cookies} aria-label="Show a cookie notice" onChange={(v) => edit((d) => ({ ...d, cookies: v ? { text: "", policy: "" } : undefined }))} />
            </div>
            {doc.cookies && (
              <>
                <Field def={{ key: "text", label: "What it says", kind: "text", max: 300, multiline: true, help: `Left empty: “${COOKIE_TEXT}”` }} value={doc.cookies.text} path="cookies.text" env={env} onChange={(v, key) => edit((d) => ({ ...d, cookies: { ...(d.cookies ?? { text: "", policy: "" }), text: String(v ?? "") } }), key)} />
                <Field def={{ key: "policy", label: "Link to read more (optional)", kind: "text", max: 300, check: "href", help: "A page of this site, like /privacy, or a full address." }} value={doc.cookies.policy} path="cookies.policy" env={env} onChange={(v, key) => edit((d) => ({ ...d, cookies: { ...(d.cookies ?? { text: "", policy: "" }), policy: String(v ?? "") } }), key)} />
              </>
            )}
            <p className="text-xs text-muted">Deskzo websites set no tracking cookies. Show one if you add something that does, or if you&apos;d like visitors to know.</p>
          </Group>
        </div>
      )}
      {offers(off, "notFoundPage", !!doc.notFound) && (
        <div data-edit-field="notFound">
          <Group title="Page not found (404)" closed>
            <Field def={{ key: "heading", label: "Heading", kind: "text", max: 100, help: `Left empty: “${NOT_FOUND_DEFAULT.heading}”` }} value={doc.notFound?.heading ?? ""} path="notFound.heading" env={env} onChange={(v, key) => edit((d) => ({ ...d, notFound: tidyNotFound({ ...(d.notFound ?? { heading: "", text: "" }), heading: String(v ?? "") }) }), key)} />
            <Field def={{ key: "text", label: "Words", kind: "text", max: 300, multiline: true, help: `Left empty: “${NOT_FOUND_DEFAULT.text}”` }} value={doc.notFound?.text ?? ""} path="notFound.text" env={env} onChange={(v, key) => edit((d) => ({ ...d, notFound: tidyNotFound({ ...(d.notFound ?? { heading: "", text: "" }), text: String(v ?? "") }) }), key)} />
            <p className="text-xs text-muted">Shown with your header and footer, and a button to the front page. To see it, open the preview at an address the site doesn&apos;t have.</p>
          </Group>
        </div>
      )}
    </div>
  );
}

// ─── Site-wide extras (owner, 6 Dec 2026) ────────────────────────────────────────────────────────────────

const SOCIAL_FIELD: FieldDef = {
  key: "social",
  label: "Social links",
  kind: "list",
  itemLabel: "Link",
  maxItems: MAX_FOOTER_SOCIAL,
  fields: [
    { key: "network", label: "Where", kind: "select", options: SOCIAL_NETWORKS.map((n) => ({ value: n, label: SOCIAL_LABELS[n] })) },
    { key: "href", label: "Address", kind: "text", max: 300, check: "href", help: "The full address, like https://instagram.com/yourshop. Email: mailto:you@shop.in. Phone: tel:+919800000000." },
  ],
};

const DELAY_LABEL: Record<(typeof POPUP_DELAYS)[number], string> = { "0": "At once", "3": "3 seconds", "5": "5 seconds", "10": "10 seconds", "20": "20 seconds", "30": "30 seconds" };

/** A popup's fields; "Where" lists the site's own pages. The first option of each is what a new popup starts with. */
function popupField(doc: SiteDoc): FieldDef {
  return {
    key: "popups",
    label: "Popups",
    kind: "list",
    itemLabel: "Popup",
    maxItems: MAX_POPUPS,
    fields: [
      { key: "on", label: "Switched on", kind: "toggle" },
      { key: "heading", label: "Heading", kind: "text", max: 100 },
      { key: "text", label: "Words", kind: "text", max: 400, multiline: true },
      { key: "image", label: "Picture (optional)", kind: "image" },
      { key: "action", label: "Button (optional)", kind: "action" },
      {
        key: "when",
        label: "Opens",
        kind: "select",
        options: [
          { value: "delay", label: "After a few seconds" },
          { value: "scroll", label: "Half way down the page" },
          { value: "exit", label: "As they go to leave (phones: half way down)" },
        ],
      },
      { key: "delay", label: "After", kind: "select", options: (["5", "3", "10", "20", "30", "0"] as const).map((d) => ({ value: d, label: DELAY_LABEL[d] })) },
      {
        key: "where",
        label: "Shows on",
        kind: "select",
        options: [
          { value: "all", label: "Every page" },
          { value: "home", label: "The front page" },
          ...doc.pages.filter((p) => p.kind === "standard" && p.slug !== "home").map((p) => ({ value: p.id, label: p.title || p.slug })),
        ],
      },
      {
        key: "repeat",
        label: "How often",
        kind: "select",
        options: [
          { value: "once", label: "Once for each visitor" },
          { value: "visit", label: "Once a visit" },
          { value: "always", label: "On every page they open" },
        ],
      },
      {
        key: "look",
        label: "Looks like",
        kind: "select",
        options: [
          { value: "centre", label: "A box in the middle" },
          { value: "corner", label: "A card in the corner" },
          { value: "bar", label: "A bar along the bottom" },
        ],
      },
    ],
  };
}

/** A popup added in the list gets its id, and starts switched on (the list starts every switch off). */
function withIds(items: unknown[]): Popup[] {
  return items.map((it) => {
    const p = (it && typeof it === "object" ? it : {}) as Partial<Popup>;
    return p.id ? (p as Popup) : ({ ...p, id: newId("pop"), on: true } as Popup);
  });
}

const tidyNotFound = (n: { heading: string; text: string }) => (n.heading.trim() || n.text.trim() ? n : undefined);

/** The chat button: WhatsApp or a call, the number, and for WhatsApp the first message, written for the visitor. */
function ChatGroup({ doc, edit }: { doc: SiteDoc; edit: Edit }) {
  const id = useId();
  const chat = doc.chrome.chat;
  const setChat = (next: SiteDoc["chrome"]["chat"], key?: string) => edit((d) => ({ ...d, chrome: { ...d.chrome, chat: next } }), key);
  return (
    <div data-edit-field="chrome.chat">
      <Group title="WhatsApp or call button" closed={!chat}>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] font-medium text-text">Show the button</span>
          <Switch size="sm" checked={!!chat} aria-label="Show a WhatsApp or call button on every page" onChange={(v) => setChat(v ? { kind: "whatsapp", number: "", message: "" } : undefined)} />
        </div>
        {chat && (
          <>
            <Segmented
              label="It opens"
              value={chat.kind}
              options={[
                { value: "whatsapp", label: "WhatsApp" },
                { value: "call", label: "A call" },
              ]}
              onChange={(v) => setChat({ ...chat, kind: v ?? "whatsapp" })}
            />
            <div className="space-y-1.5">
              <label htmlFor={`${id}-num`} className="text-[13px] font-medium text-text">
                Phone number, with the country code
              </label>
              <Input id={`${id}-num`} type="tel" inputMode="tel" value={chat.number} maxLength={24} placeholder="+91 98000 00000" onChange={(e) => setChat({ ...chat, number: e.target.value }, "chat-number")} />
            </div>
            {chat.kind === "whatsapp" && (
              <div className="space-y-1.5">
                <label htmlFor={`${id}-msg`} className="text-[13px] font-medium text-text">
                  First message, written for the visitor (optional)
                </label>
                <Input id={`${id}-msg`} value={chat.message} maxLength={200} placeholder="Hello, I'd like to know…" onChange={(e) => setChat({ ...chat, message: e.target.value }, "chat-message")} />
              </div>
            )}
            <p className="text-xs text-muted">A round button in the bottom corner of every page.</p>
          </>
        )}
      </Group>
    </div>
  );
}
