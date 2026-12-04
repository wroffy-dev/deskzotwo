"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { LoaderCircle, Plus } from "lucide-react";
import {
  consoleAddSiteCategory,
  consoleAddSiteDesign,
  consoleAddSiteVersion,
  consoleDeleteSiteDraft,
  consolePublishSiteVersion,
  consoleReplaceSiteDraft,
  consoleSetSiteCategoryOnSale,
  consoleSetSiteDesignOnSale,
  consoleSetSiteDesignPrice,
  consoleUpdateSiteCategory,
  consoleUpdateSiteDesign,
} from "@/actions/platform/console-sites";
import { ConfirmDialog } from "@/components/console/kit/confirm-dialog";
import { RelativeTime } from "@/components/console/kit/relative-time";
import { RowMenu, type RowMenuItem } from "@/components/console/kit/row-menu";
import { StatusPill } from "@/components/console/kit/status";
import { DataTable, RowActionsCell, RowLink, TBody, THead, Td, Th, Tr } from "@/components/console/kit/table";
import { useConsoleAction } from "@/components/console/kit/use-console-action";
import { ActionNoticeRegion } from "@/components/ui/action-notice";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { formatMoney } from "@/lib/billing/money";
import { plural } from "@/lib/console-shared/format";
import {
  CATEGORY_KEY_MAX,
  DESIGN_KEY_MAX,
  DESIGN_PRICE_MAX_RUPEES,
  DESIGN_STATE,
  DESIGN_SUMMARY_MAX,
  PREMIUM_NOTE,
  RESERVED_DESIGN_KEYS,
  SITE_NAME_MAX,
  TIER_LABEL,
  VERSION_NOTE_MAX,
  VERSION_STATUS,
  paiseOf,
  siteKeyProblem,
} from "@/lib/console-shared/sites";
import type { SiteCategoryRow, SiteDesignRow, SiteVersionRow } from "@/lib/sites/console-data";
import { cn } from "@/lib/utils";

/**
 * The console's "Sites catalogue" pages, their interactive parts (src/app/platform-console/(console)/sites):
 * categories and designs — adding, changing, taking off sale — and a design's versions: a new draft, replacing
 * or deleting one, publishing it. Owners and admins only (`manage`); everybody else reads the same tables with
 * no buttons, and every action checks the role again on the server (src/actions/platform/console-sites.ts).
 */

type Category = { id: string; key: string; name: string; active: boolean };

/** Dialog footer: cancel and the one button that does it. */
function Footer({ pending, ready, label, onCancel }: { pending: boolean; ready: boolean; label: string; onCancel: () => void }) {
  return (
    <div className="sticky bottom-0 flex flex-col-reverse gap-2 bg-surface pt-2 sm:flex-row sm:justify-end">
      <Button type="button" variant="secondary" onClick={onCancel} disabled={pending}>
        Cancel
      </Button>
      <Button type="submit" disabled={!ready || pending} aria-busy={pending || undefined}>
        {pending && <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />}
        {label}
      </Button>
    </div>
  );
}

function Field({ id, label, hint, problem, children }: { id: string; label: string; hint?: ReactNode; problem?: string | null; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {(problem || hint) && <p className={cn("text-xs", problem ? "text-danger" : "text-muted")}>{problem ?? hint}</p>}
    </div>
  );
}

// ─── Categories ──────────────────────────────────────────────────────────────────────────────────

/** "New category": a key (its address, for good), a name and its place in the list. */
export function NewCategoryButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" className="h-4 w-4" />
        New category
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="New category">
        {open && <CategoryForm onClose={() => setOpen(false)} />}
      </Dialog>
    </>
  );
}

