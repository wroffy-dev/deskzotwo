"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, ArrowUpToLine, Check, CloudOff, Eye, FileText, History, Layers3, Loader2, MessageSquare, Monitor, Palette, PanelLeftClose, PanelLeftOpen, Plus, Redo2, Save, Smartphone, Sparkles, Tablet, Undo2, X } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { loadStudioEditor, loadStudioHistory, publishStudio, restoreStudio, saveStudio, type StudioEditorData } from "@/actions/site-studio";
import { duplicateSection, findSection, insertSection, removeSection, moveSection, updateSection } from "@/lib/sites/studio/ops";
import { freshSection, isSectionType, sectionDef, type Device, type Section, type SiteDoc } from "@/lib/sites/studio/schema";
import type { HistoryEntry } from "@/lib/sites/studio/store";
import type { CmsIssue } from "@/lib/cms/types";
import { Canvas } from "@/components/sites/studio/editor/canvas";
import { Layers, Library, Pages } from "@/components/sites/studio/editor/navigator";
import { SectionPanel, SitePanel, type Edit } from "@/components/sites/studio/editor/inspector";
import { AiPanel, type AiPreview } from "@/components/sites/studio/editor/ai";
import { NotesPanel, useSiteNotes } from "@/components/sites/studio/editor/notes";
import { sitePreviewBase, siteQuery } from "@/lib/sites/keys";
import { EDITION_LABEL, PRO_FEATURES, sectionIsPro } from "@/lib/sites/studio/editions";
import { DEVICE_LABEL, editorReducer, initialState, NOTHING, type Selection } from "@/components/sites/studio/editor/state";

/**
 * The studio editor (/site/editor): one editor for every version-2 design, laid out as a page builder. A top bar
 * holds where you are, the screen size and the tools (undo, Navigator, pages, site design, History, Notes, Deskzo AI,
 * preview, Save draft, Publish). The panel on the left is the library of sections (click, or drag onto the page)
 * until something is selected, then that section's Content, Style and Advanced settings. The Navigator docks on the
 * right. The site fills the middle, at a desktop's, tablet's or phone's width.
 *
 * The draft saves itself a moment after each change, with the version it was loaded at, so a second editor elsewhere
 * is never overwritten quietly. History keeps copies of the draft and every published version, to bring back. The
 * live site changes only on Publish. Prices, products, treatments and hours are the business's data, not the
 * pages', so nothing here (undo, restore, an AI edit) changes them.
 */

type SaveState = "saved" | "pending" | "saving" | "error" | "conflict";
/** What the panel shows: the library, a section's settings, the site's design, pages, history, Deskzo AI or notes. */
type View = "elements" | "edit" | "site" | "pages" | "history" | "ai" | "notes";
const SAVE_AFTER_MS = 1200;

