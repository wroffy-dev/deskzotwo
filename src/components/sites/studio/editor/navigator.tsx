"use client";

import { useEffect, useId, useState } from "react";
import {
  AlignLeft,
  Award,
  BadgeCheck,
  BarChart3,
  BookOpen,
  CalendarCheck,
  ChefHat,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  ConciergeBell,
  Copy,
  CreditCard,
  Crosshair,
  Eye,
  EyeOff,
  FileText,
  FlipHorizontal2,
  Footprints,
  GalleryHorizontal,
  GripVertical,
  GalleryHorizontalEnd,
  Hash,
  Heading,
  Home,
  ImageIcon,
  Images,
  Info,
  LayoutGrid,
  LayoutPanelTop,
  ListChecks,
  ListOrdered,
  ListVideo,
  MapIcon,
  MapPin,
  Megaphone,
  MessageSquareQuote,
  MessageSquareText,
  Package,
  PanelBottom,
  PanelTop,
  PanelsTopLeft,
  PenLine,
  Plus,
  Quote,
  ReceiptText,
  RectangleHorizontal,
  Search,
  SeparatorHorizontal,
  Share,
  Share2,
  ShoppingBag,
  ShoppingBasket,
  Sparkles,
  SquarePlay,
  Stethoscope,
  TableOfContents,
  Tags,
  Timer,
  Trash2,
  Type,
  Users,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import { deleteSiteSection, loadSavedSections } from "@/actions/site-saved-sections";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import type { SavedSection } from "@/lib/sites/saved-sections";
import { moveSection } from "@/lib/sites/studio/ops";
import { freshSection, MAX_PAGES, newId, sectionDef, sectionTitle, SECTION_TYPES, slugProblem, type DocPage, type Section, type SectionDef, type SiteDoc } from "@/lib/sites/studio/schema";
import { sectionInstalled } from "@/lib/sites/studio/business-sections";
import type { Edit } from "@/components/sites/studio/editor/inspector";
import { BASIC_PAGE_LIMIT, sectionIsPro } from "@/lib/sites/studio/editions";
import type { Selection } from "@/components/sites/studio/editor/state";

/**
 * The views of the editor's side panel that show the site's structure: the Navigator (the page's sections in order, to
 * select, drag, move with Alt and the arrow keys, duplicate, hide and delete), the library of sections to add (by a
 * click, or dragged onto the canvas), and the site's pages with their settings.
 */

/** Where a section from the library is dragged from: the canvas accepts this type. */
export const DRAG_TYPE = "application/x-deskzo-section";

/** Sent when a section is saved to reuse (inspector.tsx), so the library's Saved list loads again. */
export const SAVED_SECTIONS_CHANGED = "deskzo-saved-sections";

/** The workspace's saved sections (src/lib/sites/saved-sections.ts): loaded when the library opens and when one is saved. */
function useSavedSections() {
  const [list, setList] = useState<SavedSection[]>([]);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const load = () =>
      void loadSavedSections().then((r) => {
        if (!live) return;
        if (r.ok) {
          setList(r.data);
          setNote(null);
        } else setNote(r.error);
      });
    load();
    window.addEventListener(SAVED_SECTIONS_CHANGED, load);
    return () => {
      live = false;
      window.removeEventListener(SAVED_SECTIONS_CHANGED, load);
    };
  }, []);
  return { list, setList, note };
}

