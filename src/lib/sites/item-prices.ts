import type { PrismaClient } from "@prisma/client";
import { formatItemId } from "@/lib/order-id";
import type { SiteData } from "@/lib/sites/studio/data";

/**
 * Products from the CRM (roadmap Phase 1, 6 Dec 2026): a website product linked to a CRM item (`Product.itemId`, set in
 * Website › Business details) takes the item's price and whether it can be bought, so a price changes in one place.
 *
 *   · **The price with GST.** An item's selling price is before tax and the CRM adds GST on its bills; a shopper is
 *     shown and charged what they pay, so the site's price is the selling price with the item's GST rate on top,
 *     rounded to the paisa. An item with no rate is shown at its selling price.
 *   · **Can't be bought** when the item is switched off, is sold out on the Digital menu, or no longer exists — and
 *     still when the product itself is marked unavailable.
 *   · A struck-through "was" price stays only while it is above the item's price.
 *
 * The rest — name, pictures, words, options and their extra prices — stays the website's own. Applied where a
 * published site is read (src/lib/sites/live-site.ts), so its pages and the orders it takes (./site-orders.ts) use the
 * same price; and in the owner's preview. Runs as the workspace.
 */

type ItemRead = Pick<PrismaClient, "item">;

/** An item's price to a shopper, in paise: the selling price with its GST. */
export function itemPaise(sellingPrice: number, taxRatePercent: number | null): number {
  const rate = taxRatePercent !== null && Number.isFinite(taxRatePercent) && taxRatePercent > 0 ? taxRatePercent : 0;
  return Math.round(sellingPrice * (1 + rate / 100) * 100);
}

export type ItemPrice = { id: string; paise: number; buyable: boolean; name: string; ref: string };

/** The items these ids name, as a site reads them. */
export async function itemPrices(client: ItemRead, ids: string[]): Promise<Map<string, ItemPrice>> {
  const wanted = [...new Set(ids)].slice(0, 300);
  if (!wanted.length) return new Map();
  const rows = await client.item.findMany({
    where: { id: { in: wanted } },
    select: { id: true, itemSeq: true, name: true, sellingPrice: true, taxRatePercent: true, active: true, digitalMenuItem: { select: { soldOut: true } } },
  });
  return new Map(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        paise: itemPaise(Number(r.sellingPrice), r.taxRatePercent === null ? null : Number(r.taxRatePercent)),
        buyable: r.active && !r.digitalMenuItem?.soldOut,
        name: r.name,
        ref: formatItemId(r.itemSeq),
      },
    ]),
  );
}

/** The site's business data with its linked products priced from their CRM items. Unchanged where none is linked. */
export async function withItemPrices(client: ItemRead, data: SiteData): Promise<SiteData> {
  const ids = data.products.flatMap((p) => (p.itemId ? [p.itemId] : []));
  if (!ids.length) return data;
  const items = await itemPrices(client, ids);
  return {
    ...data,
    products: data.products.map((p) => {
      if (!p.itemId) return p;
      const item = items.get(p.itemId);
      if (!item) return { ...p, available: false };
      return { ...p, price: item.paise, compareAt: p.compareAt !== null && p.compareAt > item.paise ? p.compareAt : null, available: p.available && item.buyable };
    }),
  };
}