export function StudioEditor({ initial, plansHref, featuresOff = [], openNote = null }: { initial: StudioEditorData; plansHref: string; /** What Website › Features switched off: not offered here. */ featuresOff?: string[]; /** A note to open the Notes panel at (`?note=`, from a notice). */ openNote?: string | null }) {
  const [state, dispatch] = useReducer(editorReducer, initial.site.doc, initialState);
  // Which of the workspace's websites this is (src/lib/sites/keys.ts): every save, publish and History call names it.
  const siteKey = initial.site.key;
  const doc = state.doc;
  const data = initial.site.data;
  const readOnly = !initial.mayEdit;
  const pro = initial.edition === "pro";
  const business = initial.business;
  const [pageId, setPageId] = useState(() => doc.pages.find((p) => p.slug === "home")?.id ?? doc.pages[0]!.id);
  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0]!;
  const [productSlug, setProductSlug] = useState(data.products[0]?.slug ?? "");
  const product = page.kind === "product" ? (data.products.find((p) => p.slug === productSlug) ?? data.products[0] ?? null) : null;
  const [device, setDevice] = useState<Device>("desktop");
  const [selection, setSelection] = useState<Selection>(NOTHING);
  const [view, setView] = useState<View>(openNote ? "notes" : "elements");
  const [panelOpen, setPanelOpen] = useState(true);
  const [navOpen, setNavOpen] = useState(false);
  /** A Deskzo AI suggestion on the canvas, not applied yet: what it would make, and which sections it changes. */
  const [aiPreview, setAiPreview] = useState<AiPreview | null>(null);
  /** The team's notes on the draft (./notes.tsx): the count in the top bar, the markers on the canvas, the Notes panel. */
  const notes = useSiteNotes(siteKey, view === "notes");
  const [message, setMessage] = useState("");

  // ─── Saving ────────────────────────────────────────────────────────────────────────────────────────────
  const [save, setSave] = useState<SaveState>("saved");
  const [saveError, setSaveError] = useState<{ error: string; issues?: CmsIssue[] } | null>(null);
  const [savedAt, setSavedAt] = useState<Date>(new Date(initial.site.draftSavedAt));
  const version = useRef(initial.site.draftVersion);
  const savedJson = useRef(JSON.stringify(initial.site.doc));
  const latest = useRef(doc);
  const inflight = useRef<Promise<boolean> | null>(null);
  const timer = useRef<number | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>(initial.history);
  const [publishNeeds, setPublishNeeds] = useState(initial.site.publishNeeds);
  const [live, setLive] = useState(initial.site.live);

  const refreshHistory = useCallback(async () => {
    const out = await loadStudioHistory(siteKey);
    if (out.ok) setHistory(out.data);
  }, []);

  /** Saves what is on screen now. True when it is saved (or there was nothing to save). */
  const flush = useCallback(async (label?: string): Promise<boolean> => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    // One save at a time: two that waited on the same save would otherwise both send the version it started from,
    // and the second be refused as "changed elsewhere".
    while (inflight.current) await inflight.current;
    const current = latest.current;
    const json = JSON.stringify(current);
    if (json === savedJson.current && !label) return true;
    setSave("saving");
    const run = saveStudio(current, version.current, label, siteKey).then(
      (res) => {
        if (res.ok) {
          version.current = res.data.draftVersion;
          savedJson.current = json;
          setSavedAt(new Date(res.data.savedAt));
          setSaveError(null);
          setSave(JSON.stringify(latest.current) === json ? "saved" : "pending");
          return true;
        }
        setSaveError({ error: res.error, issues: res.issues });
        setSave(res.conflict ? "conflict" : "error");
        return false;
      },
      () => {
        setSaveError({ error: "Couldn't reach Deskzo. Your changes are kept here and saved when the connection is back." });
        setSave("error");
        return false;
      },
    );
    inflight.current = run;
    const ok = await run;
    inflight.current = null;
    return ok;
  }, []);

  useEffect(() => {
    latest.current = doc;
    if (readOnly) return;
    if (JSON.stringify(doc) === savedJson.current) {
      if (!inflight.current) setSave((s) => (s === "pending" ? "saved" : s));
      return;
    }
    setSave((s) => (s === "conflict" ? s : "pending"));
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      void flush();
    }, SAVE_AFTER_MS);
  }, [doc, flush, readOnly]);

  // Leaving with changes not saved yet asks first; hiding the tab saves at once.
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (JSON.stringify(latest.current) !== savedJson.current) e.preventDefault();
    };
    const hidden = () => {
      if (document.visibilityState === "hidden" && !readOnly) void flush();
    };
    window.addEventListener("beforeunload", before);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("beforeunload", before);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [flush, readOnly]);

  // ─── Changing ──────────────────────────────────────────────────────────────────────────────────────────
  const edit: Edit = useCallback(
    (fn, key) => {
      if (readOnly) return;
      setAiPreview(null);
      dispatch({ type: "change", doc: fn(latest.current), key, at: Date.now() });
    },
    [readOnly],
  );

  const announce = useCallback((m: string) => {
    setMessage("");
    window.requestAnimationFrame(() => setMessage(m));
  }, []);

  // A Deskzo AI suggestion on screen was made from the draft as it was: any change to the draft drops it.
  const undo = useCallback(() => {
    setAiPreview(null);
    dispatch({ type: "undo" });
  }, []);
  const redo = useCallback(() => {
    setAiPreview(null);
    dispatch({ type: "redo" });
  }, []);

  function select(s: Selection) {
    setSelection(s);
    if (s.section) setView("edit");
    else if (s.chrome) setView("site");
    else setView((v) => (v === "edit" ? "elements" : v));
    setPanelOpen(true);
  }

  /** Notes for a section: its marker on the canvas was clicked. */
  function openNotes(sectionId: string) {
    setSelection({ section: sectionId, field: null, chrome: null });
    setView("notes");
    setPanelOpen(true);
  }

  function moveBy(id: string, by: -1 | 1) {
    const at = findSection(latest.current, id);
    if (!at) return;
    edit((d) => moveSection(d, id, at.index + by));
    announce(`${sectionDef(at.section.type).label} moved to position ${Math.max(1, Math.min(at.page.sections.length, at.index + by + 1))} of ${at.page.sections.length}.`);
  }
  function duplicate(id: string) {
    const out = duplicateSection(latest.current, id);
    edit(() => out.doc);
    setSelection({ section: out.id, field: null, chrome: null });
    announce("Section duplicated.");
  }
  function toggleHidden(id: string) {
    const at = findSection(latest.current, id);
    if (!at) return;
    edit((d) => updateSection(d, id, (s) => ({ ...s, hidden: s.hidden ? undefined : true })));
    announce(at.section.hidden ? `${sectionDef(at.section.type).label} shown.` : `${sectionDef(at.section.type).label} hidden. It stays in the draft.`);
  }
  function remove(id: string) {
    const at = findSection(latest.current, id);
    if (!at) return;
    const after = removeSection(latest.current, id);
    edit(() => after);
    select(NOTHING);
    const label = sectionDef(at.section.type).label;
    toast.info(`${label} deleted.`, { action: { label: "Undo", onClick: () => latest.current === after && dispatch({ type: "undo" }) } });
    announce(`${label} deleted. Undo brings it back.`);
  }
  /** Adds a fresh section of `type`, or a copy of a saved one (`from`), with an id of its own. */
  function add(type: string, index?: number, from?: Section) {
    if (!isSectionType(type) || readOnly) return;
    const def = sectionDef(type);
    if (!pro && sectionIsPro(type)) {
      toast.info(`${def.label} is in Pro plans.`);
      return;
    }
    if ((def.only && def.only !== page.kind) || (def.single && page.sections.some((s) => s.type === type))) {
      toast.info(def.single ? `This page has one ${def.label.toLowerCase()} already.` : `${def.label} only goes on the product page.`);
      return;
    }
    const fresh: Section = from ? { ...structuredClone(from), id: freshSection(type).id, hidden: undefined } : freshSection(type);
    // Dropped on the canvas: at that place. Clicked in the library: after the selected section, or at the end.
    const after = index !== undefined ? (index === 0 ? null : (page.sections[index - 1]?.id ?? undefined)) : selection.section && page.sections.some((s) => s.id === selection.section) ? selection.section : undefined;
    edit((d) => insertSection(d, page.id, fresh, after));
    select({ section: fresh.id, field: null, chrome: null });
    announce(`${def.label} added.`);
  }

  // Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y, except while typing, where the field's own undo is meant.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if (typing || !(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((k === "z" && e.shiftKey) || k === "y") {
        e.preventDefault();
        redo();
      } else if (k === "s") {
        e.preventDefault();
        void flush();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo, flush]);

  // ─── History and publishing ────────────────────────────────────────────────────────────────────────────
  const [publishOpen, setPublishOpen] = useState(false);

  async function restore(entry: HistoryEntry) {
    if (!(await flush())) return;
    const out = await restoreStudio(entry.kind === "revision" ? { revisionId: entry.id } : { snapshotId: entry.id }, version.current, siteKey);
    if (!out.ok) {
      toast.error(out.error);
      return;
    }
    const fresh = await loadStudioEditor(siteKey);
    if (!fresh) return;
    version.current = fresh.site.draftVersion;
    savedJson.current = JSON.stringify(fresh.site.doc);
    latest.current = fresh.site.doc;
    dispatch({ type: "replace", doc: fresh.site.doc });
    setHistory(fresh.history);
    setSelection(NOTHING);
    setSave("saved");
    setView("elements");
    toast.success("The draft is back as it was. Undo returns to what you had.");
  }

  /** Keeps a copy in History labelled `label`, then puts `next` in the draft (an AI edit being applied). */
  const applyWithCopy = useCallback(
    async (next: SiteDoc, label: string) => {
      if (!(await flush(label))) return false;
      dispatch({ type: "change", doc: next, at: Date.now() });
      void refreshHistory();
      return true;
    },
    [flush, refreshHistory],
  );

  const selectedSection = selection.section ? page.sections.find((s) => s.id === selection.section) : undefined;
  const canvasSelection = selectedSection || selection.chrome ? selection : NOTHING;

  const saveText = useMemo(() => {
    if (readOnly) return "View only";
    if (save === "saving") return "Saving…";
    if (save === "pending") return "Unsaved changes";
    if (save === "error") return "Not saved";
    if (save === "conflict") return "Changed elsewhere";
    return `Draft saved ${savedAt.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}`;
  }, [save, savedAt, readOnly]);

  const previewBase = sitePreviewBase(siteKey);
  const previewHref = page.kind === "product" && product ? `${previewBase}/${page.slug}/${product.slug}` : `${previewBase}${page.slug === "home" ? "" : `/${page.slug}`}`;
  const shown: View = view === "edit" && !selectedSection ? "elements" : view;
  const toggleView = (v: View) => setView((cur) => (cur === v ? "elements" : v));

  async function saveByHand() {
    if (await flush("Saved by you")) {
      void refreshHistory();
      toast.success("Draft saved. A copy is kept in History.");
    }
  }

  return (
    <div className="fixed inset-0 flex flex-col bg-bg text-text">
      <p className="sr-only" role="status" aria-live="polite">
        {message}
      </p>

      {/* ─── The top bar: where you are, the screen size, and the tools ─── */}
      <header className="flex h-14 shrink-0 items-center gap-1.5 border-b border-line bg-surface px-2 sm:gap-2 sm:px-3">
        <a href={`/site${siteQuery(siteKey)}`} title="Back to the Website admin" aria-label="Back to the Website admin" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface-sunken hover:text-text">
          <ArrowLeft className="h-4 w-4" />
        </a>
        <button type="button" onClick={() => setPanelOpen((o) => !o)} aria-pressed={panelOpen} title={panelOpen ? "Hide the panel" : "Show the panel"} aria-label={panelOpen ? "Hide the panel" : "Show the panel"} className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface-sunken hover:text-text md:hidden">
          {panelOpen ? <PanelLeftClose className="h-4 w-4" /> : <PanelLeftOpen className="h-4 w-4" />}
        </button>
        <div className="hidden min-w-0 max-w-[15rem] sm:block">
          <p className="flex items-center gap-1.5 truncate text-sm font-semibold leading-tight text-text">
            <span className="truncate">{doc.name || "Your website"}</span>
            <span className={`shrink-0 rounded px-1 text-[10px] font-bold uppercase leading-4 ${pro ? "bg-violet-600 text-white" : "bg-surface-sunken text-muted ring-1 ring-line"}`} title={`The editor's ${EDITION_LABEL[initial.edition]} edition`}>
              {EDITION_LABEL[initial.edition]}
            </span>
          </p>
          <p className="flex items-center gap-1 truncate text-xs leading-tight text-muted" aria-live="polite">
            {save === "saving" ? <Loader2 className="h-3 w-3 shrink-0 animate-spin" aria-hidden="true" /> : save === "saved" ? <Check className="h-3 w-3 shrink-0 text-success" aria-hidden="true" /> : save === "error" || save === "conflict" ? <CloudOff className="h-3 w-3 shrink-0 text-danger" aria-hidden="true" /> : null}
            <span className="truncate">
              {saveText} · {live ? `live: version ${live.number}` : "not published yet"}
            </span>
          </p>
        </div>
        <label htmlFor="editor-page" className="sr-only">
          Page on the canvas
        </label>
        <select
          id="editor-page"
          value={page.id}
          onChange={(e) => {
            setPageId(e.target.value);
            setSelection(NOTHING);
          }}
          className="h-8 min-w-0 max-w-40 shrink rounded-md border border-line-strong bg-surface px-2 text-[13px] font-medium"
        >
          {doc.pages.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title || "Untitled"}
            </option>
          ))}
        </select>
        {page.kind === "product" && data.products.length > 1 && (
          <select aria-label="Product shown on the canvas" value={product?.slug ?? ""} onChange={(e) => setProductSlug(e.target.value)} className="hidden h-8 max-w-36 rounded-md border border-line-strong bg-surface px-2 text-[13px] xl:block">
            {data.products.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.name}
              </option>
            ))}
          </select>
        )}

        <div className="flex min-w-0 flex-1 justify-center">
          <DeviceIcons device={device} onChange={setDevice} />
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <IconBtn label="Undo (Ctrl+Z)" onClick={undo} disabled={readOnly || state.past.length === 0}>
            <Undo2 className="h-4 w-4" />
          </IconBtn>
          <IconBtn label="Redo (Ctrl+Shift+Z)" onClick={redo} disabled={readOnly || state.future.length === 0}>
            <Redo2 className="h-4 w-4" />
          </IconBtn>
          <span className="mx-1 hidden h-5 w-px bg-line sm:block" aria-hidden="true" />
          <IconBtn label="Navigator" pressed={navOpen} onClick={() => setNavOpen((o) => !o)}>
            <Layers3 className="h-4 w-4" />
          </IconBtn>
          <IconBtn label="Pages" pressed={shown === "pages"} onClick={() => toggleView("pages")}>
            <FileText className="h-4 w-4" />
          </IconBtn>
          <IconBtn
            label="Site design: colours, fonts, header and footer"
            pressed={shown === "site"}
            onClick={() => {
              if (shown !== "site") setSelection(NOTHING);
              toggleView("site");
            }}
          >
            <Palette className="h-4 w-4" />
          </IconBtn>
          <IconBtn label="History" pressed={shown === "history"} onClick={() => toggleView("history")}>
            <History className="h-4 w-4" />
          </IconBtn>
          <span className="relative inline-flex">
            <IconBtn label={notes.open ? `Notes: ${notes.open} open` : "Notes"} pressed={shown === "notes"} onClick={() => toggleView("notes")}>
              <MessageSquare className="h-4 w-4" />
            </IconBtn>
            {notes.open > 0 && (
              <span aria-hidden="true" className="pointer-events-none absolute right-0.5 top-0.5 min-w-4 rounded-full bg-amber-400 px-1 text-center text-[10px] font-bold leading-4 text-black">
                {notes.open > 99 ? "99+" : notes.open}
              </span>
            )}
          </span>
          {!readOnly && (
            <IconBtn label="Deskzo AI" pressed={shown === "ai"} onClick={() => toggleView("ai")}>
              <Sparkles className="h-4 w-4" />
            </IconBtn>
          )}
          <a href={previewHref} target="_blank" rel="noopener" onClick={() => void flush()} title="Preview the draft" aria-label="Preview the draft (opens a new tab)" className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted hover:bg-surface-sunken hover:text-text">
            <Eye className="h-4 w-4" />
          </a>
          {!readOnly && (
            <button type="button" onClick={() => void saveByHand()} title="Save draft (Ctrl+S)" className="ml-1 inline-flex h-9 items-center gap-1.5 rounded-md border border-line-strong px-2.5 text-[13px] font-medium text-text hover:bg-surface-sunken">
              <Save className="h-4 w-4" aria-hidden="true" />
              <span className="hidden lg:inline">Save draft</span>
              <span className="sr-only lg:hidden">Save draft</span>
            </button>
          )}
          {initial.mayPublish && (
            <button type="button" onClick={() => setPublishOpen(true)} className="ml-1 inline-flex h-9 items-center rounded-md bg-brand px-3 text-[13px] font-semibold text-brand-contrast hover:brightness-110">
              Publish
            </button>
          )}
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        {/* ─── The panel: the library, or the settings of what is selected ─── */}
        <aside aria-label="Editor panel" className={`${panelOpen ? "flex" : "hidden md:flex"} absolute inset-y-0 left-0 z-30 w-[18rem] shrink-0 flex-col border-r border-line bg-surface shadow-xl md:static md:shadow-none xl:w-[20rem]`}>
          {shown === "edit" && selectedSection ? (
            <PanelHead title={`Edit ${sectionDef(selectedSection.type).label}`}>
              <IconBtn small label="Select the whole section" disabled={!selection.field} onClick={() => setSelection({ ...selection, field: null })}>
                <ArrowUpToLine className="h-4 w-4" />
              </IconBtn>
              {!readOnly && (
                <IconBtn small label="Add a section below this one" onClick={() => setView("elements")}>
                  <Plus className="h-4 w-4" />
                </IconBtn>
              )}
              <IconBtn
                small
                label="Close the settings"
                onClick={() => {
                  setSelection(NOTHING);
                  setView("elements");
                }}
              >
                <X className="h-4 w-4" />
              </IconBtn>
            </PanelHead>
          ) : shown !== "elements" && shown !== "edit" ? (
            <PanelHead title={PANEL_TITLE[shown]}>
              <IconBtn small label={`Close ${PANEL_TITLE[shown]}`} onClick={() => setView("elements")}>
                <X className="h-4 w-4" />
              </IconBtn>
            </PanelHead>
          ) : null}

          <div className="flex min-h-0 flex-1 flex-col">
            {shown === "elements" && (
              <div className="min-h-0 flex-1 overflow-y-auto">
                <Library page={page} onAdd={(t) => add(t)} onAddSaved={(sec) => add(sec.type, undefined, sec)} readOnly={readOnly} pro={pro} installed={business.installed} off={featuresOff} featuresHref={`/site/features${siteQuery(siteKey)}`} />
                <Shortcuts />
              </div>
            )}
            {shown === "edit" && selectedSection && <SectionPanel key={selectedSection.id} section={selectedSection} doc={doc} data={data} device={device} setDevice={setDevice} selection={canvasSelection} edit={edit} pro={pro} proHref={plansHref} off={featuresOff} />}
            {shown === "site" && <SitePanel doc={doc} data={data} selection={canvasSelection} edit={edit} off={featuresOff} />}
            {shown === "pages" && (
              <div className="min-h-0 flex-1 overflow-y-auto">
                <Pages
                  doc={doc}
                  page={page}
                  setPageId={(id) => {
                    setPageId(id);
                    setSelection(NOTHING);
                  }}
                  edit={edit}
                  announce={announce}
                  readOnly={readOnly}
                  pro={pro}
                />
              </div>
            )}
            {shown === "history" && <HistoryView entries={history} onRestore={restore} mayPublish={initial.mayPublish} readOnly={readOnly} undo={undo} redo={redo} canUndo={state.past.length > 0} canRedo={state.future.length > 0} steps={state.past.length} />}
            {shown === "ai" && !readOnly && !pro && <ProPanel plansHref={plansHref} />}
            {shown === "ai" && !readOnly && pro && <AiPanel siteKey={siteKey} doc={doc} data={data} page={page} selection={canvasSelection} preview={aiPreview} onPreview={setAiPreview} onApply={applyWithCopy} onUndo={undo} canUndo={state.past.length > 0} onSelect={setSelection} />}
            {shown === "notes" && (
              <NotesPanel
                siteKey={siteKey}
                doc={doc}
                page={page}
                selection={canvasSelection}
                notes={notes}
                focusNote={openNote}
                onJump={(id, sectionId) => {
                  setPageId(id);
                  setSelection(sectionId ? { section: sectionId, field: null, chrome: null } : NOTHING);
                }}
              />
            )}
          </div>
        </aside>

        {/* ─── The canvas ─── */}
        <div className="flex min-w-0 flex-1 flex-col">
          {(save === "error" || save === "conflict") && saveError && (
            <div role="alert" className="flex shrink-0 items-start gap-2 border-b border-danger/30 bg-danger-bg px-4 py-2 text-[13px] text-danger">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{saveError.error}</p>
                {saveError.issues?.slice(0, 4).map((i) => (
                  <p key={`${i.path}${i.message}`}>{i.message}</p>
                ))}
              </div>
              {save === "conflict" ? (
                <button type="button" onClick={() => window.location.reload()} className="shrink-0 font-semibold underline">
                  Reload
                </button>
              ) : (
                <button type="button" onClick={() => void flush()} className="shrink-0 font-semibold underline">
                  Try again
                </button>
              )}
            </div>
          )}
          {aiPreview && (
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-brand/30 bg-brand/10 px-4 py-2 text-[13px] text-text" role="status">
              <Sparkles className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                {aiPreview.showing === "after" ? "Showing Deskzo AI's suggestion. Nothing has changed yet." : "Showing the page as it is now."} Apply or reject it in the panel.
              </span>
              <div role="group" aria-label="Compare" className="inline-flex rounded-md border border-line-strong bg-surface p-0.5">
                {(["before", "after"] as const).map((w) => (
                  <button key={w} type="button" aria-pressed={aiPreview.showing === w} onClick={() => setAiPreview({ ...aiPreview, showing: w })} className={`h-7 rounded px-2.5 text-xs font-medium ${aiPreview.showing === w ? "bg-brand text-brand-contrast" : "text-muted hover:text-text"}`}>
                    {w === "before" ? "Before" : "After"}
                  </button>
                ))}
              </div>
            </div>
          )}

          <main className="min-h-0 flex-1">
            <Canvas
              doc={aiPreview?.showing === "after" ? aiPreview.doc : doc}
              data={data}
              page={(aiPreview?.showing === "after" ? aiPreview.doc : doc).pages.find((p) => p.id === page.id) ?? page}
              product={product}
              device={device}
              selection={aiPreview ? NOTHING : canvasSelection}
              marked={aiPreview?.touched}
              locked={!!aiPreview}
              // With Notes open, a click picks the section a new note goes on; the panel stays.
              onSelect={shown === "notes" ? setSelection : select}
              notes={aiPreview ? undefined : notes.bySection}
              onNotes={openNotes}
              onMove={moveBy}
              onDuplicate={duplicate}
              onToggleHidden={toggleHidden}
              onDelete={remove}
              onEdit={(id) => select({ section: id, field: null, chrome: null })}
              onDropSection={(t, i) => add(t, i)}
              business={business}
            />
          </main>
        </div>

        {/* ─── The Navigator, docked on the right ─── */}
        {navOpen && (
          <aside aria-label="Navigator" className="absolute inset-y-0 right-0 z-30 flex w-[17rem] shrink-0 flex-col border-l border-line bg-surface shadow-xl lg:static lg:shadow-none">
            <PanelHead title="Navigator">
              <IconBtn small label="Close the Navigator" onClick={() => setNavOpen(false)}>
                <X className="h-4 w-4" />
              </IconBtn>
            </PanelHead>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <Layers doc={doc} page={page} selection={canvasSelection} onSelect={setSelection} onEdit={(id) => select({ section: id, field: null, chrome: null })} edit={edit} onDuplicate={duplicate} onToggleHidden={toggleHidden} onDelete={remove} announce={announce} readOnly={readOnly} onAddClick={() => setView("elements")} />
            </div>
          </aside>
        )}
      </div>

      <PublishDialog
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        publishNeeds={publishNeeds}
        plansHref={plansHref}
        flush={flush}
        version={version}
        siteKey={siteKey}
        onPublished={(number, revisionId) => {
          setLive({ revisionId, number, publishedAt: new Date() });
          setPublishNeeds(null);
          void refreshHistory();
        }}
        onShowIssue={(sectionId) => {
          const at = sectionId ? findSection(latest.current, sectionId) : null;
          if (at) {
            setPageId(at.page.id);
            select({ section: sectionId, field: null, chrome: null });
          }
          setPublishOpen(false);
        }}
      />
    </div>
  );
}