function CategoryForm({ row, onClose }: { row?: SiteCategoryRow; onClose: () => void }) {
  const id = useId();
  const action = useConsoleAction<unknown>();
  const [key, setKey] = useState(row?.key ?? "");
  const [name, setName] = useState(row?.name ?? "");
  const [order, setOrder] = useState(String(row?.sortOrder ?? 0));
  const cleanKey = key.trim().toLowerCase();
  const keyProblem = row ? null : cleanKey ? siteKeyProblem(cleanKey, CATEGORY_KEY_MAX) : null;
  const ready = !!(row || (cleanKey && !keyProblem)) && name.trim().length >= 2;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!ready) return;
    const sortOrder = Number(order) || 0;
    if (row) action.run(() => consoleUpdateSiteCategory({ id: row.id, name, sortOrder }), { success: "Category saved.", onDone: onClose });
    else action.run(() => consoleAddSiteCategory({ key: cleanKey, name, sortOrder }), { success: `Category ${cleanKey} added.`, onDone: onClose });
  }

  return (
    <form onSubmit={submit} className="space-y-4 p-0.5" noValidate>
      <Field id={`${id}-key`} label="Key" problem={keyProblem} hint={row ? "A key never changes." : "Lower-case words and hyphens, like dental. It never changes."}>
        <Input id={`${id}-key`} value={key} onChange={(e) => setKey(e.target.value)} readOnly={!!row || action.pending} maxLength={CATEGORY_KEY_MAX} className="font-mono" autoComplete="off" autoCapitalize="off" spellCheck={false} />
      </Field>
      <Field id={`${id}-name`} label="Name" hint="As deskzo.com/sites shows it — “Dental clinics”.">
        <Input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} maxLength={SITE_NAME_MAX} readOnly={action.pending} />
      </Field>
      <Field id={`${id}-order`} label="Place in the list" hint="Lower comes first.">
        <Input id={`${id}-order`} type="number" min={0} max={9999} value={order} onChange={(e) => setOrder(e.target.value)} readOnly={action.pending} className="w-32" />
      </Field>
      <ActionNoticeRegion notice={action.error ? { tone: "error", message: action.error } : null} />
      <Footer pending={action.pending} ready={ready} label={row ? "Save" : "Add category"} onCancel={onClose} />
    </form>
  );
}

/** Every category: its designs, how many are on offer, its place — and, for managers, changing or taking it off sale. */
export function CategoryTable({ rows, manage }: { rows: SiteCategoryRow[]; manage: boolean }) {
  const [editing, setEditing] = useState<SiteCategoryRow | null>(null);
  const [selling, setSelling] = useState<SiteCategoryRow | null>(null);
  return (
    <>
      <DataTable caption="Deskzo Sites categories" minWidth={640}>
        <THead>
          <Th>Category</Th>
          <Th>Key</Th>
          <Th numeric>Designs</Th>
          <Th numeric>On offer</Th>
          <Th numeric>Place</Th>
          <Th>State</Th>
          {manage && <Th srOnly>Actions</Th>}
        </THead>
        <TBody>
          {rows.map((c) => (
            <Tr key={c.id}>
              <Td>{c.name}</Td>
              <Td mono nowrap>
                {c.key}
              </Td>
              <Td numeric>{c.designs}</Td>
              <Td numeric>{c.onOffer}</Td>
              <Td numeric muted>
                {c.sortOrder}
              </Td>
              <Td nowrap>
                <StatusPill tone={c.active ? "success" : "neutral"}>{c.active ? "On sale" : "Off sale"}</StatusPill>
              </Td>
              {manage && (
                <RowActionsCell>
                  <RowMenu
                    label={`Actions for ${c.name}`}
                    items={[
                      { key: "edit", label: "Edit…", onSelect: () => setEditing(c) },
                      { key: "sale", label: c.active ? "Take off sale…" : "Put on sale…", danger: c.active, onSelect: () => setSelling(c) },
                    ]}
                  />
                </RowActionsCell>
              )}
            </Tr>
          ))}
        </TBody>
      </DataTable>
      {manage && (
        <>
          <Dialog open={editing !== null} onClose={() => setEditing(null)} title="Edit category">
            {editing && <CategoryForm row={editing} onClose={() => setEditing(null)} />}
          </Dialog>
          <CategorySaleDialog row={selling} onClose={() => setSelling(null)} />
        </>
      )}
    </>
  );
}

