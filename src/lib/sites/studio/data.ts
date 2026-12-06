import type { CmsIssue } from "@/lib/cms/types";
import { cleanImage, type ImageRef } from "@/lib/sites/studio/schema";

/**
 * A version-2 site's business data: what it sells or offers, at what price, who works there, when it is open and
 * when it takes bookings or pickups. The pages (./schema.ts) only point at it by id.
 *
 * Kept apart from the pages on purpose (owner's brief, 5 Dec 2026):
 *   · it is saved on its own (prisma/schema.prisma `SiteData`), so publishing, rolling back or restoring the pages
 *     never changes a price, a product, a slot or an order;
 *   · Deskzo AI's page edits can't reach it (./ops.ts) — prices, stock, booking times and payment settings change only
 *     where the owner changes them, and sees it;
 *   · a template version carries a sample of it (site_template_versions.data), marked `sample`, copied once into a new
 *     site and replaced by the business's own.
 *
 * Money is in paise. Orders and appointments are not kept here: a published site's are its own records
 * (src/lib/sites/site-orders.ts), and a demo checkout or booking ends in a sample confirmation in the visitor's browser,
 * with nothing written (src/components/sites/studio/demo).
 */

export const DATA_VERSION = 1 as const;

export type Collection = { id: string; name: string; blurb: string };

export type ProductOption =
  | { id: string; name: string; kind: "choice"; values: { id: string; label: string; priceDelta: number; available: boolean }[] }
  | { id: string; name: string; kind: "text"; maxLength: number; help: string }
  | { id: string; name: string; kind: "toggle"; label: string; priceDelta: number };

export type Product = {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  description: string[];
  collections: string[];
  /** Paise, before any option. */
  price: number;
  /** Paise: the price it was, shown struck through. Only when it truly was. */
  compareAt: number | null;
  image: ImageRef;
  gallery: ImageRef[];
  options: ProductOption[];
  available: boolean;
  /** The size printed on the pack or the weight: "30 ml", "500 g". */
  size: string;
  details: { label: string; value: string }[];
  /** For orders to collect: how many hours' notice it needs (a celebration cake, 48). */
  noticeHours: number;
  badge: string;
  /**
   * The CRM item it is (roadmap Phase 1, 6 Dec 2026 — src/lib/sites/item-prices.ts): where there is one, the published
   * site and the orders it takes use the item's price with its GST, and the item being switched off or sold out on the
   * Digital menu makes it unavailable, so a price changes in one place. Absent: the price kept here.
   */
  itemId?: string;
};

export type Service = { id: string; name: string; summary: string; category: string; durationMin: number; /** Paise; null: priced at the visit. */ priceFrom: number | null };

export type Person = { id: string; name: string; role: string; bio: string; languages: string[]; qualifications: string; image: ImageRef | null; services: string[]; /** Days they work, 0 = Sunday. */ days: number[] };

export type OpenHours = { day: number; open: string; close: string }[];

export type SiteData = {
  v: typeof DATA_VERSION;
  /** Still the template's sample: what the launch checklist asks to replace. */
  sample: boolean;
  currency: "INR";
  business: { phone: string; email: string; address: string[]; area: string; city: string; directions: string; parking: string; access: string; whatsapp: string };
  hours: OpenHours;
  collections: Collection[];
  products: Product[];
  services: Service[];
  people: Person[];
  /** Appointments: slot length, how soon and how far ahead. */
  booking: { slotMinutes: number; leadHours: number; daysAhead: number };
  /** Orders to collect: slot length, the shortest notice, how far ahead. */
  pickup: { slotMinutes: number; leadHours: number; daysAhead: number };
  /** Delivery for a shop. */
  shipping: { methods: { id: string; label: string; price: number; eta: string }[]; freeOver: number | null };
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/g;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(CONTROL, "").trim().slice(0, max) : "");
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const money = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 100_000_000 ? v : null);
const int = (v: unknown, min: number, max: number, fallback: number) => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : fallback);
const strs = (v: unknown, max: number, items: number) => (Array.isArray(v) ? v.map((x) => str(x, max)).filter(Boolean).slice(0, items) : []);
const ids = (v: unknown, items: number) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && ID.test(x)))].slice(0, items) : []);

