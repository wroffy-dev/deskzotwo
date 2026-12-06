"use client";

import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Lock, Sparkles } from "lucide-react";
import { saveStudioData, type SiteBusinessView } from "@/actions/site-studio";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { useUnsavedGuard } from "@/components/cms/common/use-unsaved-guard";
import { cn } from "@/lib/utils";
import { businessTabs, dataProblems, type BusinessTab } from "@/lib/sites/business-data";
import type { SiteData } from "@/lib/sites/studio/data";
import { InvalidFields } from "@/components/sites/admin/business/fields";
import { CategoriesTab, ProductsTab } from "@/components/sites/admin/business/products";
import { ServicesTab, TeamTab } from "@/components/sites/admin/business/people";
import { ContactTab, OrderingTab } from "@/components/sites/admin/business/contact";

/**
 * Website › Business details (src/app/(dashboard)/site/business): what a version-2 website shows from the business's own
 * data, in one place, apart from its pages. Changes are kept here until Save; the data has no draft, so on a published
 * website Save changes what visitors see at once (src/lib/sites/business-data.ts `mayChangeData`).
 */

/** Which tab a server issue's path ("products.3.name") belongs to. */
function tabOf(path: string): BusinessTab {
  const head = path.split(".")[0];
  if (head === "products") return "products";
  if (head === "collections") return "categories";
  if (head === "services") return "services";
  if (head === "people") return "team";
  if (head === "booking" || head === "pickup" || head === "shipping") return "ordering";
  return "contact";
}