function CategorySaleDialog({ row, onClose }: { row: SiteCategoryRow | null; onClose: () => void }) {
  const action = useConsoleAction<{ designs: number }>();
  const off = row?.active === true;
  function close() {
    if (action.pending) return;
    action.reset();
    onClose();
  }
  return (
    <ConfirmDialog
      open={row !== null}
      onClose={close}
      title={off ? "Take the category off sale" : "Put the category on sale"}
      confirmLabel={off ? "Take off sale" : "Put on sale"}
      tone={off ? "danger" : "primary"}
      pending={action.pending}
      error={action.error}
      onConfirm={() => {
        if (row) action.run(() => consoleSetSiteCategoryOnSale({ id: row.id, onSale: !off }), { success: off ? `${row.name} is off sale.` : `${row.name} is on sale.`, onDone: onClose });
      }}
    >
      {row &&
        (off ? (
          <>
            <p>
              {row.name} and its {plural(row.designs, "design")} leave deskzo.com/sites, and no new site can be made from them.
            </p>
            <p className="text-muted">Sites already made keep their design. A signup already holding one is refused with “This design is no longer available.”</p>
          </>
        ) : (
          <p>
            {row.name} is listed again, with each of its designs that is itself on sale and has a published version ({row.onOffer > 0 ? plural(row.onOffer, "design") : "none yet"}).
          </p>
        ))}
    </ConfirmDialog>
  );
}

// ─── Designs ─────────────────────────────────────────────────────────────────────────────────────