function cleanOption(raw: unknown): ProductOption | null {
  if (!isObj(raw) || typeof raw.id !== "string" || !ID.test(raw.id)) return null;
  const name = str(raw.name, 60);
  if (!name) return null;
  if (raw.kind === "text") return { id: raw.id, name, kind: "text", maxLength: int(raw.maxLength, 1, 120, 40), help: str(raw.help, 160) };
  if (raw.kind === "toggle") return { id: raw.id, name, kind: "toggle", label: str(raw.label, 80) || name, priceDelta: money(raw.priceDelta) ?? 0 };
  const values = Array.isArray(raw.values)
    ? raw.values.flatMap((v) => (isObj(v) && typeof v.id === "string" && ID.test(v.id) && str(v.label, 60) ? [{ id: v.id, label: str(v.label, 60), priceDelta: money(v.priceDelta) ?? 0, available: v.available !== false }] : [])).slice(0, 12)
    : [];
  return values.length ? { id: raw.id, name, kind: "choice", values } : null;
}

/** The business data, cleaned. Issues name what is wrong; the cleaned value keeps what is right. */
export function checkSiteData(input: unknown): { ok: boolean; value: SiteData; issues: CmsIssue[] } {
  const issues: CmsIssue[] = [];
  const o = isObj(input) ? input : {};
  if (o.v !== DATA_VERSION) issues.push({ path: "v", message: "This business data was saved by a different editor." });
  const b = isObj(o.business) ? o.business : {};
  const seen = new Set<string>();
  const unique = (id: string, path: string) => {
    if (seen.has(id)) issues.push({ path, message: "Two things share this id." });
    seen.add(id);
  };
  const collections: Collection[] = (Array.isArray(o.collections) ? o.collections : []).flatMap((c, i) => {
    if (!isObj(c) || typeof c.id !== "string" || !ID.test(c.id) || !str(c.name, 60)) return [];
    unique(`c:${c.id}`, `collections[${i}]`);
    return [{ id: c.id, name: str(c.name, 60), blurb: str(c.blurb, 200) }];
  });
  const products: Product[] = (Array.isArray(o.products) ? o.products : []).slice(0, 200).flatMap((p, i) => {
    if (!isObj(p) || typeof p.id !== "string" || !ID.test(p.id)) return [];
    const slug = typeof p.slug === "string" && /^[a-z0-9-]{1,60}$/.test(p.slug) ? p.slug : p.id;
    unique(`p:${p.id}`, `products[${i}]`);
    unique(`ps:${slug}`, `products[${i}].slug`);
    const price = money(p.price);
    if (price === null) issues.push({ path: `products[${i}].price`, message: "A product needs a price." });
    const image = cleanImage(p.image);
    return [
      {
        id: p.id,
        slug,
        name: str(p.name, 80) || "Untitled product",
        tagline: str(p.tagline, 140),
        description: strs(p.description, 600, 6),
        collections: ids(p.collections, 8),
        price: price ?? 0,
        compareAt: money(p.compareAt),
        image: image ?? { art: "studio.placeholder", alt: "" },
        gallery: (Array.isArray(p.gallery) ? p.gallery : []).map(cleanImage).filter((x): x is ImageRef => !!x).slice(0, 6),
        options: (Array.isArray(p.options) ? p.options : []).map(cleanOption).filter((x): x is ProductOption => !!x).slice(0, 6),
        available: p.available !== false,
        size: str(p.size, 40),
        details: (Array.isArray(p.details) ? p.details : []).flatMap((d) => (isObj(d) && str(d.label, 40) ? [{ label: str(d.label, 40), value: str(d.value, 300) }] : [])).slice(0, 10),
        noticeHours: int(p.noticeHours, 0, 24 * 21, 0),
        badge: str(p.badge, 30),
        ...(typeof p.itemId === "string" && /^[a-z0-9]{8,40}$/i.test(p.itemId) ? { itemId: p.itemId } : {}),
      },
    ];
  });
  const services: Service[] = (Array.isArray(o.services) ? o.services : []).slice(0, 100).flatMap((s, i) => {
    if (!isObj(s) || typeof s.id !== "string" || !ID.test(s.id) || !str(s.name, 80)) return [];
    unique(`s:${s.id}`, `services[${i}]`);
    return [{ id: s.id, name: str(s.name, 80), summary: str(s.summary, 300), category: str(s.category, 40) || "General", durationMin: int(s.durationMin, 5, 480, 30), priceFrom: money(s.priceFrom) }];
  });
  const people: Person[] = (Array.isArray(o.people) ? o.people : []).slice(0, 50).flatMap((p, i) => {
    if (!isObj(p) || typeof p.id !== "string" || !ID.test(p.id) || !str(p.name, 80)) return [];
    unique(`pp:${p.id}`, `people[${i}]`);
    const days = Array.isArray(p.days) ? [...new Set(p.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))] : [];
    return [{ id: p.id, name: str(p.name, 80), role: str(p.role, 80), bio: str(p.bio, 600), languages: strs(p.languages, 30, 6), qualifications: str(p.qualifications, 160), image: cleanImage(p.image), services: ids(p.services, 40), days }];
  });
  const hours: OpenHours = (Array.isArray(o.hours) ? o.hours : []).flatMap((h) => (isObj(h) && Number.isInteger(h.day) && (h.day as number) >= 0 && (h.day as number) <= 6 && typeof h.open === "string" && TIME.test(h.open) && typeof h.close === "string" && TIME.test(h.close) && h.open < h.close ? [{ day: h.day as number, open: h.open, close: h.close }] : []));
  const bk = isObj(o.booking) ? o.booking : {};
  const pk = isObj(o.pickup) ? o.pickup : {};
  const sh = isObj(o.shipping) ? o.shipping : {};
  const value: SiteData = {
    v: DATA_VERSION,
    sample: o.sample !== false,
    currency: "INR",
    business: {
      phone: str(b.phone, 30),
      email: str(b.email, 120),
      address: strs(b.address, 120, 4),
      area: str(b.area, 80),
      city: str(b.city, 60),
      directions: str(b.directions, 300),
      parking: str(b.parking, 200),
      access: str(b.access, 200),
      whatsapp: str(b.whatsapp, 30),
    },
    hours,
    collections,
    products,
    services,
    people,
    booking: { slotMinutes: int(bk.slotMinutes, 10, 240, 30), leadHours: int(bk.leadHours, 0, 72, 2), daysAhead: int(bk.daysAhead, 1, 90, 21) },
    pickup: { slotMinutes: int(pk.slotMinutes, 15, 240, 60), leadHours: int(pk.leadHours, 0, 168, 4), daysAhead: int(pk.daysAhead, 1, 60, 14) },
    shipping: {
      methods: (Array.isArray(sh.methods) ? sh.methods : []).flatMap((m) => (isObj(m) && typeof m.id === "string" && ID.test(m.id) && str(m.label, 60) ? [{ id: m.id, label: str(m.label, 60), price: money(m.price) ?? 0, eta: str(m.eta, 60) }] : [])).slice(0, 4),
      freeOver: money(sh.freeOver),
    },
  };
  return { ok: issues.length === 0, value, issues };
}

