"use client";

import { SelectParamFilter } from "@/components/ui/select-param-filter";
import { MultiParamFilter } from "@/components/ui/multi-param-filter";
import { useFilterValue } from "@/components/ui/filter-draft";

/**
 * More filters on the Leads list, the choices that narrow each other (owner, 28–29 Nov 2026): a brand's products, and a
 * country's states and a state's cities — worked out here from what is chosen so far, the panel's draft included, so
 * picking India lists India's states before anything is applied. A wider choice clears the narrower ones.
 */

export function BrandProductFilters({
  brands,
  items,
  brandParam = "brand",
  itemParam = "item",
  brandLabel = "Brand",
  itemLabel = "Products",
}: {
  brands: { id: string; name: string }[];
  items: { id: string; name: string; brandId: string | null; brandName: string | null }[];
  /** Another list's own names for them — the Customers list's "bought" pair (owner, 2 Dec 2026). */
  brandParam?: string;
  itemParam?: string;
  brandLabel?: string;
  itemLabel?: string;
}) {
  const brand = useFilterValue(brandParam);
  const products = items
    .filter((i) => !brand || i.brandId === brand)
    .map((i) => ({ value: i.id, label: i.brandName && !brand ? `${i.name} · ${i.brandName}` : i.name }));
  return (
    <>
      <SelectParamFilter searchable variant="stacked" paramName={brandParam} label={brandLabel} allLabel="Any brand" resetParams={["page", itemParam]} options={brands.map((b) => ({ value: b.id, label: b.name }))} />
      {/* Several products at once (owner, 2 Dec 2026): any of them. */}
      <MultiParamFilter paramName={itemParam} label={itemLabel} allLabel="Any product" noun={{ one: "product", many: "products" }} options={products} />
    </>
  );
}

const same = (a: string, b: string) => !b || a.toLowerCase() === b.toLowerCase();
const choicesOf = (values: string[]) =>
  [...new Map(values.filter(Boolean).map((v) => [v.toLowerCase(), v])).values()].sort((a, b) => a.localeCompare(b)).map((v) => ({ value: v, label: v }));

export function PlaceFilters({ places }: { places: { country: string; state: string; city: string }[] }) {
  const country = useFilterValue("country");
  const state = useFilterValue("state");
  return (
    <>
      <SelectParamFilter searchable variant="stacked" paramName="country" label="Country" allLabel="Any country" resetParams={["page", "state", "city"]} options={choicesOf(places.map((p) => p.country))} />
      <SelectParamFilter
        searchable
        variant="stacked"
        paramName="state"
        label="State"
        allLabel="Any state"
        resetParams={["page", "city"]}
        options={choicesOf(places.filter((p) => same(p.country, country)).map((p) => p.state))}
      />
      <SelectParamFilter
        searchable
        variant="stacked"
        paramName="city"
        label="City"
        allLabel="Any city"
        options={choicesOf(places.filter((p) => same(p.country, country) && same(p.state, state)).map((p) => p.city))}
      />
    </>
  );
}