/** "New design": a key (its address on deskzo.com/sites, for good), its name, summary, category and tier. */
export function NewDesignButton({ categories }: { categories: Category[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size="sm" onClick={() => setOpen(true)} disabled={categories.length === 0} title={categories.length === 0 ? "Add a category first." : undefined}>
        <Plus aria-hidden="true" className="h-4 w-4" />
        New design
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="New design" large>
        {open && <DesignForm categories={categories} onClose={() => setOpen(false)} />}
      </Dialog>
    </>
  );
}

/** "Edit": a design's name, summary, category, tier and place. */
export function EditDesignButton({ design, categories }: { design: SiteDesignRow; categories: Category[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(true)}>
        Edit
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Edit ${design.name}`} large>
        {open && <DesignForm design={design} categories={categories} onClose={() => setOpen(false)} />}
      </Dialog>
    </>
  );
}

function DesignForm({ design, categories, onClose }: { design?: SiteDesignRow; categories: Category[]; onClose: () => void }) {
  const id = useId();
  const action = useConsoleAction<unknown>();
  const [key, setKey] = useState(design?.key ?? "");
  const [name, setName] = useState(design?.name ?? "");
  const [summary, setSummary] = useState(design?.summary ?? "");
  const [categoryId, setCategoryId] = useState(design?.category.id ?? categories[0]?.id ?? "");
  const [tier, setTier] = useState<"FREE" | "PREMIUM">(design?.tier ?? "FREE");
  const [order, setOrder] = useState(String(design?.sortOrder ?? 0));
  const cleanKey = key.trim().toLowerCase();
  const keyProblem = design
    ? null
    : cleanKey
      ? (siteKeyProblem(cleanKey, DESIGN_KEY_MAX) ?? ((RESERVED_DESIGN_KEYS as readonly string[]).includes(cleanKey) ? "deskzo.com/sites uses this address itself. Choose another." : null))
      : null;
  const ready = !!(design || (cleanKey && !keyProblem)) && name.trim().length >= 2 && !!categoryId;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!ready) return;
    const fields = { name, summary, categoryId, tier, sortOrder: Number(order) || 0 };
    if (design) action.run(() => consoleUpdateSiteDesign({ id: design.id, ...fields }), { success: "Design saved.", onDone: onClose });
    else action.run(() => consoleAddSiteDesign({ key: cleanKey, ...fields }), { success: `Design ${cleanKey} added. Add its first version next.`, onDone: onClose });
  }

  return (
    <form onSubmit={submit} className="space-y-4 p-0.5" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${id}-key`} label="Key" problem={keyProblem} hint={design ? "Its address on deskzo.com/sites. A key never changes." : "Its address: deskzo.com/sites/<key>. It never changes."}>
          <Input id={`${id}-key`} value={key} onChange={(e) => setKey(e.target.value)} readOnly={!!design || action.pending} maxLength={DESIGN_KEY_MAX} className="font-mono" autoComplete="off" autoCapitalize="off" spellCheck={false} />
        </Field>
        <Field id={`${id}-name`} label="Name" hint="“Nova Dental Studio”.">
          <Input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} maxLength={SITE_NAME_MAX} readOnly={action.pending} />
        </Field>
      </div>
      <Field id={`${id}-summary`} label="Summary" hint="One line under its name on deskzo.com/sites.">
        <Textarea id={`${id}-summary`} value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={DESIGN_SUMMARY_MAX} rows={2} readOnly={action.pending} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${id}-category`} label="Category">
          <Select id={`${id}-category`} value={categoryId} onChange={(e) => setCategoryId(e.target.value)} disabled={action.pending}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.active ? "" : " (off sale)"}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${id}-order`} label="Place in its category" hint="Lower comes first.">
          <Input id={`${id}-order`} type="number" min={0} max={9999} value={order} onChange={(e) => setOrder(e.target.value)} readOnly={action.pending} className="w-32" />
        </Field>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-[13px] font-medium text-muted">Tier</legend>
        {(["FREE", "PREMIUM"] as const).map((t) => (
          <label key={t} className="flex cursor-pointer items-start gap-2.5 text-sm text-text">
            <input type="radio" name={`${id}-tier`} value={t} checked={tier === t} onChange={() => setTier(t)} disabled={action.pending} className="mt-1 accent-[var(--brand)]" />
            <span>
              {TIER_LABEL[t]}
              <span className="block text-xs text-muted">{t === "FREE" ? "Anybody can sign up with it." : PREMIUM_NOTE}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {!design && <p className="text-xs text-muted">A new design isn&apos;t offered until a version of it is published.</p>}
      <ActionNoticeRegion notice={action.error ? { tone: "error", message: action.error } : null} />
      <Footer pending={action.pending} ready={ready} label={design ? "Save" : "Add design"} onCancel={onClose} />
    </form>
  );
}

/** Every design: where it stands, the version on offer, drafts waiting — and, for managers, taking it off sale. */
export function DesignTable({ rows, manage }: { rows: SiteDesignRow[]; manage: boolean }) {
  const [selling, setSelling] = useState<SiteDesignRow | null>(null);
  return (
    <>
      <DataTable caption="Deskzo Sites designs" minWidth={860}>
        <THead>
          <Th>Design</Th>
          <Th>Category</Th>
          <Th>Tier</Th>
          <Th>State</Th>
          <Th numeric>On offer</Th>
          <Th numeric>Drafts</Th>
          <Th srOnly>Actions</Th>
        </THead>
        <TBody>
          {rows.map((d) => (
            <Tr key={d.id} interactive>
              <Td>
                <RowLink href={`/sites/${d.key}`}>
                  <span className="block font-medium text-text">{d.name}</span>
                  <span className="block font-mono text-xs text-muted">{d.key}</span>
                </RowLink>
              </Td>
              <Td muted>{d.category.name}</Td>
              <Td nowrap>
                <StatusPill tone={d.tier === "PREMIUM" ? "brand" : "neutral"}>{TIER_LABEL[d.tier]}</StatusPill>
                {d.tier === "PREMIUM" && <span className="ml-2 text-xs text-muted">{d.price !== null ? formatMoney(d.price, "INR") : "No price"}</span>}
              </Td>
              <Td nowrap>
                <span title={DESIGN_STATE[d.state].meaning}>
                  <StatusPill tone={DESIGN_STATE[d.state].tone}>{DESIGN_STATE[d.state].label}</StatusPill>
                </span>
              </Td>
              <Td numeric>{d.offeredVersion !== null ? `v${d.offeredVersion}` : "—"}</Td>
              <Td numeric muted>
                {d.drafts || "—"}
              </Td>
              <RowActionsCell>
                <RowMenu
                  label={`Actions for ${d.name}`}
                  items={[
                    { key: "open", label: "Open", href: `/sites/${d.key}` },
                    ...(d.offeredVersion !== null ? [{ key: "preview", label: `Look at v${d.offeredVersion}`, href: `/sites/${d.key}/v/${d.offeredVersion}` }] : []),
                    ...(manage ? [{ key: "sep", separator: true } as const, { key: "sale", label: d.active ? "Take off sale…" : "Put on sale…", danger: d.active, onSelect: () => setSelling(d) }] : []),
                  ]}
                />
              </RowActionsCell>
            </Tr>
          ))}
        </TBody>
      </DataTable>
      {manage && <DesignSaleDialog design={selling} onClose={() => setSelling(null)} />}
    </>
  );
}

/** "Set price": a premium design's one-off price in rupees, before GST — or none, so it is priced on request. */
export function DesignPriceButton({ design }: { design: SiteDesignRow }) {
  const [open, setOpen] = useState(false);
  if (design.tier !== "PREMIUM") return null;
  return (
    <>
      <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(true)}>
        {design.price !== null ? "Change price" : "Set price"}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`${design.name}: its price`}>
        {open && <DesignPriceForm design={design} onClose={() => setOpen(false)} />}
      </Dialog>
    </>
  );
}

