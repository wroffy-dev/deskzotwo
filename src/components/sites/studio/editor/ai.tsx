"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, Loader2, Sparkles, Undo2, X } from "lucide-react";
import { proposeStudioEdit, studioAiStatus, type StudioAiStatus } from "@/actions/site-studio";
import type { SiteData } from "@/lib/sites/studio/data";
import type { DocDiff, FieldChange } from "@/lib/sites/studio/ops";
import type { EditTarget } from "@/lib/sites/studio/ai";
import { COLOR_LABELS, FONT_LABELS, findSectionType, sectionDef, sectionTitle, type DocPage, type SectionType, type SiteDoc } from "@/lib/sites/studio/schema";
import type { Selection } from "@/components/sites/studio/editor/state";

/**
 * Deskzo AI in the editor's panel. Choose what may change (the element clicked, its section, the page or the whole
 * site), say what you want, and Deskzo AI proposes a change (src/lib/sites/studio/ai.ts). The canvas then shows it —
 * Before and After, the sections it touches outlined, nothing selectable — and this panel lists what changes. Apply
 * keeps a copy of the draft in History first and puts the change in the draft (one step of Undo); Reject drops it.
 * Nothing is published, and prices, stock, bookings and payments are out of its reach.
 */

export type AiPreview = {
  /** The draft the proposal was made from: if the draft changes meanwhile, the proposal is dropped. */
  base: SiteDoc;
  doc: SiteDoc;
  touched: string[];
  showing: "before" | "after";
};

type Proposal = { summary: string; notes: string[]; after: SiteDoc; diff: DocDiff; touched: string[]; standIn: boolean };

const EXAMPLES = [
  { text: "Make this hero more premium", wants: "section" },
  { text: "Rewrite this section in Hindi", wants: "section" },
  { text: "Add a cake pickup FAQ above the footer", wants: "page" },
] as const;

function shown(v: unknown): string {
  if (v === undefined || v === null || v === "") return "—";
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "On" : "Off";
  if (typeof v === "object" && v && "label" in v && typeof (v as { label: unknown }).label === "string") return (v as { label: string }).label;
  if (Array.isArray(v)) return `${v.length} item${v.length === 1 ? "" : "s"}`;
  return JSON.stringify(v);
}

const STYLE_LABEL: Record<string, string> = { tone: "Background", bg: "Own background", fg: "Own text colour", width: "Width", layout: "Layout", headingFont: "Heading font" };
const TONE_WORDS: Record<string, string> = { base: "Page", surface: "Panel", accent: "Brand", inverse: "Dark" };
const WIDTH_WORDS: Record<string, string> = { narrow: "Narrow", normal: "Normal", wide: "Wide", full: "Edge to edge" };

/** A change in words: "Question 2 › Answer", "Heading font", with its values as the editor names them. */
function describe(c: FieldChange, type: SectionType | null, style: boolean): { label: string; before: string; after: string } {
  const def = type ? sectionDef(type) : null;
  if (style) {
    const name = (v: unknown) => {
      if (v === undefined || v === null) return "As designed";
      if (c.path === "layout") return def?.layouts.find((l) => l.value === v)?.label ?? String(v);
      if (c.path === "headingFont") return FONT_LABELS[v as keyof typeof FONT_LABELS] ?? String(v);
      if (c.path === "tone") return TONE_WORDS[String(v)] ?? String(v);
      if (c.path === "width") return WIDTH_WORDS[String(v)] ?? String(v);
      return shown(v);
    };
    return { label: STYLE_LABEL[c.path] ?? c.path, before: name(c.before), after: name(c.after) };
  }
  if (!def) {
    const key = c.path.split(".").pop() ?? c.path;
    const label = (COLOR_LABELS as Record<string, string>)[key] ?? (key === "heading" ? "Heading font" : key === "body" ? "Text font" : key);
    return { label, before: shown(c.before), after: shown(c.after) };
  }
  const m = c.path.match(/^([a-zA-Z]+)(?:\[(\d+)\])?(?:\.([a-zA-Z]+))?/);
  const field = m ? def.fields.find((f) => f.key === m[1]) : undefined;
  let label = field?.label ?? c.path;
  if (field?.kind === "list" && m?.[2] !== undefined) {
    label = `${field.itemLabel} ${Number(m[2]) + 1}`;
    const sub = m[3] ? field.fields.find((g) => g.key === m[3]) : undefined;
    if (sub) label += ` › ${sub.label}`;
  } else if (field?.kind === "action" && m?.[3]) label += m[3] === "label" ? " › Words" : " › Link";
  return { label, before: shown(c.before), after: shown(c.after) };
}

