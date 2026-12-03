"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Save, Trash2 } from "lucide-react";
import { deleteWorkbook, saveWorkbook, type workbookFilterOptions } from "@/actions/workspace";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { FilterBuilder } from "@/components/workspace/filter-builder";
import type { WorkbookFilters } from "@/lib/workspace/filters";
import { confirmAction } from "@/components/ui/confirm";

type Options = Awaited<ReturnType<typeof workbookFilterOptions>>;

/**
 * Building or editing a saved list.
 *
 * Filters live in component state rather than the URL: a list is built by toggling twenty things
 * and the URL would become unreadable, and there's a Save button for the case where it needs to be
 * kept. Opening an existing list starts from its stored filters, so changing one and saving is an
 * edit rather than a new list.
 */
export function WorkbookEditor({
  options,
  workbook,
}: {
  options: Options;
  workbook?: {
    id: string;
    name: string;
    description: string | null;
    filters: WorkbookFilters;
    shared: boolean;
    canEdit: boolean;
    /** Holds rows of its own (src/lib/smart-lists/own-rows.ts): no filters to build — only its name, purpose and who sees it. */
    ownRows?: boolean;
    /** A calling activity: its companies are its own already, so it can't be made fixed. */
    calling?: boolean;
    /** Live or fixed, and told of new companies (src/lib/smart-lists/follow.ts). */
    follow?: { fixed: boolean; notifyNew: boolean };
  };
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [filters, setFilters] = useState<WorkbookFilters>(workbook?.filters ?? {});
  const [name, setName] = useState(workbook?.name ?? "");
  const [description, setDescription] = useState(workbook?.description ?? "");
  const [shared, setShared] = useState(workbook?.shared ?? true);
  // Live or fixed, and told when companies join (owner, 30 Nov 2026: "let the admin decide while creating the smart list").
  const [fixed, setFixed] = useState(workbook?.follow?.fixed ?? false);
  const [notifyNew, setNotifyNew] = useState(workbook?.follow?.notifyNew ?? false);

  function save() {
    setError(null);
    startTransition(async () => {
      const follow = workbook?.ownRows ? undefined : { fixed: !workbook?.calling && fixed, notifyNew };
      const result = await saveWorkbook({ id: workbook?.id, name, description, filters, shared, follow });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push(`/smart-lists/${result.data.id}`);
      router.refresh();
    });
  }

  async function remove() {
    if (!workbook) return;
    if (!(await confirmAction(workbook.ownRows ? `Delete "${workbook.name}"? Its rows, their values and pages go with it — this can't be undone.` : `Delete "${workbook.name}"? The companies in it aren't affected — only the saved list.`))) return;
    setError(null);
    startTransition(async () => {
      const result = await deleteWorkbook(workbook.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push("/smart-lists");
      router.refresh();
    });
  }

  return (
    <div className="@container space-y-4">
      <Card>
        <CardContent className="space-y-3 py-4">
          <div className="grid grid-cols-1 gap-3 @2xl:grid-cols-[1fr_2fr]">
            <div className="space-y-1.5">
              <Label htmlFor="wbName">
                List name <span className="text-danger">*</span>
              </Label>
              <Input
                id="wbName"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Maharashtra, no order in 90 days"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wbDescription">What it&apos;s for</Label>
              <Textarea
                id="wbDescription"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Who should work this list, and what they should do with it"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm text-text">
              <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
              Everyone can see this list
              <span className="text-xs text-subtle">(only you can change it)</span>
            </label>

            <div className="flex items-center gap-2">
              {workbook?.canEdit && (
                <Button variant="ghost" disabled={pending} onClick={remove} className="text-danger">
                  <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                  Delete
                </Button>
              )}
              <Button disabled={pending || !name.trim()} onClick={save}>
                <Save className="mr-1.5 h-3.5 w-3.5" />
                {pending ? "Saving…" : workbook ? "Save changes" : "Save list"}
              </Button>
            </div>
          </div>

          {!workbook?.ownRows && (
            <fieldset className="space-y-2 rounded-base border border-line px-3 py-2.5">
              <legend className="px-1 text-xs font-medium uppercase tracking-wide text-subtle">Keeping up to date</legend>
              {!workbook?.calling && (
                <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-text">
                  <label className="flex items-start gap-2">
                    <input type="radio" name="wbFollow" className="mt-1" checked={!fixed} onChange={() => setFixed(false)} />
                    <span>
                      Live — follows the filters
                      <span className="block text-xs text-subtle">A company that comes to match — a new tag, a lead for the brand — joins by itself.</span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2">
                    <input type="radio" name="wbFollow" className="mt-1" checked={fixed} onChange={() => setFixed(true)} />
                    <span>
                      Fixed — only the companies that match when you save
                      <span className="block text-xs text-subtle">Later matches don&apos;t join. Saving again adds what matches then; take one off by hand.</span>
                    </span>
                  </label>
                </div>
              )}
              <label className="flex items-center gap-2 text-sm text-text">
                <input type="checkbox" checked={notifyNew} onChange={(e) => setNotifyNew(e.target.checked)} disabled={!workbook?.calling && fixed} />
                Tell me each morning which companies joined
                <span className="text-xs text-subtle">(for the list&apos;s builder)</span>
              </label>
            </fieldset>
          )}

          {error && <p className="text-sm text-danger">{error}</p>}
        </CardContent>
      </Card>

      {!workbook?.ownRows && <FilterBuilder filters={filters} onChange={setFilters} options={options} />}
    </div>
  );
}