function DesignPriceForm({ design, onClose }: { design: SiteDesignRow; onClose: () => void }) {
  const id = useId();
  const action = useConsoleAction<{ amount: number | null }>();
  const [rupees, setRupees] = useState(design.price !== null ? String(design.price / 100) : "");
  const typed = rupees.trim();
  const amount = typed ? paiseOf(typed) : null;
  const problem = typed && amount === null ? `Rupees, like 4999: more than nothing, at most ₹${DESIGN_PRICE_MAX_RUPEES.toLocaleString("en-IN")}.` : null;
  const ready = !problem && amount !== design.price;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!ready) return;
    action.run(() => consoleSetSiteDesignPrice({ id: design.id, rupees: typed }), {
      success: amount === null ? `${design.name} is priced on request now.` : `${design.name} costs ${formatMoney(amount, "INR")} now.`,
      onDone: onClose,
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4 p-0.5" noValidate>
      <Field
        id={`${id}-price`}
        label="Price in rupees, before GST, once"
        problem={problem}
        hint={design.price !== null ? `Now ${formatMoney(design.price, "INR")}. Leave it empty to price it on request.` : "Leave it empty to price it on request."}
      >
        <Input id={`${id}-price`} value={rupees} onChange={(e) => setRupees(e.target.value)} inputMode="decimal" readOnly={action.pending} className="w-48" autoComplete="off" />
      </Field>
      <p className="text-xs text-muted">The price before is retired, not changed: an estimate already locked keeps the price it was made with.</p>
      <ActionNoticeRegion notice={action.error ? { tone: "error", message: action.error } : null} />
      <Footer pending={action.pending} ready={ready} label="Save price" onCancel={onClose} />
    </form>
  );
}

/** "Take off sale" / "Put on sale" for one design, as a button (its own page). */
export function DesignSaleButton({ design }: { design: SiteDesignRow }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size="sm" variant={design.active ? "secondary" : "primary"} onClick={() => setOpen(true)}>
        {design.active ? "Take off sale" : "Put on sale"}
      </Button>
      <DesignSaleDialog design={open ? design : null} onClose={() => setOpen(false)} />
    </>
  );
}