export function Layers({
  doc,
  page,
  selection,
  onSelect,
  edit,
  onDuplicate,
  onToggleHidden,
  onDelete,
  announce,
  readOnly,
  onAddClick,
  onEdit,
}: {
  doc: SiteDoc;
  page: DocPage;
  selection: Selection;
  onSelect: (s: Selection) => void;
  edit: Edit;
  onDuplicate: (id: string) => void;
  onToggleHidden: (id: string) => void;
  onDelete: (id: string) => void;
  announce: (message: string) => void;
  readOnly: boolean;
  onAddClick: () => void;
  /** Opens a section's settings in the panel (a click only selects it, so the Navigator stays open). */
  onEdit: (id: string) => void;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const helpId = useId();
  const sections = page.sections;

  function move(id: string, to: number) {
    const from = sections.findIndex((s) => s.id === id);
    if (from < 0 || to === from || to < 0 || to >= sections.length) return;
    edit((d) => moveSection(d, id, to));
    const s = sections[from]!;
    announce(`${sectionDef(s.type).label} moved to position ${to + 1} of ${sections.length}.`);
    // The row keeps the keyboard where it went.
    window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-layer="${id}"]`)?.focus());
  }

  const chromeRow = (which: "header" | "footer") => {
    const on = selection.chrome === which;
    const Icon = which === "header" ? PanelTop : PanelBottom;
    return (
      <button type="button" onClick={() => onSelect({ section: null, field: null, chrome: which })} aria-current={on ? "true" : undefined} className={`flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] ${on ? "bg-brand/10 font-medium text-brand" : "text-muted hover:bg-surface-sunken hover:text-text"}`}>
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" /> {which === "header" ? "Header (every page)" : "Footer (every page)"}
      </button>
    );
  };

  return (
    <div className="space-y-1 p-2">
      <p id={helpId} className="px-2 pb-1 text-xs text-muted">
        {readOnly ? "Click a section to see it." : "Drag to reorder, or select one and press Alt with the up or down arrow. Enter or a double-click opens its settings."}
      </p>
      {chromeRow("header")}
      <ol
        className="space-y-0.5"
        onDragOver={(e) => {
          if (!dragging) return;
          e.preventDefault();
          const rows = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-layer-row]"));
          let at = rows.length;
          for (let i = 0; i < rows.length; i++) {
            const r = rows[i]!.getBoundingClientRect();
            if (e.clientY < r.top + r.height / 2) {
              at = i;
              break;
            }
          }
          setDropAt(at);
        }}
        onDrop={(e) => {
          e.preventDefault();
          if (dragging && dropAt !== null) {
            const from = sections.findIndex((s) => s.id === dragging);
            move(dragging, dropAt > from ? dropAt - 1 : dropAt);
          }
          setDragging(null);
          setDropAt(null);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropAt(null);
        }}
      >
        {sections.map((s, i) => {
          const on = selection.section === s.id;
          const def = sectionDef(s.type);
          return (
            <li
              key={s.id}
              data-layer-row
              draggable={!readOnly}
              onDragStart={(e) => {
                setDragging(s.id);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", s.id);
              }}
              onDragEnd={() => {
                setDragging(null);
                setDropAt(null);
              }}
              className={`group relative rounded-md ${dragging === s.id ? "opacity-40" : ""} ${dropAt === i ? "before:absolute before:-top-px before:left-0 before:right-0 before:h-0.5 before:bg-brand" : ""} ${dropAt === sections.length && i === sections.length - 1 ? "after:absolute after:-bottom-px after:left-0 after:right-0 after:h-0.5 after:bg-brand" : ""} ${on ? "bg-brand/10" : "hover:bg-surface-sunken"}`}
            >
              <div className="flex items-center">
                {!readOnly && <GripVertical className="ml-1 h-4 w-4 shrink-0 cursor-grab text-subtle" aria-hidden="true" />}
                <button
                  type="button"
                  data-layer={s.id}
                  aria-current={on ? "true" : undefined}
                  aria-describedby={helpId}
                  onClick={() => onSelect({ section: s.id, field: null, chrome: null })}
                  onDoubleClick={() => onEdit(s.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.altKey) {
                      e.preventDefault();
                      onEdit(s.id);
                      return;
                    }
                    if (readOnly || !e.altKey) return;
                    if (e.key === "ArrowUp") {
                      e.preventDefault();
                      move(s.id, i - 1);
                    } else if (e.key === "ArrowDown") {
                      e.preventDefault();
                      move(s.id, i + 1);
                    }
                  }}
                  className={`flex min-h-9 min-w-0 flex-1 flex-col justify-center rounded-md px-2 py-1 text-left ${s.hidden ? "opacity-55" : ""}`}
                >
                  <span className={`truncate text-[13px] ${on ? "font-semibold text-brand" : "font-medium text-text"}`}>{def.label}</span>
                  {sectionTitle(s) !== def.label && <span className="truncate text-xs text-muted">{sectionTitle(s)}</span>}
                </button>
                {!readOnly && (
                  <div className={`flex shrink-0 items-center pr-1 ${on ? "" : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"}`}>
                    <RowButton label={`Edit ${def.label}`} onClick={() => onEdit(s.id)}>
                      <PenLine className="h-3.5 w-3.5" />
                    </RowButton>
                    <RowButton label={`Duplicate ${def.label}`} onClick={() => onDuplicate(s.id)}>
                      <Copy className="h-3.5 w-3.5" />
                    </RowButton>
                    <RowButton label={s.hidden ? `Show ${def.label}` : `Hide ${def.label}`} onClick={() => onToggleHidden(s.id)}>
                      {s.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </RowButton>
                    <RowButton label={`Delete ${def.label}`} onClick={() => onDelete(s.id)} danger>
                      <Trash2 className="h-3.5 w-3.5" />
                    </RowButton>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {sections.length === 0 && <p className="px-2 py-3 text-[13px] text-muted">No sections on this page yet.</p>}
      {chromeRow("footer")}
      {!readOnly && (
        <button type="button" onClick={onAddClick} className="mt-2 flex min-h-9 w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-line-strong text-[13px] font-medium text-brand hover:bg-surface-sunken">
          <Plus className="h-4 w-4" aria-hidden="true" /> Add a section
        </button>
      )}
      <p className="sr-only">{doc.name}</p>
    </div>
  );
}

function RowButton({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick} className={`inline-flex h-7 w-7 items-center justify-center rounded text-muted hover:bg-surface ${danger ? "hover:text-danger" : "hover:text-text"}`}>
      {children}
    </button>
  );
}

