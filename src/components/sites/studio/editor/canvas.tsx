"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowDown, ArrowUp, Copy, EyeOff, Eye, MessageSquare, PenLine, Trash2 } from "lucide-react";
import type { Product, SiteData } from "@/lib/sites/studio/data";
import type { SiteLive } from "@/lib/sites/block-modules";
import { sectionDef, type Device, type DocPage, type FieldDef, type SiteDoc } from "@/lib/sites/studio/schema";
import { StudioSite } from "@/components/sites/studio/site";
import { CANVAS_WIDTH, DEVICE_LABEL, NOTHING, type Selection } from "@/components/sites/studio/editor/state";
import { DRAG_TYPE } from "@/components/sites/studio/editor/navigator";

/**
 * The editor's canvas: the site drawn by the same renderer visitors get, at the chosen screen's width, shrunk to fit
 * when the window is narrower. A click selects instead of following a link: the section under it, and the heading,
 * picture or button clicked inside it, which the Content panel then opens. The header and footer select the site's
 * own settings. Nothing on the canvas is live — no bag opens, no form is sent.
 *
 * The selection's outline, its name tag (top left) and its toolbar (top right) sit over the site, not in it, so they
 * keep their size whatever the zoom and never change how the site lays out. A section dragged from the library shows
 * a line where it will land.
 */

/** The name of a clicked field, for its tag: "Heading", or "Questions 2" for the second item of a list. */
function fieldName(fields: readonly FieldDef[], path: string): string {
  const [key, index] = path.split(".");
  const def = fields.find((f) => f.key === key);
  if (!def) return "";
  if (def.kind === "list" && index !== undefined && /^d+$/.test(index)) return `${def.itemLabel} ${Number(index) + 1}`;
  return def.label;
}

type Rect = { top: number; left: number; width: number; height: number };

function rectIn(el: Element, frame: Element): Rect {
  const r = el.getBoundingClientRect();
  const f = frame.getBoundingClientRect();
  return { top: r.top - f.top, left: r.left - f.left, width: r.width, height: r.height };
}

const NONE: readonly string[] = [];
const NO_NOTES: Readonly<Record<string, number>> = {};