function DesignSaleDialog({ design, onClose }: { design: SiteDesignRow | null; onClose: () => void }) {
  const action = useConsoleAction<null>();
  const off = design?.active === true;
  function close() {
    if (action.pending) return;
    action.reset();
    onClose();
  }
  return (
    <ConfirmDialog
      open={design !== null}
      onClose={close}
      title={off ? "Take the design off sale" : "Put the design on sale"}
      confirmLabel={off ? "Take off sale" : "Put on sale"}
      tone={off ? "danger" : "primary"}
      pending={action.pending}
      error={action.error}
      onConfirm={() => {
        if (design) action.run(() => consoleSetSiteDesignOnSale({ id: design.id, onSale: !off }), { success: off ? `${design.name} is off sale.` : `${design.name} is on sale.`, onDone: onClose });
      }}
    >
      {design &&
        (off ? (
          <>
            <p>{design.name} leaves deskzo.com/sites, and no new site can be made from it.</p>
            <p className="text-muted">Sites already made keep it. A signup already holding it is refused with “This design is no longer available.”</p>
          </>
        ) : (
          <p>
            {design.name} can be bought again
            {design.offeredVersion === null ? " — once a version of it is published" : !design.category.active ? ` — once ${design.category.name} is on sale too` : ""}.
          </p>
        ))}
    </ConfirmDialog>
  );
}

// ─── Versions ────────────────────────────────────────────────────────────────────────────────────

type VersionChoice = { id: string; version: number; status: SiteVersionRow["status"] };

/** "New version": a draft, copied from one of the design's versions or pasted as JSON. */
export function NewVersionButton({ designId, versions }: { designId: string; versions: VersionChoice[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size="sm" onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" className="h-4 w-4" />
        New version
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="New version" large>
        {open && <NewVersionForm designId={designId} versions={versions} from={versions[0]?.id ?? null} onClose={() => setOpen(false)} />}
      </Dialog>
    </>
  );
}

function NewVersionForm({ designId, versions, from, onClose }: { designId: string; versions: VersionChoice[]; from: string | null; onClose: () => void }) {
  const id = useId();
  const action = useConsoleAction<{ id: string; version: number }>();
  const [source, setSource] = useState<"copy" | "json">(from ? "copy" : "json");
  const [fromId, setFromId] = useState(from ?? "");
  const [json, setJson] = useState("");
  const [note, setNote] = useState("");
  const ready = source === "copy" ? !!fromId : json.trim().length > 0;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!ready) return;
    action.run(() => consoleAddSiteVersion(source === "copy" ? { designId, fromVersionId: fromId, note } : { designId, json, note }), {
      success: (d) => `Version ${d.version} added, as a draft.`,
      onDone: onClose,
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4 p-0.5" noValidate>
      <fieldset className="space-y-2">
        <legend className="text-[13px] font-medium text-muted">Start from</legend>
        {versions.length > 0 && (
          <label className="flex cursor-pointer items-start gap-2.5 text-sm text-text">
            <input type="radio" name={`${id}-source`} checked={source === "copy"} onChange={() => setSource("copy")} disabled={action.pending} className="mt-1 accent-[var(--brand)]" />
            <span className="min-w-0 flex-1 space-y-1.5">
              A copy of a version
              <Select aria-label="Version to copy" value={fromId} onChange={(e) => setFromId(e.target.value)} disabled={action.pending || source !== "copy"}>
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    Version {v.version} — {VERSION_STATUS[v.status].label.toLowerCase()}
                  </option>
                ))}
              </Select>
            </span>
          </label>
        )}
        <label className="flex cursor-pointer items-start gap-2.5 text-sm text-text">
          <input type="radio" name={`${id}-source`} checked={source === "json"} onChange={() => setSource("json")} disabled={action.pending} className="mt-1 accent-[var(--brand)]" />
          <span>
            A website pasted as JSON
            <span className="block text-xs text-muted">The format a version&apos;s page shows under “Its website, as JSON”.</span>
          </span>
        </label>
      </fieldset>
      {source === "json" && (
        <Field id={`${id}-json`} label="Website (JSON)">
          <Textarea id={`${id}-json`} value={json} onChange={(e) => setJson(e.target.value)} rows={12} className="font-mono text-xs" spellCheck={false} readOnly={action.pending} />
        </Field>
      )}
      <Field id={`${id}-note`} label="Note (optional)" hint="What changed — staff read it in the list of versions.">
        <Input id={`${id}-note`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={VERSION_NOTE_MAX} readOnly={action.pending} />
      </Field>
      <p className="text-xs text-muted">It is checked as a draft now, and fully when it is published. Nobody but staff sees a draft.</p>
      <ActionNoticeRegion notice={action.error ? { tone: "error", message: action.error } : null} />
      <Footer pending={action.pending} ready={ready} label="Add draft" onCancel={onClose} />
    </form>
  );
}