const GROUPS: SectionDef["group"][] = ["Intro", "Basic", "More", "Shop", "Clinic", "Bakery", "Story", "Help", "Action", "Your modules"];

const SECTION_ICON: Record<string, LucideIcon> = {
  hero: PanelsTopLeft,
  pageIntro: Heading,
  productGrid: LayoutGrid,
  collectionTiles: Images,
  routine: ListOrdered,
  productDetail: Package,
  checkout: CreditCard,
  promise: BadgeCheck,
  services: Stethoscope,
  team: Users,
  visit: MapPin,
  bookingFlow: CalendarCheck,
  menu: UtensilsCrossed,
  pickupOrder: ShoppingBasket,
  story: BookOpen,
  features: Sparkles,
  steps: Footprints,
  gallery: GalleryHorizontal,
  quote: Quote,
  text: AlignLeft,
  faq: CircleHelp,
  enquiryForm: MessageSquareText,
  cta: Megaphone,
  picture: ImageIcon,
  video: SquarePlay,
  map: MapIcon,
  socialLinks: Share2,
  buttons: RectangleHorizontal,
  divider: SeparatorHorizontal,
  stats: Hash,
  testimonials: MessageSquareQuote,
  iconList: ListChecks,
  logos: Award,
  tabs: LayoutPanelTop,
  progress: BarChart3,
  notice: Info,
  slider: GalleryHorizontalEnd,
  priceTable: Tags,
  reservation: ConciergeBell,
  digitalMenu: ChefHat,
  countdown: Timer,
  flipBoxes: FlipHorizontal2,
  animatedHeadline: Type,
  hotspots: Crosshair,
  shareButtons: Share,
  toc: TableOfContents,
  priceList: ReceiptText,
  videoPlaylist: ListVideo,
};
export const sectionIcon = (type: string): LucideIcon => SECTION_ICON[type] ?? LayoutGrid;

/** The library: every kind of section, in groups, to click (added after the selected one) or drag onto the canvas. A
 *  section of a module's (Reservations, Digital menu) only where that module is `installed`; none that Website ›
 *  Features switched `off` (src/lib/sites/studio/features.ts), with a line saying so. */