export function BusinessDetails({ view, initialTab }: { view: SiteBusinessView; initialTab?: string }) {
  const router = useRouter();
  const [saved, setSaved] = useState<SiteData>(view.data);
  const [draft, setDraft] = useState<SiteData>(view.data);
  const [version, setVersion] = useState(view.version);
  const [saving, setSaving] = useState(false);
  // After a save is tried, what stops it is listed, and the list shrinks as each is fixed. What the server found stays
  // until the next change.
  const [tried, setTried] = useState(false);
  const [serverProblems, setServerProblems] = useState<{ tab: BusinessTab; text: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Remounts the fields that keep their own text (descriptions, addresses), so Discard shows what is saved.
  const [resetCount, setResetCount] = useState(0);
  // Products added since the last save: their web address follows their name until then.
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  const [invalid, setInvalid] = useState<Set<string>>(() => new Set());
  const report = useCallback((key: string, bad: boolean) => {
    setInvalid((prev) => {
      if (prev.has(key) === bad) return prev;
      const next = new Set(prev);
      if (bad) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);
  const markFresh = useCallback((id: string) => setFresh((prev) => new Set(prev).add(id)), []);

  const tabs = useMemo(() => businessTabs(view.vertical, draft, view.sections), [view.vertical, draft, view.sections]);
  const [tab, setTab] = useState<BusinessTab>(() => tabs.find((t) => t.key === initialTab)?.key ?? tabs[0]!.key);
  const current = tabs.find((t) => t.key === tab) ?? tabs[0]!;
  const tabRefs = useRef(new Map<BusinessTab, HTMLButtonElement>());

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(saved), [draft, saved]);
  const problems = useMemo(() => [...(tried ? dataProblems(draft) : []), ...serverProblems], [tried, draft, serverProblems]);
  useUnsavedGuard(dirty);
  const readOnly = !view.mayChange;

  const change = (next: SiteData) => {
    setDraft(next);
    setError(null);
    setServerProblems([]);
  };

  const open = (key: BusinessTab, focus = false) => {
    setTab(key);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", key);
    window.history.replaceState(null, "", url);
    if (focus) tabRefs.current.get(key)?.focus();
  };

  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const i = tabs.findIndex((t) => t.key === current.key);
    const to = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    open(tabs[(to + tabs.length) % tabs.length]!.key, true);
  };

  const discard = () => {
    setDraft(saved);
    setFresh(new Set());
    setTried(false);
    setServerProblems([]);
    setError(null);
    setResetCount((n) => n + 1);
  };

  const save = async () => {
    if (readOnly || saving) return;
    if (invalid.size > 0) {
      setError("Some fields aren't right yet. Each says what it needs, in red.");
      return;
    }
    setTried(true);
    const found = dataProblems(draft);
    if (found.length) {
      setError(null);
      if (!found.some((p) => p.tab === current.key)) open(found[0]!.tab);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const out = await saveStudioData(draft, version, view.key);
      if (!out.ok) {
        setError(out.error);
        if (out.issues?.length) setServerProblems(out.issues.map((i) => ({ tab: tabOf(i.path), text: i.message })));
        return;
      }
      setSaved(draft);
      setVersion(out.data.version);
      setFresh(new Set());
      setTried(false);
      toast.success(view.published ? "Saved. Your website shows the changes now." : "Saved.");
      router.refresh();
    } catch {
      setError("It couldn't be saved. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const counts = new Map<BusinessTab, number>();
  problems.forEach((p) => counts.set(p.tab, (counts.get(p.tab) ?? 0) + 1));

  return (
    <InvalidFields.Provider value={report}>
      <div className="space-y-4 pb-24">
        {readOnly && (
          <p className="flex items-start gap-2 rounded-lg border border-line bg-surface-sunken px-4 py-3 text-sm text-muted">
            <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Your website is published, so changes here go live as soon as they&apos;re saved. Changing them takes permission to publish the website; you can read them here.</span>
          </p>
        )}

        {draft.sample ? (
          <div className="flex flex-wrap items-start gap-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-1 text-sm">
              <p className="font-medium text-text">These are the design&apos;s sample details, not your business&apos;s.</p>
              <p className="text-muted">Change the products, prices, contact details and hours to your own. While they&apos;re marked as sample details, your website asks search engines to leave it out.</p>
            </div>
            {!readOnly && (
              <Button type="button" variant="secondary" size="sm" onClick={() => change({ ...draft, sample: false })}>
                These are my details now
              </Button>
            )}
          </div>
        ) : saved.sample ? (
          <p className="flex items-start gap-2 rounded-lg border border-line bg-surface-sunken px-4 py-3 text-sm text-muted">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
            <span>
              Marked as your own details. Once you save, search engines may list your website when it&apos;s published, unless its settings keep it out of search.{" "}
              <button type="button" className="font-medium text-brand hover:underline" onClick={() => change({ ...draft, sample: true })}>
                Undo
              </button>
            </span>
          </p>
        ) : null}

        <div role="tablist" aria-label="Business details" className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line">
          {tabs.map((t) => {
            const on = t.key === current.key;
            const n = counts.get(t.key) ?? 0;
            return (
              <button
                key={t.key}
                ref={(el) => {
                  if (el) tabRefs.current.set(t.key, el);
                  else tabRefs.current.delete(t.key);
                }}
                type="button"
                role="tab"
                id={`business-tab-${t.key}`}
                aria-selected={on}
                aria-controls="business-panel"
                tabIndex={on ? 0 : -1}
                onClick={() => open(t.key)}
                onKeyDown={onTabKey}
                className={cn(
                  "inline-flex h-10 shrink-0 items-center gap-1.5 border-b-2 px-3 text-sm font-medium transition-colors",
                  on ? "border-brand text-text" : "border-transparent text-muted hover:text-text",
                )}
              >
                {t.label}
                {n > 0 && (
                  <span className="rounded-full bg-danger px-1.5 text-[11px] font-semibold leading-5 text-white">
                    {n}
                    <span className="sr-only"> to fix</span>
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div role="tabpanel" id="business-panel" aria-labelledby={`business-tab-${current.key}`} key={`${current.key}-${resetCount}`}>
          {current.key === "products" && <ProductsTab data={draft} onChange={change} bakery={view.vertical === "bakery"} productBase={view.productBase} disabled={readOnly} fresh={fresh} markFresh={markFresh} />}
          {current.key === "categories" && <CategoriesTab data={draft} onChange={change} disabled={readOnly} />}
          {current.key === "services" && <ServicesTab data={draft} onChange={change} disabled={readOnly} />}
          {current.key === "team" && <TeamTab data={draft} onChange={change} disabled={readOnly} />}
          {current.key === "contact" && <ContactTab data={draft} onChange={change} disabled={readOnly} />}
          {current.key === "ordering" && <OrderingTab data={draft} onChange={change} vertical={view.vertical} disabled={readOnly} />}
        </div>

        {!readOnly && (dirty || error || problems.length > 0) && (
          <div className="sticky bottom-4 z-20 space-y-3 rounded-xl border border-line bg-surface p-4 shadow-lg" role="region" aria-label="Unsaved changes">
            {(error || problems.length > 0) && (
              <div role="alert" className="space-y-1.5 text-sm">
                {error && (
                  <p className="flex items-start gap-2 text-danger">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    {error}
                  </p>
                )}
                {problems.length > 0 && (
                  <>
                    <p className="font-medium text-text">{problems.length === 1 ? "One thing to fix before it saves:" : `${problems.length} things to fix before it saves:`}</p>
                    <ul className="max-h-32 space-y-0.5 overflow-y-auto">
                      {problems.map((p, i) => (
                        <li key={i}>
                          <button type="button" onClick={() => open(p.tab)} className="text-left text-danger hover:underline">
                            {p.text}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted">{dirty ? (view.published ? "Unsaved changes. Your website is published: saving changes what visitors see at once." : "Unsaved changes.") : "Nothing to save."}</p>
              <div className="flex gap-2">
                <Button type="button" variant="secondary" onClick={discard} disabled={saving || !dirty}>
                  Discard
                </Button>
                <Button type="button" onClick={() => void save()} disabled={saving || !dirty}>
                  {saving ? "Saving…" : "Save"}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </InvalidFields.Provider>
  );
}