/** Deskzo AI on Basic: what Pro adds, and where the plans are. */
function ProPanel({ plansHref }: { plansHref: string }) {
  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-[13px]">
      <p className="font-semibold text-text">Deskzo AI edits are in Pro plans.</p>
      <p className="text-muted">Pro adds:</p>
      <ul className="list-disc space-y-1 pl-5 text-text">
        {PRO_FEATURES.map((f) => (
          <li key={f.key}>{f.label}</li>
        ))}
      </ul>
      {plansHref && (
        <a href={plansHref} className="inline-flex h-9 items-center rounded-md bg-violet-600 px-3 text-[13px] font-semibold text-white hover:bg-violet-700">
          See Pro plans
        </a>
      )}
    </div>
  );
}

const PANEL_TITLE: Record<Exclude<View, "elements" | "edit">, string> = { site: "Site design", pages: "Pages", history: "History", ai: "Deskzo AI", notes: "Notes" };

function PanelHead({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex h-12 shrink-0 items-center gap-1 border-b border-line pl-4 pr-1.5">
      <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-text">{title}</h2>
      {children}
    </div>
  );
}

const DEVICE_ICON = { desktop: Monitor, tablet: Tablet, mobile: Smartphone } as const;

/** The screen the canvas is drawn for, as three icons in the middle of the top bar. */
function DeviceIcons({ device, onChange }: { device: Device; onChange: (d: Device) => void }) {
  return (
    <div role="group" aria-label="Screen size on the canvas" className="inline-flex rounded-lg border border-line bg-surface-sunken p-0.5">
      {(["desktop", "tablet", "mobile"] as const).map((d) => {
        const I = DEVICE_ICON[d];
        return (
          <button key={d} type="button" aria-pressed={device === d} title={DEVICE_LABEL[d]} aria-label={DEVICE_LABEL[d]} onClick={() => onChange(d)} className={`inline-flex h-8 w-9 items-center justify-center rounded-md ${device === d ? "bg-brand text-brand-contrast shadow-sm" : "text-muted hover:text-text"}`}>
            <I className="h-4 w-4" />
          </button>
        );
      })}
    </div>
  );
}