function Change({ c, type, style }: { c: FieldChange; type: SectionType | null; style?: boolean }) {
  const d = describe(c, type, !!style);
  return (
    <li className="space-y-0.5">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{d.label}</p>
      <p className="line-clamp-2 text-xs text-muted line-through decoration-muted/60">
        <span className="sr-only">Before: </span>
        {d.before}
      </p>
      <p className="line-clamp-3 text-xs text-text">
        <span className="sr-only">After: </span>
        {d.after}
      </p>
    </li>
  );
}

export function AiPanel({
  siteKey,
  doc,
  page,
  selection,
  preview,
  onPreview,
  onApply,
  onUndo,
  onSelect,
}: {
  /** Which of the workspace's websites (src/lib/sites/keys.ts). */
  siteKey: string;
  doc: SiteDoc;
  data: SiteData;
  page: DocPage;
  selection: Selection;
  preview: AiPreview | null;
  onPreview: (p: AiPreview | null) => void;
  onApply: (next: SiteDoc, label: string) => Promise<boolean>;
  onUndo: () => void;
  canUndo: boolean;
  onSelect: (s: Selection) => void;
}) {
  const id = useId();
  const [status, setStatus] = useState<StudioAiStatus | null>(null);
  const section = selection.section ? page.sections.find((s) => s.id === selection.section) : undefined;
  const field = section && selection.field ? sectionDef(section.type).fields.find((f) => f.key === selection.field!.split(".")[0]) : undefined;
  const [kind, setKind] = useState<EditTarget["kind"]>(section ? "section" : "page");
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [applied, setApplied] = useState<{ doc: SiteDoc; summary: string } | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let live = true;
    void studioAiStatus().then((s) => live && setStatus(s));
    return () => {
      live = false;
    };
  }, []);

  // Leaving the panel drops a proposal not applied, so the canvas is the draft again.
  useEffect(() => () => onPreview(null), [onPreview]);

  // The selection moved: the target follows it, unless the page or site was chosen on purpose.
  const [lastSel, setLastSel] = useState(selection.section);
  if (lastSel !== selection.section) {
    setLastSel(selection.section);
    if (kind === "element" || kind === "section") setKind(selection.section ? "section" : "page");
  }
  // The editor drops the preview when the draft changes under it (an undo): the proposal goes with it.
  const current = proposal && preview && preview.base === doc ? proposal : null;

  const target: EditTarget | null =
    kind === "site" ? { kind: "site" } : kind === "page" ? { kind: "page", page: page.id } : kind === "section" && section ? { kind: "section", section: section.id } : kind === "element" && section && selection.field ? { kind: "element", section: section.id, field: selection.field } : null;

  async function ask() {
    if (!target || busy) return;
    setBusy(true);
    setError("");
    setProposal(null);
    setApplied(null);
    onPreview(null);
    const out = await proposeStudioEdit(doc, instruction, target, siteKey).catch(() => ({ ok: false as const, error: "Deskzo AI couldn't be reached. Try again in a moment." }));
    setBusy(false);
    if (!out.ok) {
      setError(out.error);
      return;
    }
    setProposal(out.data);
    onPreview({ base: doc, doc: out.data.after, touched: out.data.touched, showing: "after" });
  }

  async function apply() {
    if (!current || !proposal) return;
    setBusy(true);
    const ok = await onApply(proposal.after, `Before Deskzo AI: ${current.summary}`.slice(0, 200));
    setBusy(false);
    if (!ok) {
      setError("The draft couldn't be saved first, so the change wasn't applied. Check the message at the top.");
      return;
    }
    onPreview(null);
    setApplied({ doc: proposal.after, summary: current.summary });
    const first = proposal.touched[0];
    if (first) onSelect({ section: first, field: null, chrome: null });
    setProposal(null);
    setInstruction("");
  }

  function reject() {
    onPreview(null);
    setProposal(null);
    box.current?.focus();
  }

  const options: { value: EditTarget["kind"]; label: string; off?: string }[] = [
    { value: "element", label: field ? `This element: ${field.label}` : "This element", off: field ? undefined : "Click a heading, text or button on the page first." },
    { value: "section", label: section ? `This section: ${sectionDef(section.type).label}` : "This section", off: section ? undefined : "Click a section on the page first." },
    { value: "page", label: `This page: ${page.title || "Untitled"}` },
    { value: "site", label: "The whole site" },
  ];

  if (status && !status.available) {
    return (
      <div className="space-y-3 p-4 text-[13px]">
        <p className="font-medium text-text">Deskzo AI isn&apos;t available here.</p>
        <p className="text-muted">{status.reason}</p>
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="space-y-4 p-4">
        <fieldset className="space-y-1.5" disabled={busy || !!current}>
          <legend className="mb-1 text-[13px] font-semibold text-text">What may change</legend>
          {options.map((o) => (
            <label key={o.value} className={`flex min-h-8 items-start gap-2 rounded-md px-1 py-1 text-[13px] ${o.off ? "cursor-not-allowed text-subtle" : "cursor-pointer text-text hover:bg-surface-sunken"}`} title={o.off}>
              <input type="radio" name={`${id}-target`} value={o.value} checked={kind === o.value} disabled={!!o.off} onChange={() => setKind(o.value)} className="mt-0.5 h-4 w-4 accent-[var(--color-brand)]" />
              <span className="min-w-0">
                {o.label}
                {o.off && <span className="block text-xs text-subtle">{o.off}</span>}
              </span>
            </label>
          ))}
        </fieldset>

        <div className="space-y-1.5">
          <label htmlFor={`${id}-ask`} className="text-[13px] font-semibold text-text">
            What to do
          </label>
          <textarea
            id={`${id}-ask`}
            ref={box}
            value={instruction}
            maxLength={600}
            rows={3}
            disabled={busy || !!current}
            onChange={(e) => setInstruction(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void ask();
            }}
            placeholder="Make this hero more premium"
            className="w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-[13px] text-text placeholder:text-subtle focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30 disabled:opacity-60"
          />
          <div className="flex flex-wrap gap-1.5" aria-label="Examples">
            {EXAMPLES.map((ex) => (
              <button
                key={ex.text}
                type="button"
                disabled={busy || !!current}
                onClick={() => {
                  setInstruction(ex.text);
                  setKind(ex.wants === "section" && section ? "section" : "page");
                  box.current?.focus();
                }}
                className="rounded-full border border-line px-2.5 py-1 text-xs text-muted hover:border-brand hover:text-brand disabled:opacity-50"
              >
                {ex.text}
              </button>
            ))}
          </div>
        </div>

        {!current && (
          <button type="button" onClick={() => void ask()} disabled={busy || !target || instruction.trim().length < 4} className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-md bg-brand px-3 text-[13px] font-semibold text-brand-contrast disabled:opacity-50">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
            {busy ? "Thinking…" : "Suggest a change"}
          </button>
        )}

        {error && (
          <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-[13px] text-danger">
            {error}
          </p>
        )}

        {current && (
          <section aria-label="Deskzo AI's suggestion" className="space-y-3 rounded-lg border border-brand/40 bg-brand/5 p-3">
            <p className="text-[13px] font-semibold text-text">{current.summary}</p>
            {current.standIn && <p className="text-xs text-muted">Made by the demo stand-in, not an AI model.</p>}
            <ul className="space-y-2">
              {current.diff.sections.map((s) => (
                <li key={s.sectionId} className="rounded-md border border-line bg-surface p-2">
                  <p className="text-xs font-semibold text-text">
                    <span className="mr-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold uppercase text-amber-900">{s.kind === "added" ? "Added" : s.kind === "removed" ? "Removed" : s.kind === "moved" ? "Moved" : "Changed"}</span>
                    {s.label || "Section"} <span className="font-normal text-muted">· {s.pageTitle}</span>
                  </p>
                  {(s.fields.length > 0 || s.style.length > 0) && (
                    <ul className="mt-2 space-y-2">
                      {[...s.fields.map((c) => ({ c, style: false })), ...s.style.map((c) => ({ c, style: true }))].slice(0, 6).map(({ c, style }) => (
                        <Change key={`${style}${c.path}`} c={c} style={style} type={findSectionType(current.after, s.sectionId) ?? findSectionType(doc, s.sectionId)} />
                      ))}
                      {s.fields.length + s.style.length > 6 && <li className="text-xs text-muted">and {s.fields.length + s.style.length - 6} more</li>}
                    </ul>
                  )}
                </li>
              ))}
              {current.diff.tokens.length > 0 && (
                <li className="rounded-md border border-line bg-surface p-2">
                  <p className="text-xs font-semibold text-text">Site design</p>
                  <ul className="mt-2 space-y-2">
                    {current.diff.tokens.slice(0, 6).map((c) => (
                      <Change key={c.path} c={c} type={null} />
                    ))}
                  </ul>
                </li>
              )}
              {current.diff.pages.map((p) => (
                <li key={p.pageId} className="rounded-md border border-line bg-surface p-2">
                  <p className="text-xs font-semibold text-text">Page settings · {p.pageTitle}</p>
                  <ul className="mt-2 space-y-2">
                    {p.fields.map((c) => (
                      <Change key={c.path} c={c} type={null} />
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted">
              {current.diff.untouched} other section{current.diff.untouched === 1 ? "" : "s"} stay exactly as they are. Phone and tablet settings, prices, stock and bookings aren&apos;t touched.
            </p>
            {current.notes.length > 0 && (
              <ul className="list-disc space-y-1 pl-4 text-xs text-muted">
                {current.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
            {preview && (
              <div role="group" aria-label="Show on the canvas" className="inline-flex rounded-md border border-line-strong bg-surface p-0.5">
                {(["before", "after"] as const).map((w) => (
                  <button key={w} type="button" aria-pressed={preview.showing === w} onClick={() => onPreview({ ...preview, showing: w })} className={`h-7 rounded px-2.5 text-xs font-medium ${preview.showing === w ? "bg-brand text-brand-contrast" : "text-muted hover:text-text"}`}>
                    {w === "before" ? "Before" : "After"}
                  </button>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <button type="button" onClick={() => void apply()} disabled={busy} className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-md bg-brand px-3 text-[13px] font-semibold text-brand-contrast disabled:opacity-50">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />} Apply
              </button>
              <button type="button" onClick={reject} disabled={busy} className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-md border border-line-strong px-3 text-[13px] font-medium text-text hover:bg-surface-sunken disabled:opacity-50">
                <X className="h-4 w-4" aria-hidden="true" /> Reject
              </button>
            </div>
            <p className="text-xs text-muted">Applying changes the draft only. A copy of the draft as it is now goes in History first, and nothing is published.</p>
          </section>
        )}

        {applied && (
          <div role="status" className="space-y-2 rounded-lg border border-success/40 bg-success-bg p-3 text-[13px]">
            <p className="font-medium text-text">Applied: {applied.summary}</p>
            <p className="text-xs text-muted">The draft as it was is kept in History. Publish when you&apos;re ready.</p>
            <button
              type="button"
              disabled={doc !== applied.doc}
              title={doc !== applied.doc ? "The draft has changed since: use Undo in the top bar, or History." : undefined}
              onClick={() => {
                onUndo();
                setApplied(null);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line-strong bg-surface px-2.5 text-[13px] font-medium hover:bg-surface-sunken disabled:opacity-50"
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> Undo this change
            </button>
          </div>
        )}

        <p className="border-t border-line pt-3 text-xs text-muted">
          {status ? `Instructions go to ${status.provider}, with the part of the draft chosen above and the names of your products, treatments or menu. No prices, stock, bookings or customer records.` : "Checking Deskzo AI…"}
        </p>
        {section && <p className="sr-only">Selected: {sectionTitle(section)}</p>}
      </div>
    </div>
  );
}
