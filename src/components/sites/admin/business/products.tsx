"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { Link2, Plus, Trash2 } from "lucide-react";
import { searchSiteItems, siteItemsByIds, type SiteItemOption } from "@/actions/site-orders";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { confirmAction } from "@/components/ui/confirm";
import { Picture } from "@/components/sites/studio/art";
import { PicturePicker } from "@/components/sites/studio/editor/fields";
import { blankCollection, blankProduct, newDataId, paragraphsFrom, paragraphsText, PRODUCT_SLUG, uniqueSlug, withoutCollection } from "@/lib/sites/business-data";
import { rupees, type Product, type ProductOption, type SiteData } from "@/lib/sites/studio/data";
import { CountInput, FieldRow, ItemPanel, ItemTools, ListDetail, MoneyInput, moved } from "@/components/sites/admin/business/fields";

/**
 * Website › Business details › Products (a bakery's Menu) and Categories: what the website's shop, menu and product
 * pages show. A product's page lives at its web address under the design's product page (`productBase`).
 */

type Change = (next: SiteData) => void;

export function ProductsTab({ data, onChange, bakery, productBase, disabled, fresh, markFresh }: { data: SiteData; onChange: Change; bakery: boolean; productBase: string | null; disabled: boolean; fresh: Set<string>; markFresh: (id: string) => void }) {
  const [openId, setOpenId] = useState<string | null>(data.products[0]?.id ?? null);
  const open = data.products.find((p) => p.id === openId) ?? null;
  const index = open ? data.products.indexOf(open) : -1;
  const noun = bakery ? "bake" : "product";
  const set = (patch: Partial<Product>) => {
    if (!open) return;
    const next = { ...open, ...patch };
    // A product added now follows its name for its web address until it is saved; after that the address stays put, as
    // links to it may be out in the world.
    if (patch.name !== undefined && fresh.has(open.id)) next.slug = uniqueSlug(patch.name, data.products.filter((p) => p.id !== open.id).map((p) => p.slug), open.id);
    onChange({ ...data, products: data.products.map((p) => (p.id === open.id ? next : p)) });
  };
  const add = () => {
    const id = newDataId(bakery ? "bake" : "product", data.products.map((p) => p.id));
    markFresh(id);
    onChange({ ...data, products: [...data.products, blankProduct(id, id)] });
    setOpenId(id);
  };
  const remove = async () => {
    if (!open) return;
    const ok = await confirmAction({ title: `Delete ${open.name || `this ${noun}`}?`, message: "Its page goes, and the website's pages that show it leave it out. This happens when you save.", confirmLabel: "Delete", danger: true });
    if (!ok) return;
    const rest = data.products.filter((p) => p.id !== open.id);
    onChange({ ...data, products: rest });
    setOpenId(rest[Math.max(0, index - 1)]?.id ?? null);
  };

  return (
    <ListDetail
      items={data.products}
      openId={openId}
      onOpen={setOpenId}
      onAdd={add}
      addLabel={bakery ? "Add a bake" : "Add a product"}
      emptyText={bakery ? "No bakes yet. Add what you sell, with its price and the choices it comes in." : "No products yet. Add what you sell, with its price."}
      title={(p, i) => p.name.trim() || `Untitled ${noun} ${i + 1}`}
      meta={(p) => `${rupees(p.price)}${p.available ? "" : " · sold out"}`}
      thumb={(p) => (
        <span className="h-10 w-10 shrink-0 overflow-hidden rounded-md border border-line bg-surface-sunken">
          <Picture image={p.image} className="h-full w-full" decorative />
        </span>
      )}
      matches={(p, q) => p.name.toLowerCase().includes(q)}
      disabled={disabled}
    >
      {open ? (
        <ItemPanel heading={open.name.trim() || `Untitled ${noun}`} disabled={disabled} tools={<ItemTools index={index} count={data.products.length} name={open.name || noun} disabled={disabled} onMove={(by) => onChange({ ...data, products: moved(data.products, index, by) })} onDelete={() => void remove()} />}>
          <ProductFields key={open.id} product={open} set={set} data={data} bakery={bakery} productBase={productBase} />
        </ItemPanel>
      ) : (
        <p className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-muted">{data.products.length ? `Choose a ${noun} to change it.` : `Add your first ${noun}.`}</p>
      )}
    </ListDetail>
  );
}