export function Library({ page, onAdd, onAddSaved, readOnly, pro, installed = [], off = [], featuresHref }: { page: DocPage; onAdd: (type: SectionDef["type"]) => void; /** Adds a copy of a saved section. */ onAddSaved?: (s: Section) => void; readOnly: boolean; /** Pro sections can be added (src/lib/sites/studio/editions.ts). */ pro: boolean; /** The modules behind business sections that the workspace has. */ installed?: readonly string[]; off?: readonly string[]; featuresHref?: string }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const saved = useSavedSections();
  const [confirming, setConfirming] = useState<string | null>(null);
  const savedShown = saved.list.filter((x) => !q || `${x.name} ${sectionDef(x.section.type).label}`.toLowerCase().includes(q));
  async function removeSaved(x: SavedSection) {
    if (confirming !== x.id) return setConfirming(x.id);
    setConfirming(null);
    const r = await deleteSiteSection(x.id);
    if (!r.ok) return toast.error(r.error);
    saved.setList((now) => now.filter((y) => y.id !== x.id));
    toast.success(`“${x.name}” deleted from Saved. Pages that use a copy keep it.`);
  }
  const offered = SECTION_TYPES.map((t) => ({ ...sectionDef(t), type: t })).filter((d) => (!d.only || d.only === page.kind) && sectionInstalled(d.type, installed));
  const hidden = offered.filter((d) => off.includes(d.type)).length;
  const defs = offered.filter((d) => !off.includes(d.type) && (!q || `${d.label} ${d.description} ${d.group}`.toLowerCase().includes(q)));
  return (
    <div className="space-y-4 p-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" aria-hidden="true" />
        <Input type="search" aria-label="Search sections" placeholder="Search sections" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-8" />
      </div>
      <p className="text-[11px] leading-snug text-muted">{readOnly ? "You can look, not change." : `Drag one onto the page, or click to add it after the selected section (or at the end of ${page.title}).`}</p>
      {savedShown.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted">Saved</h3>
          <ul className="space-y-1">
            {savedShown.map((x) => {
              const t = x.section.type;
              const d = sectionDef(t);
              const locked = sectionIsPro(t) && !pro;
              const why = locked ? "in Pro plans" : off.includes(t) ? "switched off in Website › Features" : !sectionInstalled(t, installed) ? "its module isn't set up" : d.only && d.only !== page.kind ? "only for the product page" : d.single && page.sections.some((s) => s.type === t) ? "this page has one already" : null;
              const Icon = sectionIcon(t);
              return (
                <li key={x.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={readOnly || !!why}
                    onClick={() => onAddSaved?.(x.section)}
                    title={why ? `Can't be added: ${why}.` : `Add a copy of “${x.name}”`}
                    aria-label={`Add saved section ${x.name} (${d.label})${why ? `: ${why}` : ""}`}
                    className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-md border border-line bg-surface px-2 text-left text-text transition-colors hover:border-brand hover:text-brand disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-medium">{x.name}</span>
                      <span className="block truncate text-[11px] text-muted">{d.label}</span>
                    </span>
                  </button>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => void removeSaved(x)}
                      onBlur={() => setConfirming((c) => (c === x.id ? null : c))}
                      aria-label={confirming === x.id ? `Delete ${x.name} for good` : `Delete saved section ${x.name}`}
                      className={`inline-flex h-8 shrink-0 items-center justify-center rounded text-[11px] ${confirming === x.id ? "bg-danger px-2 font-medium text-white" : "w-8 text-muted hover:bg-surface-sunken hover:text-danger"}`}
                    >
                      {confirming === x.id ? "Delete?" : <Trash2 className="h-4 w-4" aria-hidden="true" />}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {saved.note && !saved.note.includes("aren't set up") && <p className="text-[11px] text-danger">{saved.note}</p>}
      {GROUPS.map((g) => {
        const list = defs.filter((d) => d.group === g);
        if (!list.length) return null;
        return (
          <section key={g} className="space-y-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted">{g}</h3>
            <ul className="grid grid-cols-3 gap-1.5">
              {list.map((d) => {
                const taken = !!d.single && page.sections.some((s) => s.type === d.type);
                const isPro = sectionIsPro(d.type);
                const locked = isPro && !pro;
                const Icon = sectionIcon(d.type);
                return (
                  <li key={d.type}>
                    <button
                      type="button"
                      disabled={readOnly || taken || locked}
                      draggable={!readOnly && !taken && !locked}
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = "copy";
                        e.dataTransfer.setData(DRAG_TYPE, d.type);
                        e.dataTransfer.setData("text/plain", d.label);
                      }}
                      onClick={() => onAdd(d.type)}
                      title={locked ? "In Pro plans." : taken ? "This page has one already." : d.description}
                      aria-label={`Add ${d.label}${isPro ? " (Pro)" : ""}: ${locked ? "in Pro plans" : taken ? "this page has one already" : d.description}`}
                      className="relative flex h-[4.25rem] w-full cursor-grab flex-col items-center justify-center gap-1.5 rounded-md border border-line bg-surface px-1 py-1.5 text-center text-text transition-colors hover:border-brand hover:text-brand active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {isPro && <span className="absolute right-1 top-1 rounded bg-violet-600 px-1 text-[9px] font-bold uppercase leading-[14px] text-white" aria-hidden="true">Pro</span>}
                      <Icon className="h-5 w-5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                      <span className="line-clamp-2 text-[11px] font-medium leading-tight">{d.label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {defs.length === 0 && <p className="text-[13px] text-muted">No section matches “{query}”.</p>}
      {hidden > 0 && (
        <p className="border-t border-line pt-3 text-[11px] leading-snug text-muted">
          {hidden === 1 ? "1 kind of section is" : `${hidden} kinds of section are`} switched off.{" "}
          {featuresHref && (
            <a href={featuresHref} className="font-medium text-brand hover:underline">
              Website › Features
            </a>
          )}
        </p>
      )}
    </div>
  );
}

function uniqueSlug(doc: SiteDoc, base: string): string {
  let slug = base;
  for (let n = 2; doc.pages.some((p) => p.slug === slug); n++) slug = `${base}-${n}`;
  return slug;
}

export function Pages({ doc, page, setPageId, edit, announce, readOnly, pro }: { doc: SiteDoc; page: DocPage; setPageId: (id: string) => void; edit: Edit; announce: (m: string) => void; readOnly: boolean; pro: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const id = useId();
  const setPage = (pid: string, patch: Partial<DocPage>, key?: string) => edit((d) => ({ ...d, pages: d.pages.map((p) => (p.id === pid ? { ...p, ...patch } : p)) }), key);

  function addPage() {
    const pid = newId("p");
    const slug = uniqueSlug(doc, "new-page");
    const intro = freshSection("pageIntro");
    intro.props = { ...intro.props, heading: "New page" };
    const fresh: DocPage = { id: pid, slug, title: "New page", inNav: false, kind: "standard", seo: { title: "", description: "" }, sections: [intro, freshSection("cta")] };
    edit((d) => ({ ...d, pages: [...d.pages.filter((p) => p.kind === "standard"), fresh, ...d.pages.filter((p) => p.kind !== "standard")] }));
    setPageId(pid);
    setOpen(pid);
    announce("New page added.");
  }

  return (
    <div className="space-y-1 p-2">
      <ul className="space-y-1">
        {doc.pages.map((p) => {
          const current = p.id === page.id;
          const expanded = open === p.id;
          const Icon = p.slug === "home" ? Home : p.kind === "product" ? ShoppingBag : FileText;
          const problem = p.kind === "standard" ? slugProblem(p.slug) : null;
          return (
            <li key={p.id} className={`rounded-md border ${current ? "border-brand/40 bg-brand/5" : "border-transparent"}`}>
              <div className="flex items-center">
                <button type="button" onClick={() => setPageId(p.id)} aria-current={current ? "page" : undefined} className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-[13px]">
                  <Icon className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                  <span className={`truncate ${current ? "font-semibold text-text" : "text-text"}`}>{p.title || "Untitled"}</span>
                  <span className="ml-auto truncate pl-2 text-xs text-subtle">{p.slug === "home" ? "/" : p.kind === "product" ? `/${p.slug}/…` : `/${p.slug}`}</span>
                </button>
                <button type="button" aria-expanded={expanded} aria-label={`${p.title} settings`} onClick={() => setOpen(expanded ? null : p.id)} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-muted hover:bg-surface-sunken">
                  {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                </button>
              </div>
              {expanded && (
                <div className="space-y-3 border-t border-line p-2.5">
                  <div className="space-y-1">
                    <label htmlFor={`${id}-${p.id}-t`} className="text-xs font-medium text-muted">
                      Title
                    </label>
                    <Input id={`${id}-${p.id}-t`} value={p.title} maxLength={80} disabled={readOnly} onChange={(e) => setPage(p.id, { title: e.target.value }, `page:${p.id}:title`)} />
                  </div>
                  {p.slug !== "home" && (
                    <div className="space-y-1">
                      <label htmlFor={`${id}-${p.id}-s`} className="text-xs font-medium text-muted">
                        Address
                      </label>
                      <Input
                        id={`${id}-${p.id}-s`}
                        value={p.slug}
                        maxLength={80}
                        disabled={readOnly}
                        aria-invalid={!!problem}
                        onChange={(e) => setPage(p.id, { slug: e.target.value.toLowerCase().replace(/[^a-z0-9/-]/g, "-") }, `page:${p.id}:slug`)}
                      />
                      {problem && <p className="text-xs text-danger">{problem}</p>}
                      {!problem && doc.pages.some((o) => o.id !== p.id && o.slug === p.slug) && <p className="text-xs text-danger">Another page has this address.</p>}
                    </div>
                  )}
                  {p.kind === "standard" && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] text-text">In the menu</span>
                      <Switch size="sm" checked={p.inNav} disabled={readOnly} aria-label={`${p.title} in the menu`} onChange={(v) => setPage(p.id, { inNav: v })} />
                    </div>
                  )}
                  <div className="space-y-1">
                    <label htmlFor={`${id}-${p.id}-st`} className="text-xs font-medium text-muted">
                      Title in search results
                    </label>
                    <Input id={`${id}-${p.id}-st`} value={p.seo.title} maxLength={70} disabled={readOnly} placeholder={p.title} onChange={(e) => setPage(p.id, { seo: { ...p.seo, title: e.target.value } }, `page:${p.id}:seo-t`)} />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor={`${id}-${p.id}-sd`} className="text-xs font-medium text-muted">
                      Description in search results
                    </label>
                    <Input id={`${id}-${p.id}-sd`} value={p.seo.description} maxLength={200} disabled={readOnly} onChange={(e) => setPage(p.id, { seo: { ...p.seo, description: e.target.value } }, `page:${p.id}:seo-d`)} />
                  </div>
                  {p.slug !== "home" && p.kind === "standard" && !readOnly && (
                    <button
                      type="button"
                      onClick={() => {
                        edit((d) => ({ ...d, pages: d.pages.filter((x) => x.id !== p.id) }));
                        if (current) setPageId(doc.pages.find((x) => x.slug === "home")?.id ?? doc.pages[0]!.id);
                        announce(`${p.title} deleted. Undo brings it back.`);
                      }}
                      className="inline-flex items-center gap-1 text-[13px] text-danger hover:underline"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete this page
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {!readOnly && !pro && doc.pages.length >= BASIC_PAGE_LIMIT && <p className="mt-2 rounded-md bg-surface-sunken px-3 py-2 text-xs text-muted">Basic has up to {BASIC_PAGE_LIMIT} pages. Pro plans have up to {MAX_PAGES}.</p>}
      {!readOnly && doc.pages.length < (pro ? MAX_PAGES : BASIC_PAGE_LIMIT) && (
        <button type="button" onClick={addPage} className="mt-2 flex min-h-9 w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-line-strong text-[13px] font-medium text-brand hover:bg-surface-sunken">
          <Plus className="h-4 w-4" aria-hidden="true" /> Add a page
        </button>
      )}
    </div>
  );
}