function ReplaceDraftForm({ row, onClose }: { row: SiteVersionRow; onClose: () => void }) {
  const id = useId();
  const action = useConsoleAction<null>();
  const [json, setJson] = useState("");
  const [note, setNote] = useState(row.note ?? "");
  const ready = json.trim().length > 0;
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!ready) return;
    action.run(() => consoleReplaceSiteDraft({ versionId: row.id, json, note }), { success: `Version ${row.version}'s website replaced.`, onDone: onClose });
  }
  return (
    <form onSubmit={submit} className="space-y-4 p-0.5" noValidate>
      <p className="text-sm text-text">The draft&apos;s whole website is replaced by what you paste. Copy its current one from its page first if you only mean to change a part.</p>
      <Field id={`${id}-json`} label="Website (JSON)">
        <Textarea id={`${id}-json`} value={json} onChange={(e) => setJson(e.target.value)} rows={12} className="font-mono text-xs" spellCheck={false} readOnly={action.pending} />
      </Field>
      <Field id={`${id}-note`} label="Note">
        <Input id={`${id}-note`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={VERSION_NOTE_MAX} readOnly={action.pending} />
      </Field>
      <ActionNoticeRegion notice={action.error ? { tone: "error", message: action.error } : null} />
      <Footer pending={action.pending} ready={ready} label="Replace website" onCancel={onClose} />
    </form>
  );
}

type Doing = { kind: "copy" | "replace" | "publish" | "delete"; row: SiteVersionRow } | null;

/** A design's versions, newest first: status, whether a draft is ready, who made it — and, for managers, what can be done with each. */
export function VersionTable({ designKey, designId, designName, rows, manage }: { designKey: string; designId: string; designName: string; rows: SiteVersionRow[]; manage: boolean }) {
  const [doing, setDoing] = useState<Doing>(null);
  const close = () => setDoing(null);
  const choices: VersionChoice[] = rows.map((r) => ({ id: r.id, version: r.version, status: r.status }));
  return (
    <>
      <DataTable caption={`Versions of ${designName}`} minWidth={900}>
        <THead>
          <Th>Version</Th>
          <Th>Status</Th>
          <Th>Note</Th>
          <Th numeric>Pages</Th>
          <Th>Ready to publish</Th>
          <Th>By</Th>
          <Th>Made</Th>
          <Th srOnly>Actions</Th>
        </THead>
        <TBody>
          {rows.map((v) => {
            const draft = v.status === "DRAFT";
            const items: RowMenuItem[] = [{ key: "look", label: "Look at it", href: `/sites/${designKey}/v/${v.version}` }];
            if (manage) {
              items.push({ key: "sep", separator: true }, { key: "copy", label: "New draft from this…", onSelect: () => setDoing({ kind: "copy", row: v }) });
              if (draft) {
                items.push(
                  { key: "replace", label: "Replace its website…", onSelect: () => setDoing({ kind: "replace", row: v }) },
                  { key: "publish", label: "Publish…", disabled: !v.publishReady, onSelect: () => setDoing({ kind: "publish", row: v }) },
                  { key: "sep2", separator: true },
                  { key: "delete", label: "Delete draft…", danger: true, onSelect: () => setDoing({ kind: "delete", row: v }) },
                );
              }
            }
            return (
              <Tr key={v.id}>
                <Td nowrap>
                  <RowLink href={`/sites/${designKey}/v/${v.version}`}>
                    <span className="font-medium text-text">v{v.version}</span>
                  </RowLink>
                </Td>
                <Td nowrap>
                  <span title={VERSION_STATUS[v.status].meaning}>
                    <StatusPill tone={VERSION_STATUS[v.status].tone}>{VERSION_STATUS[v.status].label}</StatusPill>
                  </span>
                </Td>
                <Td>
                  <span className="block max-w-[18rem] min-w-32 text-sm break-words text-text">{v.note || <span className="text-muted">—</span>}</span>
                </Td>
                <Td numeric muted>
                  {v.pages}
                </Td>
                <Td>
                  {v.publishReady ? (
                    <span className="text-sm text-success">Yes</span>
                  ) : (
                    <span className="block max-w-[16rem] text-xs break-words text-danger" title={v.issues.map((i) => `${i.path}: ${i.message}`).join("\n")}>
                      {plural(v.issueCount, "problem")}: {v.issues[0] ? `${v.issues[0].path} — ${v.issues[0].message}` : ""}
                    </span>
                  )}
                </Td>
                <Td muted nowrap>
                  {v.createdByName}
                </Td>
                <Td muted nowrap>
                  <RelativeTime at={v.publishedAt ?? v.createdAt} absolute="date" />
                </Td>
                <RowActionsCell>
                  <RowMenu label={`Actions for version ${v.version}`} items={items} />
                </RowActionsCell>
              </Tr>
            );
          })}
        </TBody>
      </DataTable>
      {manage && (
        <>
          <Dialog open={doing?.kind === "copy"} onClose={close} title="New version" large>
            {doing?.kind === "copy" && <NewVersionForm designId={designId} versions={choices} from={doing.row.id} onClose={close} />}
          </Dialog>
          <Dialog open={doing?.kind === "replace"} onClose={close} title={doing?.kind === "replace" ? `Replace version ${doing.row.version}'s website` : "Replace website"} large>
            {doing?.kind === "replace" && <ReplaceDraftForm row={doing.row} onClose={close} />}
          </Dialog>
          <PublishDialog row={doing?.kind === "publish" ? doing.row : null} current={rows.find((r) => r.status === "PUBLISHED")?.version ?? null} onClose={close} />
          <DeleteDraftDialog row={doing?.kind === "delete" ? doing.row : null} onClose={close} />
        </>
      )}
    </>
  );
}