function ProductFields({ product: p, set, data, bakery, productBase }: { product: Product; set: (patch: Partial<Product>) => void; data: SiteData; bakery: boolean; productBase: string | null }) {
  const id = useId();
  const slugOk = PRODUCT_SLUG.test(p.slug);
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldRow label="Name" htmlFor={`${id}-name`} error={p.name.trim() ? null : "A name is needed."}>
          <Input id={`${id}-name`} value={p.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />
        </FieldRow>
        <FieldRow label="Web address" htmlFor={`${id}-slug`} error={slugOk ? null : "Lower-case letters, digits and hyphens only."} help={productBase ? `Its page: /${productBase}/${p.slug}` : undefined}>
          <Input id={`${id}-slug`} value={p.slug} maxLength={60} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/\s+/g, "-") })} />
        </FieldRow>
      </div>
      <FieldRow label="One line about it" htmlFor={`${id}-tag`} help="Under its name, on cards and its page.">
        <Input id={`${id}-tag`} value={p.tagline} maxLength={140} onChange={(e) => set({ tagline: e.target.value })} />
      </FieldRow>
      <FieldRow label="Description" htmlFor={`${id}-desc`} help="On its page. Leave a blank line between paragraphs.">
        <Textarea id={`${id}-desc`} rows={4} defaultValue={paragraphsText(p.description)} onChange={(e) => set({ description: paragraphsFrom(e.target.value).slice(0, 6).map((x) => x.slice(0, 600)) })} />
      </FieldRow>
      <div className="grid gap-4 sm:grid-cols-3">
        <MoneyInput
          label="Price"
          value={p.price}
          onChange={(v) => set({ price: v ?? 0 })}
          disabled={!!p.itemId}
          help={p.itemId ? "From the CRM item, with its GST." : p.options.some((o) => o.kind === "choice") ? "For the first choice; each choice can add to it." : undefined}
        />
        <MoneyInput label="Earlier price" optional value={p.compareAt} onChange={(v) => set({ compareAt: v })} help="Shown struck through. Only if it really was this price." />
        <FieldRow label={bakery ? "Weight or pack" : "Size"} htmlFor={`${id}-size`} help={bakery ? "Like 500 g, or box of 6." : "Like 30 ml or 50 g."}>
          <Input id={`${id}-size`} value={p.size} maxLength={40} onChange={(e) => set({ size: e.target.value })} />
        </FieldRow>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-text">{bakery ? "Available to order" : "In stock"}</p>
          <Switch checked={p.available} onChange={(v) => set({ available: v })} aria-label={bakery ? "Available to order" : "In stock"} />
          <p className="text-xs text-muted">{p.available ? "Shown, and can be added." : "Shown as sold out."}</p>
        </div>
        <FieldRow label="Label" htmlFor={`${id}-badge`} help="A word on its picture, like New or Bestseller. Only if true.">
          <Input id={`${id}-badge`} value={p.badge} maxLength={30} onChange={(e) => set({ badge: e.target.value })} />
        </FieldRow>
        {bakery && <CountInput label="Notice it needs" suffix="hours" min={0} max={504} value={p.noticeHours} onChange={(v) => set({ noticeHours: v })} help="How long before pickup it must be ordered. 0 for none." />}
      </div>
      <ItemLink product={p} set={set} />
      {data.collections.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-text">Categories</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {data.collections.map((c) => (
              <label key={c.id} className="inline-flex min-h-8 items-center gap-2 text-sm text-text">
                <input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={p.collections.includes(c.id)} onChange={(e) => set({ collections: e.target.checked ? [...p.collections, c.id].slice(0, 8) : p.collections.filter((x) => x !== c.id) })} />
                {c.name || "Untitled category"}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <PicturePicker label="Picture" value={p.image} path={`${p.id}.image`} onChange={(v) => set({ image: v ?? { art: "studio.placeholder", alt: "" } })} help="On cards and at the top of its page." />
        <div className="space-y-2">
          <p className="text-[13px] font-medium text-text">More pictures</p>
          {p.gallery.map((g, gi) => (
            <div key={gi} className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <PicturePicker label={`Picture ${gi + 2}`} value={g} path={`${p.id}.gallery.${gi}`} onChange={(v) => set({ gallery: v ? p.gallery.map((x, xi) => (xi === gi ? v : x)) : p.gallery.filter((_, xi) => xi !== gi) })} />
              </div>
            </div>
          ))}
          {p.gallery.length < 6 && (
            <button type="button" onClick={() => set({ gallery: [...p.gallery, { art: "studio.placeholder", alt: "" }] })} className="inline-flex h-8 items-center gap-1.5 rounded-base border border-line-strong px-2.5 text-[13px] font-medium hover:bg-surface-sunken">
              <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a picture
            </button>
          )}
        </div>
      </div>
      <OptionsEditor options={p.options} onChange={(options) => set({ options })} bakery={bakery} />
      <DetailsEditor details={p.details} onChange={(details) => set({ details })} />
    </div>
  );
}

