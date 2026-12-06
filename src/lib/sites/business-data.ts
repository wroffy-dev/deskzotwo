import type { Collection, Person, Product, Service, SiteData } from "@/lib/sites/studio/data";
import type { Vertical } from "@/lib/sites/studio/schema";

/**
 * Website › Business details (src/app/(dashboard)/site/business): the rules behind the screen where a business enters
 * what its version-2 website shows from its own data (src/lib/sites/studio/data.ts): products or bakes and their
 * prices, services, the team, contact details and hours, and how booking, pickup or delivery works. Pure and
 * client-safe, so the screen and the checks (scripts/check-site-business.ts) agree.
 */

export type BusinessTab = "products" | "categories" | "services" | "team" | "contact" | "ordering";

/** The sections that show each part of the data: a page using one needs its tab, whatever the design was made for. */
const SHOWS_PRODUCTS = ["productGrid", "collectionTiles", "productDetail", "routine", "checkout", "menu", "pickupOrder"];
const SHOWS_SERVICES = ["services", "bookingFlow"];
const SHOWS_TEAM = ["team", "bookingFlow"];

/**
 * The tabs a website needs, from its kind (the design's `vertical`), the sections its pages use (`sections`: their
 * types) and what its data already holds: a shop and a bakery sell products, a clinic offers services and has a team,
 * and any website can add a Team or a Products section in the editor. Contact and hours come with every website.
 */
export function businessTabs(vertical: Vertical, data: Pick<SiteData, "products" | "services" | "people" | "collections">, sections: readonly string[] = []): { key: BusinessTab; label: string }[] {
  const uses = (types: string[]) => types.some((t) => sections.includes(t));
  const sells = vertical === "store" || vertical === "bakery" || data.products.length > 0 || uses(SHOWS_PRODUCTS);
  const offers = vertical === "clinic" || data.services.length > 0 || uses(SHOWS_SERVICES);
  const team = vertical === "clinic" || data.people.length > 0 || uses(SHOWS_TEAM);
  return [
    ...(sells ? [{ key: "products" as const, label: vertical === "bakery" ? "Menu" : "Products" }, { key: "categories" as const, label: "Categories" }] : []),
    ...(offers ? [{ key: "services" as const, label: "Services" }] : []),
    ...(team ? [{ key: "team" as const, label: "Team" }] : []),
    { key: "contact", label: "Contact and hours" },
    { key: "ordering", label: vertical === "clinic" ? "Appointments" : vertical === "bakery" ? "Pickup" : "Delivery" },
  ];
}

/**
 * Who may change the business data. It is saved apart from the pages and has no draft: a price changed here is the
 * published website's price at once. So `site.edit`, which only ever changes what visitors don't see yet, may change it
 * while the website isn't published; once it is, it takes `site.publish`, like anything else that changes the live site.
 */
export function mayChangeData(p: { edit: boolean; publish: boolean; published: boolean }): boolean {
  return p.publish || (p.edit && !p.published);
}

/** The ids the data takes (src/lib/sites/studio/data.ts `ID`): lower case letters, digits and hyphens, up to 40. */
export const DATA_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** A product's web address after its page's own ("/products/<slug>"). */
export const PRODUCT_SLUG = /^[a-z0-9-]{1,60}$/;

/** "Chocolate truffle cake (1 kg)" → "chocolate-truffle-cake-1-kg": letters and digits, joined by single hyphens. */
export function slugify(text: string, max = 60): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/, "");
}

