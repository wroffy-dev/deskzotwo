/**
 * check:site-orders — a published website's orders, payments and appointment requests (roadmap Phase 1, 6 Dec 2026;
 * docs/notes/sites-roadmap.md; src/lib/sites/site-orders.ts):
 *
 *   · what the checkout, pickup order and booking journey send is read strictly: not JSON or not an object is nothing;
 *     names trimmed, emails lower-cased, control characters gone; lines without a product or a quantity dropped, a
 *     quantity over the limit kept as over it (so it's refused, not quietly cut); a malformed day, time or key empty;
 *   · contact checks: a ten-digit Indian mobile; a delivery needs an email, a street, a town and a six-digit PIN;
 *   · prices are the server's: options priced as the product page prices them, a missing choice, a sold-out choice, a
 *     sold-out product, an unknown product, too long a message, too many of one thing or too many lines refused;
 *     delivery free over the threshold on the first method only; the longest notice of the bag counts;
 *   · times on India's clock whatever the server's: the days start at India's midnight, a slot is offered only inside
 *     the hours, on the grid, after the notice, within the days ahead; a closed day has none;
 *   · an appointment: the treatment, a person who does it and works that day, a time the page offers;
 *   · products from CRM items: the price with GST, rounded to the paisa; sold out when the item is off, sold out on the
 *     Digital menu or gone; a "was" price kept only while above; unlinked products untouched; a link kept by the data
 *     check only when it is an id;
 *   · Website › Settings' switches: online payment only with orders; the steps an order and a request can take;
 *   · the pieces are wired: the site's host takes the two posts, the routes refuse a site that doesn't take them, a
 *     sample site takes nothing, the migration is idempotent, the models are classified for a reset and an export,
 *     the deposit hook, the WhatsApp messages and the Website menu know them, and a demo never sends anything.
 *
 * Nothing to set up: no database. What runs against one (placing, the customer, the deposit) is tried on the local
 * server.
 *
 *   npm run check:site-orders
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { bookingErrors, mobileOk, ORDER_MAX_LINES, ORDER_MAX_QTY, orderErrors, readBookingBody, readOrderBody } from "../src/lib/sites/order-form";
import { bookingOffered, priceOrder } from "../src/lib/sites/site-orders";
import { itemPaise, withItemPrices } from "../src/lib/sites/item-prices";
import { checkSiteData, deliveryFor, istDate, istInstant, nextDays, priceWith, slotOffered, slotsOn, type SiteData } from "../src/lib/sites/studio/data";
import { cleanTakes } from "../src/lib/sites/offline";
import { bookingMoves, orderMoves } from "../src/lib/sites/order-words";
import { STUDIO_TEMPLATES } from "../src/lib/sites/templates/studio";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (title: string) => console.log(`\n— ${title} —\n`);
const read = (file: string) => readFileSync(path.join(__dirname, "..", file), "utf8");

const dataOf = (vertical: string): SiteData => structuredClone(STUDIO_TEMPLATES.find((t) => t.doc.vertical === vertical)!.data);
const bakery = dataOf("bakery");
const shop = dataOf("store");
const clinic = dataOf("clinic");

// Tuesday 8 December 2026, 9:00 am in India (3:30 am UTC).
const TUE_9AM = new Date("2026-12-08T03:30:00Z");

async function main() {
  section("What a checkout sends is read strictly");
  {
    ok("not JSON is nothing", readOrderBody("nope") === null);
    ok("a list is nothing", readOrderBody("[]") === null);
    ok("null is nothing", readOrderBody("null") === null);
    const b = readOrderBody(
      JSON.stringify({
        kind: "delivery",
        page: "/checkout/",
        section: "checkout",
        name: "  Asha\u0007 Menon ",
        email: " Asha@Example.COM ",
        phone: "98765 43210",
        address: { line1: " 12 Sample Street ", city: "Pune", pin: "411001" },
        lines: [
          {
            product: "truffle-cake",
            qty: 2,
            choices: {
              size: "1kg",
              eggless: true,
              message: "  Happy birthday  ",
              "bad key!": "x",
            },
          },
          { product: "", qty: 1 },
          { product: "croissant", qty: 0 },
          { product: "sourdough", qty: 99 },
        ],
        method: "standard",
        pay: "online",
        updates: true,
        key: "abcdefghijklmnop1234",
        seen: 123400,
        shownMs: 9000,
      }),
    )!;
    ok("names trimmed, control characters gone", b.name === "Asha Menon", b.name);
    ok("email lower-cased and trimmed", b.email === "asha@example.com", b.email);
    ok("page address without its slashes", b.page === "checkout", b.page);
    ok("a line without a product or a quantity is dropped", b.lines.length === 2, b.lines);
    ok(
      "choices with a bad key are dropped, words trimmed",
      JSON.stringify(b.lines[0]!.choices) ===
        JSON.stringify({
          size: "1kg",
          eggless: true,
          message: "Happy birthday",
        }),
      b.lines[0]!.choices,
    );
    ok(`a quantity over ${ORDER_MAX_QTY} is kept over it, to be refused`, b.lines[1]!.qty === ORDER_MAX_QTY + 1, b.lines[1]);
    ok("pay, updates, key and the total shown read", b.pay === "online" && b.updates && b.key === "abcdefghijklmnop1234" && b.seen === 123400);
    const d = readOrderBody(
      JSON.stringify({
        pay: "bitcoin",
        seen: 12.5,
        key: "short",
        date: "2026-13-01",
        time: "25:00",
        website: "http://spam",
        kind: "x",
      }),
    )!;
    ok("unknown pay is the counter's, unknown kind a pickup", d.pay === "counter" && d.kind === "pickup");
    ok("a total that isn't whole paise is -1, never a match", d.seen === -1);
    ok("a short key, a month 13, an hour 25 are empty", d.key === "" && d.date === "" && d.time === "");
    ok("the hidden field is the trap", d.trap === "http://spam");
    const many = readOrderBody(
      JSON.stringify({
        lines: Array.from({ length: 60 }, (_, i) => ({
          product: `p${i}`,
          qty: 1,
        })),
      }),
    )!;
    ok("lines are cut one past the limit, so too many is refused", many.lines.length === ORDER_MAX_LINES + 1, many.lines.length);
    const bk = readBookingBody(
      JSON.stringify({
        service: "checkup",
        person: "ananya",
        date: "2026-12-08",
        time: "11:00",
        name: " Rohan ",
        phone: "90000 00000",
        first: true,
        note: "x".repeat(400),
        key: "abcdefghijklmnop1234",
        shownMs: 5000,
      }),
    )!;
    ok("a booking reads its treatment, person, day and time", bk.service === "checkup" && bk.person === "ananya" && bk.date === "2026-12-08" && bk.time === "11:00" && bk.first);
    ok("a booking's note is cut at 240", bk.note.length === 240, bk.note.length);
    ok("a booking with a bad person id reads it as anyone", readBookingBody(JSON.stringify({ person: "../x" }))!.person === "");
  }

  section("Contact checks");
  {
    ok("a ten-digit mobile", mobileOk("98765 43210") && mobileOk("+91 98765 43210") && mobileOk("9876543210"));
    ok("not one: too short, not starting 6–9, letters", !mobileOk("98765") && !mobileOk("12345 67890") && !mobileOk("98765 4321O"));
    const base = {
      kind: "delivery" as const,
      name: "Asha",
      phone: "98765 43210",
      email: "asha@example.com",
      address: { line1: "12 Street", city: "Pune", pin: "411001" },
    };
    ok("a complete delivery has nothing to fix", Object.keys(orderErrors(base)).length === 0, orderErrors(base));
    const bad = orderErrors({
      ...base,
      email: "",
      address: { line1: "", city: "", pin: "4110" },
    });
    ok("a delivery needs an email, a street, a town and a six-digit PIN", !!bad.email && !!bad.line1 && !!bad.city && !!bad.pin, bad);
    ok("a pickup needs no email, but a wrong one is said", Object.keys(orderErrors({ ...base, kind: "pickup", email: "" })).length === 0 && !!orderErrors({ ...base, kind: "pickup", email: "nope" }).email);
    ok("a booking needs the patient's name and a mobile", !!bookingErrors({ name: "", phone: "1", email: "" }).name && !!bookingErrors({ name: "", phone: "1", email: "" }).phone);
  }

  section("Prices are the server's");
  {
    const line = (product: string, qty: number, choices: Record<string, string | boolean> = {}) => ({ product, qty, choices });
    const cake = priceOrder(bakery, [
      line("truffle-cake", 2, {
        size: "1kg",
        eggless: true,
        message: "Happy birthday",
      }),
    ]);
    const truffle = bakery.products.find((p) => p.id === "truffle-cake")!;
    const unit = priceWith(truffle, { size: "1kg", eggless: true });
    ok("options priced as the product page prices them", cake.ok && cake.lines[0]!.unit === unit && cake.subtotal === unit * 2, cake);
    ok("the summary names the choices and the message", cake.ok && cake.lines[0]!.summary.includes("“Happy birthday”"), cake.ok && cake.lines[0]!.summary);
    ok(
      "the bag's notice is its longest",
      priceOrder(bakery, [line("truffle-cake", 1, { size: "500g" }), line("rasmalai-cake", 1, { size: "500g" }), line("croissant", 1, { pack: "one" })]).ok &&
        (priceOrder(bakery, [line("rasmalai-cake", 1, { size: "500g" }), line("croissant", 1, { pack: "one" })]) as { noticeHours: number }).noticeHours === 48,
    );
    const missing = priceOrder(bakery, [line("truffle-cake", 1)]);
    ok("a missing choice is refused", !missing.ok && /choose size/i.test(missing.message), missing);
    const soldChoice = priceOrder(bakery, [line("cupcakes", 1, { flavour: "biscoff" })]);
    ok("a sold-out choice is refused", !soldChoice.ok && /sold out/.test(soldChoice.message), soldChoice);
    const long = priceOrder(bakery, [line("truffle-cake", 1, { size: "500g", message: "x".repeat(31) })]);
    ok("a message over its length is refused", !long.ok && /at most 30/.test(long.message), long);
    const sold = priceOrder(shop, [line("toner-mist", 1)]);
    ok("a sold-out product is refused", !sold.ok && /sold out/.test(sold.message), sold);
    ok("an unknown product is refused", !priceOrder(shop, [line("nope", 1)]).ok);
    ok(`more than ${ORDER_MAX_QTY} of one thing is refused`, !priceOrder(shop, [line("gel-cleanser", ORDER_MAX_QTY + 1)]).ok);
    ok("an empty bag is refused", !priceOrder(shop, []).ok);
    ok(
      "too many lines are refused",
      !priceOrder(
        shop,
        Array.from({ length: ORDER_MAX_LINES + 1 }, () => line("gel-cleanser", 1)),
      ).ok,
    );
    ok(
      "a toggle not ticked adds nothing",
      (
        priceOrder(bakery, [line("sourdough", 1, { sliced: false })]) as {
          subtotal: number;
        }
      ).subtotal === 28000,
    );
    ok("delivery: free over the threshold on the first method", deliveryFor(shop, 150000, "standard") === 0 && deliveryFor(shop, 149999, "standard") === 8000);
    ok("delivery: express is never free; an unknown method is the first", deliveryFor(shop, 999999, "express") === 18000 && deliveryFor(shop, 100, "nope") === 8000);
    ok("delivery: none for a site with no methods", deliveryFor(bakery, 100, "x") === 0);
  }

  section("Times on India's clock");
  {
    ok("the instant of 1 pm in India", istInstant("2026-12-08", 13 * 60).toISOString() === "2026-12-08T07:30:00.000Z");
    ok("India's day just after its midnight", istDate(new Date("2026-12-07T19:00:00Z")) === "2026-12-08" && nextDays(new Date("2026-12-07T19:00:00Z"), 3)[0] === "2026-12-08");
    ok("India's day just before its midnight", istDate(new Date("2026-12-07T18:29:00Z")) === "2026-12-07");
    const tue = slotsOn(bakery.hours, "2026-12-08", 60, 4, TUE_9AM);
    ok("with 4 hours' notice at 9 am the first pickup is 1 pm", tue[0] === "13:00", tue);
    ok("the last starts an hour before closing", tue.at(-1) === "20:00", tue);
    ok("a closed day has none (Monday)", slotsOn(bakery.hours, "2026-12-14", 60, 4, TUE_9AM).length === 0);
    ok("a day's notice moves the first pickup to tomorrow", slotsOn(bakery.hours, "2026-12-08", 60, 24, TUE_9AM).length === 0 && slotsOn(bakery.hours, "2026-12-09", 60, 24, TUE_9AM)[0] === "09:00");
    ok("offered: 1 pm today", slotOffered(bakery.hours, "2026-12-08", "13:00", bakery.pickup, 4, TUE_9AM));
    ok(
      "not offered: too soon, off the grid, after closing, past the days ahead",
      !slotOffered(bakery.hours, "2026-12-08", "12:00", bakery.pickup, 4, TUE_9AM) &&
        !slotOffered(bakery.hours, "2026-12-09", "13:30", bakery.pickup, 4, TUE_9AM) &&
        !slotOffered(bakery.hours, "2026-12-09", "21:00", bakery.pickup, 4, TUE_9AM) &&
        !slotOffered(bakery.hours, "2026-12-30", "13:00", bakery.pickup, 4, TUE_9AM),
    );
    ok(
      "the same answer whatever the server's zone",
      (() => {
        const before = process.env.TZ;
        process.env.TZ = "America/Los_Angeles";
        const there = slotsOn(bakery.hours, "2026-12-08", 60, 4, TUE_9AM).join();
        process.env.TZ = before;
        return there === tue.join();
      })(),
    );
  }

  section("An appointment request");
  {
    const okReq = bookingOffered(
      clinic,
      {
        service: "checkup",
        person: "ananya",
        date: "2026-12-08",
        time: "11:00",
      },
      TUE_9AM,
    );
    ok("a treatment, a person who does it, a day they work, a time offered", okReq.ok && okReq.startsAt.toISOString() === "2026-12-08T05:30:00.000Z", okReq);
    ok("anyone available", bookingOffered(clinic, { service: "checkup", person: "", date: "2026-12-08", time: "11:00" }, TUE_9AM).ok);
    ok("an unknown treatment is refused", !bookingOffered(clinic, { service: "nope", person: "", date: "2026-12-08", time: "11:00" }, TUE_9AM).ok);
    ok(
      "a person who doesn't do it is refused",
      !bookingOffered(
        clinic,
        {
          service: "aligners",
          person: "ananya",
          date: "2026-12-08",
          time: "11:00",
        },
        TUE_9AM,
      ).ok,
    );
    const monday = bookingOffered(
      clinic,
      {
        service: "aligners",
        person: "vikram",
        date: "2026-12-14",
        time: "11:00",
      },
      TUE_9AM,
    );
    ok("a day they don't work is refused", !monday.ok && /day/.test(monday.message), monday);
    ok("too soon is refused (2 hours' notice at 9 am)", !bookingOffered(clinic, { service: "checkup", person: "", date: "2026-12-08", time: "10:30" }, TUE_9AM).ok);
    ok(
      "the last slot ends at closing",
      bookingOffered(clinic, { service: "checkup", person: "", date: "2026-12-08", time: "19:00" }, TUE_9AM).ok &&
        !bookingOffered(clinic, { service: "checkup", person: "", date: "2026-12-08", time: "19:30" }, TUE_9AM).ok,
    );
  }

  section("Products from CRM items");
  await (async () => {
    ok("the price with GST", itemPaise(1000, 18) === 118000 && itemPaise(500, null) === 50000 && itemPaise(500, 0) === 50000);
    ok("rounded to the paisa", itemPaise(99.99, 5) === 10499, itemPaise(99.99, 5));
    const data = structuredClone(shop);
    data.products[0]!.itemId = "item0000a";
    data.products[0]!.compareAt = 200000;
    data.products[2]!.itemId = "item0000b";
    data.products[2]!.compareAt = 100;
    data.products[4]!.itemId = "item0000c";
    data.products[5]!.itemId = "gone00000";
    const rows = [
      {
        id: "item0000a",
        itemSeq: 1,
        name: "Gel cleanser",
        sellingPrice: 1000,
        taxRatePercent: 18,
        active: true,
        digitalMenuItem: null,
      },
      {
        id: "item0000b",
        itemSeq: 2,
        name: "Serum",
        sellingPrice: 1500,
        taxRatePercent: 12,
        active: false,
        digitalMenuItem: null,
      },
      {
        id: "item0000c",
        itemSeq: 3,
        name: "Oil",
        sellingPrice: 1600,
        taxRatePercent: null,
        active: true,
        digitalMenuItem: { soldOut: true },
      },
    ];
    let asked = 0;
    const client = {
      item: { findMany: async () => ((asked += 1), rows) },
    } as unknown as Parameters<typeof withItemPrices>[0];
    const priced = await withItemPrices(client, data);
    const [a, , b, , c, gone] = priced.products;
    ok("a linked product takes the item's price with GST", a!.price === 118000 && a!.available, a);
    ok("a 'was' price stays while above it", a!.compareAt === 200000);
    ok("…and goes when it isn't", b!.compareAt === null, b!.compareAt);
    ok("an item switched off makes it sold out", b!.price === 168000 && !b!.available, b);
    ok("sold out on the Digital menu makes it sold out", !c!.available && c!.price === 160000, c);
    ok("an item gone makes it sold out", !gone!.available);
    ok("unlinked products are untouched", JSON.stringify(priced.products[1]) === JSON.stringify(shop.products[1]) && JSON.stringify(priced.products[3]) === JSON.stringify(shop.products[3]));
    ok("one query for all of them", asked === 1, asked);
    const none = await withItemPrices(client, shop);
    ok("none linked: the same data, nothing asked", none === shop && asked === 1);
    const raw = structuredClone(bakery) as unknown as {
      products: Record<string, unknown>[];
    };
    raw.products[0]!.itemId = "clx123abc456";
    raw.products[1]!.itemId = "../etc/passwd";
    const cleaned = checkSiteData(raw).value;
    ok("the data check keeps a link that is an id", cleaned.products[0]!.itemId === "clx123abc456");
    ok("…and drops one that isn't", !("itemId" in cleaned.products[1]!));
    ok("…and adds none where there was none", !("itemId" in cleaned.products[2]!));
  })();

  section("Website › Settings and the steps");
  {
    ok("online payment only with orders", JSON.stringify(cleanTakes({ onlinePay: true, bookings: true })) === JSON.stringify({ orders: false, bookings: true, onlinePay: false }));
    ok("all on", JSON.stringify(cleanTakes({ orders: true, onlinePay: true, bookings: true })) === JSON.stringify({ orders: true, bookings: true, onlinePay: true }));
    ok("anything else takes nothing", JSON.stringify(cleanTakes("yes")) === JSON.stringify({ orders: false, bookings: false, onlinePay: false }));
    ok("a new order is confirmed or cancelled", orderMoves("new", "pickup").join() === "confirmed,cancelled");
    ok("ready is for an order to collect", orderMoves("confirmed", "pickup").includes("ready") && !orderMoves("confirmed", "delivery").includes("ready"));
    ok("a completed or cancelled order goes nowhere", orderMoves("completed", "pickup").length === 0 && orderMoves("cancelled", "delivery").length === 0 && orderMoves("weird", "pickup").length === 0);
    ok(
      "a request is confirmed or declined; a confirmed one cancelled",
      bookingMoves("requested").join() === "confirmed,declined" && bookingMoves("confirmed").join() === "cancelled" && bookingMoves("declined").length === 0,
    );
  }

  section("Wired");
  {
    const proxy = read("src/proxy.ts");
    ok("the site's host takes the two posts", proxy.includes("pathname === ORDER_PATH") && proxy.includes("pathname === BOOKING_PATH"));
    const orderRoute = read("src/app/site-public/[slug]/order.json/route.ts");
    const bookingRoute = read("src/app/site-public/[slug]/booking.json/route.ts");
    ok("the order route refuses a site that takes no orders, or is offline", orderRoute.includes("!site.takes.orders") && orderRoute.includes("site.offline"));
    ok("the booking route refuses a site that takes no requests, or is offline", bookingRoute.includes("!site.takes.bookings") && bookingRoute.includes("site.offline"));
    ok(
      "both check the Origin, the type, the size and the section",
      [orderRoute, bookingRoute].every((r) => r.includes("origin !== site.origin") && r.includes("application/json") && r.includes("readBytesWithin") && r.includes("!s.hidden")),
    );
    const live = read("src/lib/sites/live-site.ts");
    ok("a site with its design's sample details takes nothing", live.includes("studio.data.sample ? TAKES_NOTHING"));
    ok("the live site prices linked products from their items", live.includes("withItemPrices(db, studio.data)"));
    const sql = read("prisma/migrations/20261236600000_site_orders/migration.sql");
    const statements = sql
      .split(";")
      .map((s) =>
        s
          .split(/\r?\n/)
          .filter((l) => !l.trim().startsWith("--"))
          .join(" ")
          .trim(),
      )
      .filter(Boolean);
    ok(
      "the migration is idempotent",
      statements.length === 12 && statements.every((s) => /IF NOT EXISTS/.test(s)),
      statements.filter((s) => !/IF NOT EXISTS/.test(s)),
    );
    ok("a server not migrated yet never asks for the new column", read("src/lib/tenancy/clients.ts").includes("site: { offline: true, featuresOff: true, takes: true }"));
    const admin = read("src/lib/sites/site-orders-admin.ts");
    ok("…and its lists are empty, not broken, until the tables come", (admin.match(/await unlessNotMigrated\(/g) ?? []).length === 2);
    const reset = read("src/lib/reset-classes.ts");
    const entities = read("src/lib/portability/entities.ts");
    ok("the models are records for a reset", reset.includes('"SiteOrder", "SiteBooking"'));
    ok("…and classified for an export", entities.includes("SiteOrder: {") && entities.includes("SiteBooking: {"));
    ok("the action file is the Website module's", read("src/lib/module-actions.ts").includes('"site-orders.ts": ["site"]'));
    ok("a paid deposit marks its order paid", read("src/lib/deposits/hooks.ts").includes("site_order:"));
    const catalogue = read("src/lib/whatsapp-uses/catalogue.ts");
    ok(
      "the WhatsApp messages show where the Website module is",
      catalogue.includes('modules: ["menu_ordering", "counter_sale", "site"]') && catalogue.includes('modules: ["reservations", "service_bookings", "rooms", "site"]'),
    );
    const nav = read("src/lib/navigation.ts");
    const modules = read("src/lib/modules.ts");
    ok(
      "Orders and Bookings are in the Website menu, for site.publish",
      nav.includes('"/site/orders", "/site/bookings"') &&
        modules.includes('{ href: "/site/orders", label: "Orders", icon: ShoppingCart, permission: "site.publish" }') &&
        modules.includes('{ href: "/site/bookings", label: "Bookings", icon: CalendarCheck, permission: "site.publish" }'),
    );
    for (const file of ["checkout.tsx", "pickup.tsx", "booking.tsx"]) {
      const src = read(`src/components/sites/studio/demo/${file}`);
      ok(`${file}: only a published site that takes it sends anything`, src.includes("if (takes) return void send();") && /const takes = demo\.mode === "live" && demo\.takes\.(orders|bookings);/.test(src));
    }
    ok("the browser sends products and choices, never a price", read("src/components/sites/studio/demo/checkout.tsx").replace(/\s+/g, "").includes("lines:demo.lines.map((l)=>({product:l.productId,qty:l.qty,choices:l.choices,})),"));
    const place = read("src/components/sites/studio/demo/place.ts");
    ok("the new prices come back to the bag, and the time taken is sent", place.includes("units: r.units as number[]") && place.includes("shownMs: Date.now() - shownAt"));
    const store = read("src/components/sites/studio/demo/store.tsx");
    ok("a demo takes nothing, whatever it's given", store.includes('takes: mode === "live" && takes ? takes : TAKES_NOTHING'));
  }
}

main().then(
  () => {
    console.log(`\n${passes} passed, ${failures} failed.`);
    process.exit(failures ? 1 : 0);
  },
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