/**
 * The CRM item a product is (roadmap Phase 1, 6 Dec 2026 — src/lib/sites/item-prices.ts): linked, the published website
 * sells it at the item's price with its GST, and shows it sold out when the item is switched off or sold out on the
 * Digital menu. Its name, pictures, words and options stay the website's.
 */
function ItemLink({ product: p, set }: { product: Product; set: (patch: Partial<Product>) => void }) {
  const id = useId();
  const [linked, setLinked] = useState<SiteItemOption | null>(null);
  const [missing, setMissing] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<SiteItemOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!p.itemId) return;
    let current = true;
    void siteItemsByIds([p.itemId]).then((r) => {
      if (!current) return;
      if (!r.ok) return setError(r.error);
      setLinked(r.data[0] ?? null);
      setMissing(!r.data[0]);
    });
    return () => {
      current = false;
    };
  }, [p.itemId]);

  const find = () =>
    start(async () => {
      setError(null);
      const r = await searchSiteItems(query);
      if (!r.ok) return setError(r.error);
      setFound(r.data);
    });

  const link = (o: SiteItemOption) => {
    setLinked(o);
    setMissing(false);
    setFound(null);
    setQuery("");
    // The price kept here follows the item's, so the owner's preview shows what the website will charge.
    set({ itemId: o.id, price: o.paise });
  };

  return (
    <fieldset className="space-y-2 rounded-lg border border-line p-3">
      <legend className="px-1 text-sm font-medium text-text">CRM item</legend>
      {p.itemId ? (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p className="min-w-0 text-text">
            <Link2 className="mr-1.5 inline h-3.5 w-3.5 text-muted" aria-hidden="true" />
            {linked ? (
              <>
                <span className="font-mono text-xs">{linked.ref}</span> · {linked.name} · {rupees(linked.paise)} with GST
                {!linked.buyable && <span className="text-warning"> · switched off or sold out, so shown sold out</span>}
              </>
            ) : missing ? (
              <span className="text-warning">The linked item no longer exists, so the website shows this as sold out.</span>
            ) : (
              <span className="text-muted">Linked to a CRM item.</span>
            )}
          </p>
          <button type="button" onClick={() => (set({ itemId: undefined }), setLinked(null), setMissing(false))} className="text-[13px] font-medium text-brand hover:underline">
            Unlink
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-muted">Link it to an item in Items, so its price changes in one place: the website sells it at the item&apos;s price with GST.</p>
          <form
            className="flex max-w-md gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              find();
            }}
          >
            <label htmlFor={`${id}-item`} className="sr-only">
              Find an item by name or SKU
            </label>
            <Input id={`${id}-item`} value={query} placeholder="Find an item by name or SKU" maxLength={120} onChange={(e) => setQuery(e.target.value)} />
            <button type="submit" disabled={pending || query.trim().length < 2} className="inline-flex h-9 shrink-0 items-center rounded-base border border-line-strong px-3 text-[13px] font-medium hover:bg-surface-sunken disabled:opacity-50">
              {pending ? "Finding…" : "Find"}
            </button>
          </form>
          {found && (
            <ul className="max-w-md divide-y divide-line rounded-md border border-line text-sm" aria-label="Items found">
              {found.length === 0 && <li className="p-2 text-muted">No active item has that name or SKU.</li>}
              {found.map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-3 p-2">
                  <span className="min-w-0">
                    <span className="block truncate text-text">{o.name}</span>
                    <span className="block text-xs text-muted">
                      {o.ref} · {o.sku} · {rupees(o.paise)} with GST
                    </span>
                  </span>
                  <button type="button" onClick={() => link(o)} className="shrink-0 text-[13px] font-medium text-brand hover:underline" aria-label={`Link ${o.name}`}>
                    Link
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}

const OPTION_KINDS: { value: ProductOption["kind"]; label: string }[] = [
  { value: "choice", label: "Pick one (size, flavour)" },
  { value: "toggle", label: "Yes or no (eggless, gift wrap)" },
  { value: "text", label: "Words to write (a message on the cake)" },
];

function optionOf(kind: ProductOption["kind"], id: string, name: string): ProductOption {
  if (kind === "text") return { id, name, kind, maxLength: 30, help: "" };
  if (kind === "toggle") return { id, name, kind, label: name, priceDelta: 0 };
  return { id, name, kind, values: [{ id: "first", label: "", priceDelta: 0, available: true }] };
}

/** The choices a product comes in: sizes and flavours, eggless, a message to pipe on the cake. */
function OptionsEditor({ options, onChange, bakery }: { options: ProductOption[]; onChange: (o: ProductOption[]) => void; bakery: boolean }) {
  const id = useId();
  const setAt = (i: number, next: ProductOption) => onChange(options.map((o, oi) => (oi === i ? next : o)));
  return (
    <fieldset className="space-y-3 rounded-lg border border-line p-4">
      <legend className="px-1 text-sm font-medium text-text">Choices</legend>
      <p className="text-xs text-muted">{bakery ? "Sizes, flavours, eggless, a message on the cake. Each can add to the price." : "Sizes or shades. Each can add to the price."}</p>
      {options.map((o, i) => (
        <div key={o.id} className="space-y-3 rounded-lg bg-surface-sunken p-3">
          <div className="flex flex-wrap items-end gap-3">
            <FieldRow label="Name" htmlFor={`${id}-${i}-name`} className="min-w-40 flex-1">
              <Input id={`${id}-${i}-name`} value={o.name} maxLength={60} onChange={(e) => setAt(i, { ...o, name: e.target.value })} />
            </FieldRow>
            <FieldRow label="Kind" htmlFor={`${id}-${i}-kind`} className="min-w-48">
              <Select id={`${id}-${i}-kind`} value={o.kind} onChange={(e) => setAt(i, optionOf(e.target.value as ProductOption["kind"], o.id, o.name))}>
                {OPTION_KINDS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </Select>
            </FieldRow>
            <ItemTools index={i} count={options.length} name={o.name || "this choice"} onMove={(by) => onChange(moved(options, i, by))} onDelete={() => onChange(options.filter((_, oi) => oi !== i))} />
          </div>
          {o.kind === "choice" && (
            <div className="space-y-2">
              {o.values.map((v, vi) => (
                <div key={v.id} className="flex flex-wrap items-end gap-3">
                  <FieldRow label={vi === 0 ? "Choice" : `Choice ${vi + 1}`} htmlFor={`${id}-${i}-${vi}`} className="min-w-40 flex-1">
                    <Input id={`${id}-${i}-${vi}`} value={v.label} maxLength={60} placeholder={bakery ? "½ kg · serves 4–6" : "30 ml"} onChange={(e) => setAt(i, { ...o, values: o.values.map((x, xi) => (xi === vi ? { ...x, label: e.target.value } : x)) })} />
                  </FieldRow>
                  <div className="w-36">
                    <MoneyInput label="Adds" optional value={v.priceDelta || null} onChange={(p) => setAt(i, { ...o, values: o.values.map((x, xi) => (xi === vi ? { ...x, priceDelta: p ?? 0 } : x)) })} />
                  </div>
                  <label className="inline-flex min-h-9 items-center gap-2 text-sm text-text">
                    <input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={v.available} onChange={(e) => setAt(i, { ...o, values: o.values.map((x, xi) => (xi === vi ? { ...x, available: e.target.checked } : x)) })} />
                    Available
                  </label>
                  <button type="button" disabled={o.values.length < 2} onClick={() => setAt(i, { ...o, values: o.values.filter((_, xi) => xi !== vi) })} aria-label={`Delete ${v.label || "this choice"}`} className="inline-flex h-9 w-9 items-center justify-center rounded-base text-muted hover:bg-surface hover:text-danger disabled:opacity-40">
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              ))}
              {o.values.length < 12 && (
                <button type="button" onClick={() => setAt(i, { ...o, values: [...o.values, { id: newDataId("v", o.values.map((x) => x.id)), label: "", priceDelta: 0, available: true }] })} className="inline-flex h-8 items-center gap-1.5 rounded-base px-2 text-[13px] font-medium text-brand hover:bg-surface">
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a choice
                </button>
              )}
            </div>
          )}
          {o.kind === "toggle" && (
            <div className="flex flex-wrap items-end gap-3">
              <FieldRow label="What the box says" htmlFor={`${id}-${i}-label`} className="min-w-48 flex-1">
                <Input id={`${id}-${i}-label`} value={o.label} maxLength={80} placeholder="Make it eggless" onChange={(e) => setAt(i, { ...o, label: e.target.value })} />
              </FieldRow>
              <div className="w-36">
                <MoneyInput label="Adds" optional value={o.priceDelta || null} onChange={(p) => setAt(i, { ...o, priceDelta: p ?? 0 })} />
              </div>
            </div>
          )}
          {o.kind === "text" && (
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-40">
                <CountInput label="Longest" suffix="characters" min={1} max={120} value={o.maxLength} onChange={(n) => setAt(i, { ...o, maxLength: n })} />
              </div>
              <FieldRow label="Help under the box" htmlFor={`${id}-${i}-help`} className="min-w-48 flex-1">
                <Input id={`${id}-${i}-help`} value={o.help} maxLength={160} placeholder="Piped in chocolate." onChange={(e) => setAt(i, { ...o, help: e.target.value })} />
              </FieldRow>
            </div>
          )}
        </div>
      ))}
      {options.length < 6 && (
        <button type="button" onClick={() => onChange([...options, optionOf("choice", newDataId("o", options.map((o) => o.id)), "")])} className="inline-flex h-8 items-center gap-1.5 rounded-base border border-line-strong px-2.5 text-[13px] font-medium hover:bg-surface-sunken">
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a choice for customers
        </button>
      )}
    </fieldset>
  );
}

/** Label and value lines on its page: key ingredients, skin type, how to keep it. */
function DetailsEditor({ details, onChange }: { details: Product["details"]; onChange: (d: Product["details"]) => void }) {
  const id = useId();
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium text-text">Details</legend>
      <p className="text-xs text-muted">Lines on its page, like key ingredients or how to keep it.</p>
      {details.map((d, i) => (
        <div key={i} className="flex flex-wrap items-end gap-3">
          <FieldRow label="Label" htmlFor={`${id}-${i}-l`} className="w-44">
            <Input id={`${id}-${i}-l`} value={d.label} maxLength={40} onChange={(e) => onChange(details.map((x, xi) => (xi === i ? { ...x, label: e.target.value } : x)))} />
          </FieldRow>
          <FieldRow label="Text" htmlFor={`${id}-${i}-v`} className="min-w-48 flex-1">
            <Input id={`${id}-${i}-v`} value={d.value} maxLength={300} onChange={(e) => onChange(details.map((x, xi) => (xi === i ? { ...x, value: e.target.value } : x)))} />
          </FieldRow>
          <ItemTools index={i} count={details.length} name={d.label || "this line"} onMove={(by) => onChange(moved(details, i, by))} onDelete={() => onChange(details.filter((_, xi) => xi !== i))} />
        </div>
      ))}
      {details.length < 10 && (
        <button type="button" onClick={() => onChange([...details, { label: "", value: "" }])} className="inline-flex h-8 items-center gap-1.5 rounded-base border border-line-strong px-2.5 text-[13px] font-medium hover:bg-surface-sunken">
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a line
        </button>
      )}
    </fieldset>
  );
}

export function CategoriesTab({ data, onChange, disabled }: { data: SiteData; onChange: Change; disabled: boolean }) {
  const id = useId();
  const remove = async (i: number) => {
    const c = data.collections[i]!;
    const used = data.products.filter((p) => p.collections.includes(c.id)).length;
    const ok = await confirmAction({
      title: `Delete ${c.name || "this category"}?`,
      message: `${used ? `Its ${used} product${used === 1 ? "" : "s"} stay, without it. ` : ""}A section of a page that shows this category will show nothing. This happens when you save.`,
      confirmLabel: "Delete",
      danger: true,
    });
    if (ok) onChange(withoutCollection(data, c.id));
  };
  return (
    <div className="max-w-3xl space-y-3">
      <p className="text-sm text-muted">The groups your shop or menu is sorted into, and its filters. Put each product in its categories on the product itself.</p>
      {data.collections.map((c, i) => (
        <div key={c.id} className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-surface p-4">
          <FieldRow label="Name" htmlFor={`${id}-${i}-n`} className="w-56" error={c.name.trim() ? null : "A name is needed."}>
            <Input id={`${id}-${i}-n`} value={c.name} maxLength={60} disabled={disabled} onChange={(e) => onChange({ ...data, collections: data.collections.map((x, xi) => (xi === i ? { ...x, name: e.target.value } : x)) })} />
          </FieldRow>
          <FieldRow label="One line about it" htmlFor={`${id}-${i}-b`} className="min-w-56 flex-1">
            <Input id={`${id}-${i}-b`} value={c.blurb} maxLength={200} disabled={disabled} onChange={(e) => onChange({ ...data, collections: data.collections.map((x, xi) => (xi === i ? { ...x, blurb: e.target.value } : x)) })} />
          </FieldRow>
          <p className="min-h-9 text-xs leading-9 text-muted">{data.products.filter((p) => p.collections.includes(c.id)).length} products</p>
          <ItemTools index={i} count={data.collections.length} name={c.name || "this category"} disabled={disabled} onMove={(by) => onChange({ ...data, collections: moved(data.collections, i, by) })} onDelete={() => void remove(i)} />
        </div>
      ))}
      <button type="button" disabled={disabled} onClick={() => onChange({ ...data, collections: [...data.collections, blankCollection(newDataId("cat", data.collections.map((c) => c.id)))] })} className="inline-flex h-9 items-center gap-1.5 rounded-base border border-line-strong px-3 text-sm font-medium hover:bg-surface-sunken disabled:opacity-50">
        <Plus className="h-4 w-4" aria-hidden="true" /> Add a category
      </button>
    </div>
  );
}