function Shortcuts() {
  return (
    <details className="mx-3 mb-4 rounded-md border border-line text-[13px]">
      <summary className="cursor-pointer px-3 py-2 font-medium text-muted hover:text-text">Keyboard shortcuts</summary>
      <dl className="space-y-1 px-3 pb-3">
        {[
          ["Undo", "Ctrl + Z"],
          ["Redo", "Ctrl + Shift + Z"],
          ["Save draft", "Ctrl + S"],
          ["Move a section (Navigator)", "Alt + ↑ / ↓"],
        ].map(([what, keys]) => (
          <div key={what} className="flex justify-between gap-3">
            <dt className="text-text">{what}</dt>
            <dd className="font-mono text-xs text-muted">{keys}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function IconBtn({ label, onClick, disabled, pressed, small, children }: { label: string; onClick: () => void; disabled?: boolean; pressed?: boolean; small?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={pressed} onClick={onClick} disabled={disabled} className={`inline-flex ${small ? "h-8 w-8" : "h-9 w-9"} items-center justify-center rounded-md disabled:opacity-35 ${pressed ? "bg-brand/10 text-brand" : "text-muted hover:bg-surface-sunken hover:text-text"}`}>
      {children}
    </button>
  );
}

function when(d: Date): string {
  return new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

function HistoryView({ entries, onRestore, mayPublish, readOnly, undo, redo, canUndo, canRedo, steps }: { entries: HistoryEntry[]; onRestore: (e: HistoryEntry) => Promise<void>; mayPublish: boolean; readOnly: boolean; undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean; steps: number }) {
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
      <section className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Actions</h3>
        <p className="text-[13px] text-muted">{steps ? `${steps} change${steps === 1 ? "" : "s"} since the editor opened.` : "No changes since the editor opened."}</p>
        <div className="flex gap-2">
          <button type="button" disabled={readOnly || !canUndo} onClick={undo} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line-strong px-2.5 text-[13px] font-medium hover:bg-surface-sunken disabled:opacity-40">
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> Undo
          </button>
          <button type="button" disabled={readOnly || !canRedo} onClick={redo} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line-strong px-2.5 text-[13px] font-medium hover:bg-surface-sunken disabled:opacity-40">
            <Redo2 className="h-3.5 w-3.5" aria-hidden="true" /> Redo
          </button>
        </div>
      </section>
      <section className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Revisions</h3>
        <p className="text-xs text-muted">Copies of the draft, kept as you work and before every Deskzo AI change, and every published version. Bringing one back changes the draft only. The live site stays until you publish, and products, prices and hours are never touched.</p>
        <ul className="divide-y divide-line rounded-lg border border-line">
          {entries.map((e) => (
            <li key={`${e.kind}-${e.id}`} className="flex items-center gap-2 px-2.5 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-text">{e.kind === "revision" ? `Published version ${e.number}${e.live ? " (live)" : ""}` : (e.label ?? "Draft, saved automatically")}</p>
                <p className="text-xs text-muted">{when(e.at)}</p>
              </div>
              {!readOnly && (e.kind === "snapshot" || mayPublish) && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={async () => {
                    setBusy(e.id);
                    await onRestore(e);
                    setBusy(null);
                  }}
                  className="inline-flex h-7 shrink-0 items-center rounded-md border border-line-strong px-2 text-xs font-medium hover:bg-surface-sunken disabled:opacity-50"
                >
                  {busy === e.id ? "Bringing back…" : "Bring back"}
                </button>
              )}
            </li>
          ))}
          {entries.length === 0 && <li className="px-2.5 py-3 text-[13px] text-muted">Nothing yet. Copies appear here as you edit.</li>}
        </ul>
      </section>
    </div>
  );
}

function PublishDialog({
  open,
  onClose,
  publishNeeds,
  plansHref,
  flush,
  version,
  siteKey,
  onPublished,
  onShowIssue,
}: {
  open: boolean;
  onClose: () => void;
  publishNeeds: string | null;
  plansHref: string;
  flush: () => Promise<boolean>;
  version: React.RefObject<number>;
  siteKey: string;
  onPublished: (number: number, revisionId: string) => void;
  onShowIssue: (sectionId: string | null) => void;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [issues, setIssues] = useState<CmsIssue[]>([]);
  const [error, setError] = useState("");
  const [done, setDone] = useState<number | null>(null);

  async function publish() {
    setBusy(true);
    setError("");
    setIssues([]);
    if (!(await flush())) {
      setBusy(false);
      setError("Save the draft first: it has a problem shown at the top of the editor.");
      return;
    }
    const out = await publishStudio(version.current, note, siteKey);
    setBusy(false);
    if (!out.ok) {
      setError(out.error);
      setIssues(out.issues ?? []);
      return;
    }
    setDone(out.data.number);
    onPublished(out.data.number, out.data.revisionId);
  }

  return (
    <Dialog
      open={open}
      onClose={() => {
        setDone(null);
        onClose();
      }}
      title={done ? "Published" : "Publish your website"}
    >
      {done ? (
        <div className="space-y-3">
          <p className="text-sm text-text">Version {done} is live. Visitors see it from now on; the draft carries on from here.</p>
        </div>
      ) : publishNeeds === "plan" ? (
        <div className="space-y-3">
          <p className="text-sm text-text">This is a premium design. Choose a plan for it before it goes live. Your draft stays exactly as it is, and you can keep editing it in the meantime.</p>
          <a href={plansHref} className="inline-flex h-9 items-center rounded-md bg-brand px-3 text-sm font-semibold text-brand-contrast">
            See plans for this design
          </a>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted">Visitors see the draft as it is now. Your products, prices and hours are already live and don&apos;t change.</p>
          <div className="space-y-1">
            <label htmlFor="publish-note" className="text-[13px] font-medium text-text">
              A note for History (optional)
            </label>
            <Textarea id="publish-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="New summer collection" />
          </div>
          {error && (
            <div role="alert" className="space-y-1 rounded-md bg-danger-bg px-3 py-2 text-[13px] text-danger">
              <p className="font-medium">{error}</p>
              {issues.slice(0, 8).map((i) => (
                <p key={`${i.path}${i.message}`}>
                  {i.message}{" "}
                  {i.blockId && (
                    <button type="button" className="font-semibold underline" onClick={() => onShowIssue(i.blockId ?? null)}>
                      Show me
                    </button>
                  )}
                </p>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="inline-flex h-9 items-center rounded-md border border-line-strong px-3 text-sm font-medium hover:bg-surface-sunken">
              Not yet
            </button>
            <button type="button" onClick={publish} disabled={busy} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-brand px-3 text-sm font-semibold text-brand-contrast disabled:opacity-50">
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Publish now
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