const cssEscape = (v: string) => (typeof CSS !== "undefined" && CSS.escape ? CSS.escape(v) : v.replace(/["\\]/g, "\\$&"));

export function Canvas({
  doc,
  data,
  page,
  product,
  device,
  selection,
  onSelect,
  onMove,
  onDuplicate,
  onToggleHidden,
  onDelete,
  onEdit,
  onDropSection,
  marked = NONE,
  locked = false,
  business = null,
  notes = NO_NOTES,
  onNotes,
}: {
  doc: SiteDoc;
  data: SiteData;
  page: DocPage;
  product: Product | null;
  device: Device;
  selection: Selection;
  onSelect: (s: Selection) => void;
  onMove: (id: string, by: -1 | 1) => void;
  onDuplicate: (id: string) => void;
  onToggleHidden: (id: string) => void;
  onDelete: (id: string) => void;
  /** Opens the section's settings in the panel (the pencil on its toolbar). */
  onEdit: (id: string) => void;
  /** A section of `type` dropped from the library, to go in at `index` on the page. */
  onDropSection: (type: string, index: number) => void;
  /** Sections to point out (the ones a Deskzo AI suggestion changes), outlined in amber. */
  marked?: readonly string[];
  /** While a suggestion is shown nothing can be selected, moved or dropped: it isn't the draft. */
  locked?: boolean;
  /** What the workspace's modules hold now, for its own sections. */
  business?: SiteLive | null;
  /** Open notes by section (./notes.tsx): a marker on each, over the site, never in it. */
  notes?: Readonly<Record<string, number>>;
  /** Opens Notes for a section: its marker was clicked. */
  onNotes?: (sectionId: string) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  const [height, setHeight] = useState(0);
  const [hover, setHover] = useState<string | null>(null);
  const [rects, setRects] = useState<{ selected: Rect | null; field: Rect | null; hover: Rect | null; marked: { id: string; rect: Rect }[]; notes: { id: string; rect: Rect; count: number }[] }>({ selected: null, field: null, hover: null, marked: [], notes: [] });
  const [tick, setTick] = useState(0);
  const [drop, setDrop] = useState<{ index: number; top: number } | null>(null);

  const width = CANVAS_WIDTH[device];
  const scale = room > 0 ? Math.min(1, room / width) : 1;

  // The room the canvas has, and the site's height as it is laid out, both followed as they change.
  useLayoutEffect(() => {
    const box = scroller.current;
    const site = content.current;
    if (!box || !site) return;
    const measure = () => {
      setRoom(Math.max(240, box.clientWidth - 48));
      setHeight(site.offsetHeight);
      setTick((t) => t + 1);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    ro.observe(site);
    return () => ro.disconnect();
  }, []);

  // The site itself is drawn again only when it changes, not when the pointer moves over it.
  const site = useMemo(
    () => <StudioSite doc={doc} data={data} at={{ page, product }} mode="edit" editing storeKey="deskzo-editor" business={business} />,
    [doc, data, page, product, business],
  );

  // Where the outlines go.
  useLayoutEffect(() => {
    const f = frame.current;
    if (!f) return;
    const find = (sel: string | null) => (sel ? f.querySelector(sel) : null);
    const secSel = selection.section ? `[data-sid="${cssEscape(selection.section)}"]` : selection.chrome ? `[data-chrome="${selection.chrome}"]` : null;
    const sec = find(secSel);
    const field = selection.field && secSel ? find(`${secSel} [data-field="${cssEscape(selection.field)}"]`) : null;
    const hov = hover && hover !== selection.section ? find(`[data-sid="${cssEscape(hover)}"]`) : null;
    const marks = marked.flatMap((id) => {
      const el = find(`[data-sid="${cssEscape(id)}"]`);
      return el ? [{ id, rect: rectIn(el, f) }] : [];
    });
    const noted = locked
      ? []
      : Object.entries(notes).flatMap(([id, count]) => {
          const el = count > 0 ? find(`[data-sid="${cssEscape(id)}"]`) : null;
          return el ? [{ id, rect: rectIn(el, f), count }] : [];
        });
    setRects({ selected: sec ? rectIn(sec, f) : null, field: field ? rectIn(field, f) : null, hover: hov && !locked ? rectIn(hov, f) : null, marked: marks, notes: noted });
  }, [selection, hover, tick, site, scale, marked, locked, notes]);

  // The first section a suggestion changes is brought into view.
  const firstMark = marked[0] ?? null;
  useEffect(() => {
    const box = scroller.current;
    const el = firstMark ? frame.current?.querySelector(`[data-sid="${cssEscape(firstMark)}"]`) : null;
    if (!box || !el) return;
    const r = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (r.top < b.top || r.top > b.bottom - 80) box.scrollTo({ top: box.scrollTop + (r.top - b.top) - 24, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [firstMark, site]);

  // A section chosen in the Navigator, or moved, is brought into view.
  const selectedAt = selection.section ? page.sections.findIndex((s) => s.id === selection.section) : -1;
  useEffect(() => {
    const box = scroller.current;
    const f = frame.current;
    if (!box || !f || !selection.section) return;
    const el = f.querySelector(`[data-sid="${cssEscape(selection.section)}"]`);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (r.top < b.top || r.top > b.bottom - 80) box.scrollTo({ top: box.scrollTop + (r.top - b.top) - 24, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [selection.section, selectedAt]);

  function pick(target: EventTarget | null, x: number, y: number) {
    const t = target instanceof Element ? target : null;
    if (!t) return;
    const sec = t.closest<HTMLElement>("[data-sid]");
    const chrome = t.closest<HTMLElement>("[data-chrome]");
    const box = sec ?? chrome;
    // A picture behind words (a full-bleed hero) is under the pointer too: the topmost field there is the one meant.
    const field = t.closest<HTMLElement>("[data-field]") ?? (box ? (document.elementsFromPoint(x, y).find((el): el is HTMLElement => el instanceof HTMLElement && el.hasAttribute("data-field") && box.contains(el)) ?? null) : null);
    if (sec) onSelect({ section: sec.dataset.sid ?? null, field: field && sec.contains(field) ? (field.dataset.field ?? null) : null, chrome: null });
    else if (chrome) onSelect({ section: null, field: field && chrome.contains(field) ? (field.dataset.field ?? null) : null, chrome: chrome.dataset.chrome === "footer" ? "footer" : "header" });
    else onSelect(NOTHING);
  }

  /** Where a dragged section would land: before the first section whose middle is below the pointer. */
  function dropPoint(y: number): { index: number; top: number } | null {
    const f = frame.current;
    if (!f) return null;
    const rows = Array.from(f.querySelectorAll<HTMLElement>("main [data-sid]"));
    const main = f.querySelector("main");
    if (!rows.length) return main ? { index: 0, top: rectIn(main, f).top } : null;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]!.getBoundingClientRect();
      if (y < r.top + r.height / 2) return { index: i, top: rectIn(rows[i]!, f).top };
    }
    const last = rectIn(rows[rows.length - 1]!, f);
    return { index: rows.length, top: last.top + last.height };
  }

  const selected = selection.section ? page.sections.find((s) => s.id === selection.section) : null;
  const index = selected ? page.sections.indexOf(selected) : -1;
  const frameStyle: CSSProperties = { width: width * scale, height: height ? height * scale : undefined };

  return (
    <div ref={scroller} className="relative h-full overflow-auto bg-surface-sunken" role="region" aria-label={`Canvas: ${page.title}, ${DEVICE_LABEL[device].toLowerCase()} width`}>
      <div className="flex min-h-full justify-center px-6 py-6">
        <div
          ref={frame}
          onDragOver={(e) => {
            if (locked || !e.dataTransfer.types.includes(DRAG_TYPE)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
            const at = dropPoint(e.clientY);
            setDrop((d) => (d && at && d.index === at.index && d.top === at.top ? d : at));
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(null);
          }}
          onDrop={(e) => {
            const type = e.dataTransfer.getData(DRAG_TYPE);
            if (!type || locked) return;
            e.preventDefault();
            const at = dropPoint(e.clientY);
            setDrop(null);
            if (at) onDropSection(type, at.index);
          }}
          className={`relative shrink-0 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.12),0_8px_24px_rgba(0,0,0,0.08)] ${device === "mobile" ? "rounded-[1.25rem] ring-8 ring-neutral-900" : device === "tablet" ? "rounded-xl ring-4 ring-neutral-800" : ""}`} style={frameStyle}>
          <div
            ref={content}
            className="absolute left-0 top-0 origin-top-left overflow-hidden [transform-style:flat]"
            style={{ width, transform: `scale(${scale})`, borderRadius: device === "mobile" ? 20 / scale : undefined }}
            onClickCapture={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!locked) pick(e.target, e.clientX, e.clientY);
            }}
            onSubmitCapture={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onMouseOver={(e) => {
              const sec = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-sid]") : null;
              setHover(sec?.dataset.sid ?? null);
            }}
            onMouseLeave={() => setHover(null)}
          >
            {site}
          </div>

          {/* Open notes, a marker at the top left of each section that has some: the editor's, never the site's. */}
          {rects.notes.length > 0 && (
            <div className="pointer-events-none absolute inset-0 z-10">
              {rects.notes.map((n) => {
                const s = page.sections.find((x) => x.id === n.id);
                const label = `${n.count} open note${n.count === 1 ? "" : "s"} on ${s ? sectionDef(s.type).label : "this section"}`;
                // Below the selected section's name tag when that sits inside the section, at the top of the canvas.
                const below = n.id === selection.section && n.rect.top < 20;
                return (
                  <button key={n.id} type="button" title={label} aria-label={`${label}: show them`} onClick={() => onNotes?.(n.id)} className="pointer-events-auto absolute inline-flex h-6 items-center gap-1 rounded-full bg-amber-400 px-2 text-[11px] font-bold leading-none text-black shadow-md ring-2 ring-white hover:bg-amber-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600" style={{ top: n.rect.top + (below ? 26 : 8), left: n.rect.left + 8 }}>
                    <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                    {n.count}
                  </button>
                );
              })}
            </div>
          )}

          <div className="pointer-events-none absolute inset-0 z-10" aria-hidden={!selected}>
            {rects.hover && <div className="absolute rounded-sm outline outline-1 outline-sky-500/70" style={rects.hover} />}
            {rects.marked.map((m) => (
              <div key={m.id}>
                <div className="absolute rounded-sm outline outline-[3px] -outline-offset-[3px] outline-amber-500" style={m.rect} />
                <span className="absolute rounded-b bg-amber-500 px-2 py-1 text-[11px] font-semibold leading-none text-black" style={{ top: m.rect.top, left: m.rect.left }}>
                  Changed by Deskzo AI
                </span>
              </div>
            ))}
            {rects.selected && <div className="absolute rounded-sm outline outline-2 -outline-offset-2 outline-sky-600" style={rects.selected} />}
            {drop && (
              <div className="absolute left-0 right-0 z-20 -translate-y-1/2" style={{ top: drop.top }}>
                <div className="h-1 bg-brand shadow" />
                <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand px-3 py-1 text-xs font-semibold text-brand-contrast shadow">Drop the section here</span>
              </div>
            )}
            {rects.field && (
              <>
                <div className="absolute rounded-sm outline-dashed outline-2 outline-offset-2 outline-sky-600" style={rects.field} />
                {selected && selection.field && (
                  <span className="absolute rounded-t bg-sky-600 px-1.5 py-0.5 text-[11px] font-medium leading-none text-white" style={{ top: Math.max(0, rects.field.top - 20), left: Math.max(0, rects.field.left - 2) }}>
                    {fieldName(sectionDef(selected.type).fields, selection.field)}
                  </span>
                )}
              </>
            )}
            {rects.selected && (selected || selection.chrome) && (
              <span className="absolute rounded-t bg-sky-600 px-2 py-1 text-[11px] font-semibold leading-none text-white" style={rects.selected.top >= 20 ? { top: rects.selected.top - 20, left: rects.selected.left } : { top: rects.selected.top + 2, left: rects.selected.left + 2 }}>
                {selected ? `${sectionDef(selected.type).label}${selected.hidden ? " (hidden)" : ""}` : selection.chrome === "footer" ? "Footer" : "Header"}
              </span>
            )}
            {rects.selected && selected && (
              <div className="pointer-events-auto absolute flex items-center gap-0.5 rounded-md bg-sky-600 p-0.5 text-white shadow-md" style={{ top: rects.selected.top + 6, right: Math.max(0, width * scale - rects.selected.left - rects.selected.width) + 6 }}>
                {(
                  <>
                    <ToolButton label="Move up" disabled={index <= 0} onClick={() => onMove(selected.id, -1)}>
                      <ArrowUp className="h-3.5 w-3.5" />
                    </ToolButton>
                    <ToolButton label="Move down" disabled={index >= page.sections.length - 1} onClick={() => onMove(selected.id, 1)}>
                      <ArrowDown className="h-3.5 w-3.5" />
                    </ToolButton>
                    <ToolButton label="Edit the section" onClick={() => onEdit(selected.id)}>
                      <PenLine className="h-3.5 w-3.5" />
                    </ToolButton>
                    <ToolButton label="Duplicate" onClick={() => onDuplicate(selected.id)}>
                      <Copy className="h-3.5 w-3.5" />
                    </ToolButton>
                    <ToolButton label={selected.hidden ? "Show" : "Hide"} onClick={() => onToggleHidden(selected.id)}>
                      {selected.hidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                    </ToolButton>
                    <ToolButton label="Delete" onClick={() => onDelete(selected.id)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </ToolButton>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ToolButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} disabled={disabled} onClick={onClick} className="inline-flex h-7 w-7 items-center justify-center rounded hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:opacity-40">
      {children}
    </button>
  );
}