function PublishDialog({ row, current, onClose }: { row: SiteVersionRow | null; current: number | null; onClose: () => void }) {
  const action = useConsoleAction<{ version: number; retired: number | null; onOffer: boolean }>();
  function close() {
    if (action.pending) return;
    action.reset();
    onClose();
  }
  return (
    <ConfirmDialog
      open={row !== null}
      onClose={close}
      title="Publish this version"
      confirmLabel="Publish"
      pending={action.pending}
      error={action.error}
      onConfirm={() => {
        if (row)
          action.run(() => consolePublishSiteVersion(row.id), {
            success: (d) => `Version ${d.version} published${d.retired ? `; version ${d.retired} retired` : ""}.${d.onOffer ? "" : " The design isn't on sale, so nobody can have it yet."}`,
            onDone: onClose,
          });
      }}
    >
      {row && (
        <>
          <p>
            Version {row.version} becomes what new sites of this design are made from{current !== null ? `, and version ${current} is retired` : ""}. It can never change after this: a change is a new version.
          </p>
          <p className="text-muted">
            Sites already made keep the version they were made from. Somebody who opened the design before and signs up now is told it has been updated, and opens it again.
          </p>
        </>
      )}
    </ConfirmDialog>
  );
}

function DeleteDraftDialog({ row, onClose }: { row: SiteVersionRow | null; onClose: () => void }) {
  const action = useConsoleAction<null>();
  function close() {
    if (action.pending) return;
    action.reset();
    onClose();
  }
  return (
    <ConfirmDialog
      open={row !== null}
      onClose={close}
      title="Delete this draft"
      confirmLabel="Delete draft"
      tone="danger"
      pending={action.pending}
      error={action.error}
      onConfirm={() => {
        if (row) action.run(() => consoleDeleteSiteDraft(row.id), { success: `Draft version ${row.version} deleted.`, onDone: onClose });
      }}
    >
      {row && <p>Version {row.version} is a draft nobody but staff has seen. It is deleted for good; the audit log keeps that it was.</p>}
    </ConfirmDialog>
  );
}