/** A name's slug that isn't taken yet: "lemon-tart", then "lemon-tart-2"… `fallback` when the name has no letters. */
export function uniqueSlug(name: string, taken: Iterable<string>, fallback: string, max = 60): string {
  const used = new Set(taken);
  const base = slugify(name, max - 3) || fallback;
  if (!used.has(base)) return base;
  for (let n = 2; ; n += 1) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** A new item's id, kept for good: what the pages point at, so it never follows a rename. */
export function newDataId(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  for (;;) {
    const id = `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
    if (DATA_ID.test(id) && !used.has(id)) return id;
  }
}

/** The most a price may be: ₹10,00,000 (src/lib/sites/studio/data.ts `money`). */
export const MONEY_MAX_PAISE = 100_000_000;

/**
 * Rupees as typed ("1,450", "₹ 1450.50", "99.5") to paise. Empty: null. Anything else (letters, three decimals, a minus,
 * more than ₹10 lakh): undefined, for the field to say so.
 */
export function paiseFrom(text: string): number | null | undefined {
  const t = text.replace(/[₹,\s]/g, "").replace(/^rs\.?/i, "");
  if (!t) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return undefined;
  const [whole, frac = ""] = t.split(".") as [string, string?];
  const paise = Number(whole) * 100 + Number((frac + "00").slice(0, 2));
  return Number.isSafeInteger(paise) && paise <= MONEY_MAX_PAISE ? paise : undefined;
}

/** Paise as a field shows them: "1450", "1450.50"; empty for none. */
export function rupeesText(paise: number | null): string {
  if (paise === null) return "";
  const whole = Math.floor(paise / 100);
  const rest = paise % 100;
  return rest ? `${whole}.${String(rest).padStart(2, "0")}` : String(whole);
}

export function blankProduct(id: string, slug: string): Product {
  return { id, slug, name: "", tagline: "", description: [], collections: [], price: 0, compareAt: null, image: { art: "studio.placeholder", alt: "" }, gallery: [], options: [], available: true, size: "", details: [], noticeHours: 0, badge: "" };
}

export function blankService(id: string, category: string): Service {
  return { id, name: "", summary: "", category: category || "General", durationMin: 30, priceFrom: null };
}

export function blankPerson(id: string): Person {
  return { id, name: "", role: "", bio: "", languages: [], qualifications: "", image: null, services: [], days: [1, 2, 3, 4, 5] };
}

export function blankCollection(id: string): Collection {
  return { id, name: "", blurb: "" };
}

/** Paragraphs as typed in one box (a blank line between them) and back. */
export const paragraphsFrom = (text: string) => text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
export const paragraphsText = (paras: string[]) => paras.join("\n\n");

/**
 * What would stop the data saving, in words, before it is sent: the names and prices `checkSiteData` needs, web
 * addresses that are taken or malformed, and opening hours that close before they open. Empty when it may be saved.
 */
export function dataProblems(data: SiteData): { tab: BusinessTab; text: string }[] {
  const out: { tab: BusinessTab; text: string }[] = [];
  const slugs = new Map<string, number>();
  data.products.forEach((p) => slugs.set(p.slug, (slugs.get(p.slug) ?? 0) + 1));
  data.products.forEach((p, i) => {
    const name = p.name.trim() || `Product ${i + 1}`;
    if (!p.name.trim()) out.push({ tab: "products", text: `Product ${i + 1} needs a name.` });
    if (!PRODUCT_SLUG.test(p.slug)) out.push({ tab: "products", text: `${name}: its web address may have only lower-case letters, digits and hyphens.` });
    else if ((slugs.get(p.slug) ?? 0) > 1) out.push({ tab: "products", text: `${name}: another product has the same web address.` });
    // A website showing "₹0" has lost a price, not made something free.
    if (p.price <= 0) out.push({ tab: "products", text: `${name} needs a price.` });
    else if (p.compareAt !== null && p.compareAt <= p.price) out.push({ tab: "products", text: `${name}: the earlier price must be more than the price.` });
    p.options.forEach((o) => {
      if (!o.name.trim()) out.push({ tab: "products", text: `${name}: an option needs a name.` });
      if (o.kind === "choice" && !o.values.some((v) => v.label.trim())) out.push({ tab: "products", text: `${name}: "${o.name || "an option"}" needs at least one choice.` });
    });
  });
  // What the data keeps (src/lib/sites/studio/data.ts `checkSiteData`): past it, the last would be dropped unsaid.
  if (data.products.length > 200) out.push({ tab: "products", text: `A website holds up to 200 products; this has ${data.products.length}.` });
  if (data.services.length > 100) out.push({ tab: "services", text: `A website holds up to 100 services; this has ${data.services.length}.` });
  if (data.people.length > 50) out.push({ tab: "team", text: `A website holds up to 50 people on the team; this has ${data.people.length}.` });
  data.collections.forEach((c, i) => !c.name.trim() && out.push({ tab: "categories", text: `Category ${i + 1} needs a name.` }));
  data.services.forEach((s, i) => !s.name.trim() && out.push({ tab: "services", text: `Service ${i + 1} needs a name.` }));
  data.people.forEach((p, i) => !p.name.trim() && out.push({ tab: "team", text: `Person ${i + 1} on the team needs a name.` }));
  data.hours.forEach((h) => {
    if (h.open >= h.close) out.push({ tab: "contact", text: `${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][h.day]}: closing time must be after opening time.` });
  });
  data.shipping.methods.forEach((m, i) => !m.label.trim() && out.push({ tab: "ordering", text: `Delivery option ${i + 1} needs a name.` }));
  return out;
}

/** Takes an id out of everything that points at it, when a category or a service is deleted. */
export function withoutCollection(data: SiteData, id: string): SiteData {
  return { ...data, collections: data.collections.filter((c) => c.id !== id), products: data.products.map((p) => (p.collections.includes(id) ? { ...p, collections: p.collections.filter((c) => c !== id) } : p)) };
}

export function withoutService(data: SiteData, id: string): SiteData {
  return { ...data, services: data.services.filter((s) => s.id !== id), people: data.people.map((p) => (p.services.includes(id) ? { ...p, services: p.services.filter((s) => s !== id) } : p)) };
}