/** An empty set of business data, for a site whose template carried none. */
export function emptySiteData(): SiteData {
  return checkSiteData({ v: DATA_VERSION, sample: false }).value;
}

// ─── Reading it ────────────────────────────────────────────────────────────────────────────────────────────

/** "₹1,450" — whole rupees when there are no paise. */
export function rupees(paise: number): string {
  const r = paise / 100;
  return `₹${r.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(r) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

export const productById = (data: SiteData, id: string) => data.products.find((p) => p.id === id) ?? null;
export const productBySlug = (data: SiteData, slug: string) => data.products.find((p) => p.slug === slug) ?? null;

/** Products for a section: the ones it names, in its order; else a collection's; else all. Unavailable ones last. */
export function productsFor(data: SiteData, opts: { ids?: string[]; collection?: string; limit?: number }): Product[] {
  let list: Product[];
  if (opts.ids?.length) list = opts.ids.map((id) => productById(data, id)).filter((p): p is Product => !!p);
  else if (opts.collection) list = data.products.filter((p) => p.collections.includes(opts.collection!));
  else list = [...data.products];
  return list.slice(0, opts.limit ?? list.length);
}

/**
 * Delivery for a shop's bag: free over the threshold on the first (standard) method, otherwise the method's price. The
 * checkout shows it and the server charges it (src/lib/sites/site-orders.ts), so both read this one.
 */
export function deliveryFor(data: Pick<SiteData, "shipping">, subtotal: number, methodId?: string): number {
  const methods = data.shipping.methods;
  if (!methods.length) return 0;
  const method = methods.find((m) => m.id === methodId) ?? methods[0]!;
  if (data.shipping.freeOver !== null && subtotal >= data.shipping.freeOver && method === methods[0]) return 0;
  return method.price;
}

/** A product's price with its chosen options. */
export function priceWith(product: Product, choices: Record<string, string | boolean>): number {
  let total = product.price;
  for (const opt of product.options) {
    const chosen = choices[opt.id];
    if (opt.kind === "choice" && typeof chosen === "string") total += opt.values.find((v) => v.id === chosen)?.priceDelta ?? 0;
    if (opt.kind === "toggle" && chosen === true) total += opt.priceDelta;
  }
  return total;
}

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** "9:30 am" from "09:30". */
export function clockText(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
}

/** Opening hours as lines: days with the same hours run together ("Monday – Saturday: 10 am – 7 pm"). */
export function hoursLines(hours: OpenHours): { days: string; time: string }[] {
  const byDay = new Map(hours.map((h) => [h.day, `${clockText(h.open)} – ${clockText(h.close)}`]));
  const order = [1, 2, 3, 4, 5, 6, 0];
  const out: { days: string; time: string }[] = [];
  let i = 0;
  while (i < order.length) {
    const time = byDay.get(order[i]!) ?? "Closed";
    let j = i;
    while (j + 1 < order.length && (byDay.get(order[j + 1]!) ?? "Closed") === time) j += 1;
    const first = DAY_NAMES[order[i]!]!;
    const last = DAY_NAMES[order[j]!]!;
    out.push({ days: i === j ? first : `${first} – ${last}`, time });
    i = j + 1;
  }
  return out;
}

/** India's offset from UTC, in minutes: the business's clock, whatever the visitor's or the server's (India-only for now). */
const IST_MINUTES = 330;

/** The instant `date` ("YYYY-MM-DD") at `minutes` past midnight, in India. */
export function istInstant(date: string, minutes: number): Date {
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, mo - 1, d, 0, minutes) - IST_MINUTES * 60_000);
}

/** "YYYY-MM-DD" for `at`'s day in India. */
export function istDate(at: Date): string {
  const t = new Date(at.getTime() + IST_MINUTES * 60_000);
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
}

/**
 * The times a booking or a pickup can be made on `date` ("YYYY-MM-DD"), from the opening hours, the slot length and the
 * notice needed — counted from `now`, on India's clock. Pure and deterministic, so the visitor's page, the server that
 * takes the order (src/lib/sites/site-orders.ts) and a check all agree.
 */
export function slotsOn(hours: OpenHours, date: string, slotMinutes: number, noticeHours: number, now: Date): string[] {
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const open = hours.find((h) => h.day === new Date(Date.UTC(y, mo - 1, d)).getUTCDay());
  if (!open) return [];
  const [oh, om] = open.open.split(":").map(Number) as [number, number];
  const [ch, cm] = open.close.split(":").map(Number) as [number, number];
  const earliest = now.getTime() + noticeHours * 3_600_000;
  const out: string[] = [];
  for (let t = oh * 60 + om; t + slotMinutes <= ch * 60 + cm; t += slotMinutes) {
    if (istInstant(date, t).getTime() >= earliest) out.push(`${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`);
  }
  return out;
}

/** The next `count` days from `now` ("YYYY-MM-DD", in India). */
export function nextDays(now: Date, count: number): string[] {
  const [y, mo, d] = istDate(now).split("-").map(Number) as [number, number, number];
  return Array.from({ length: count }, (_, i) => {
    const t = new Date(Date.UTC(y, mo - 1, d + i));
    return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
  });
}

/** Whether `time` on `date` is one of the times offered: within the days ahead, on the slot grid, inside the hours. */
export function slotOffered(hours: OpenHours, date: string, time: string, rules: { slotMinutes: number; daysAhead: number }, noticeHours: number, now: Date): boolean {
  return nextDays(now, rules.daysAhead).includes(date) && slotsOn(hours, date, rules.slotMinutes, noticeHours, now).includes(time);
}
