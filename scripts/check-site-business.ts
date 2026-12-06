/**
 * check:site-business — Website › Business details (src/app/(dashboard)/site/business, src/lib/sites/business-data.ts):
 * the rules behind the screen where a business changes what its version-2 website shows from its own data.
 *
 *   A. Pure: rupees as typed to paise and back, web addresses made from names and kept unique, the tabs each kind of
 *      website gets, who may change data that has no draft, and what stops a save, in words, before it is sent.
 *   B. Each design's sample data: no problems, its tabs, and a round trip through `checkSiteData` that loses nothing —
 *      so what the screen sends is what the server keeps. With a product, a service and a person added as the screen
 *      adds them, and a category and a service deleted as it deletes them.
 *   C. The wiring, read as source: the save takes `site.publish` once the website is published, the first save makes the
 *      data's row, the route and the menu entry exist, and the action file is classified.
 *
 * No database, no network.
 *
 *   npx tsx scripts/check-site-business.ts
 */
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import {
  blankPerson,
  blankProduct,
  blankService,
  businessTabs,
  dataProblems,
  mayChangeData,
  newDataId,
  paiseFrom,
  rupeesText,
  slugify,
  uniqueSlug,
  withoutCollection,
  withoutService,
  DATA_ID,
} from "@/lib/sites/business-data";
import { checkSiteData, type SiteData } from "@/lib/sites/studio/data";
import { ATELIER_SKINCARE } from "@/lib/sites/templates/atelier-skincare";
import { CLARITY_DENTAL } from "@/lib/sites/templates/clarity-dental";
import { HEARTH_BAKERY } from "@/lib/sites/templates/hearth-bakery";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${!pass && detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const read = (p: string) => readFileSync(path.join(process.cwd(), p), "utf8");
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

console.log("\nA. The rules");
{
  const cases: [string, number | null | undefined][] = [
    ["", null],
    ["  ", null],
    ["1450", 145000],
    ["1,450", 145000],
    ["₹ 1,450.5", 145050],
    ["1450.50", 145050],
    ["Rs. 99", 9900],
    ["0", 0],
    ["14.505", undefined],
    ["-5", undefined],
    ["12a", undefined],
    ["14.5.0", undefined],
    ["1000000", 100000000],
    ["1000000.01", undefined],
  ];
  const wrong = cases.filter(([t, want]) => paiseFrom(t) !== want).map(([t, want]) => ({ t, want, got: paiseFrom(t) }));
  ok("rupees as typed read as paise, and anything else as not a price", wrong.length === 0, wrong);
  ok("paise show as rupees, with paise only when there are some", rupeesText(145000) === "1450" && rupeesText(145050) === "1450.50" && rupeesText(5) === "0.05" && rupeesText(null) === "");
  ok("what a field shows reads back as the same price", [0, 1, 99, 100, 145050, 100000000].every((p) => paiseFrom(rupeesText(p)) === p));

  ok("a name makes a web address", slugify("Chocolate Truffle Cake (1 kg)") === "chocolate-truffle-cake-1-kg" && slugify("Crème brûlée & tea") === "creme-brulee-and-tea" && slugify("!!!") === "");
  ok("a web address taken gets a number, and a name with no letters the fallback", uniqueSlug("Lemon tart", ["lemon-tart", "lemon-tart-2"], "x") === "lemon-tart-3" && uniqueSlug("—", [], "bake-ab12") === "bake-ab12");
  ok("a long name's address fits, with room for a number", uniqueSlug("a".repeat(100), [], "x").length <= 57);
  const ids = new Set<string>();
  for (let i = 0; i < 200; i += 1) ids.add(newDataId("bake", ids));
  ok("new ids are the data's kind of id, and never one taken", ids.size === 200 && [...ids].every((id) => DATA_ID.test(id)));

  const t = (v: Parameters<typeof businessTabs>[0], d: Partial<SiteData> = {}, sections: string[] = []) => businessTabs(v, { products: [], services: [], people: [], collections: [], ...d }, sections).map((x) => x.key).join(",");
  ok("a shop gets products, categories, contact and delivery", t("store") === "products,categories,contact,ordering" && businessTabs("store", { products: [], services: [], people: [], collections: [] }).at(-1)?.label === "Delivery");
  ok("a bakery calls its products the menu, and its ordering pickup", t("bakery") === "products,categories,contact,ordering" && businessTabs("bakery", { products: [], services: [], people: [], collections: [] })[0]?.label === "Menu" && businessTabs("bakery", { products: [], services: [], people: [], collections: [] }).at(-1)?.label === "Pickup");
  ok("a clinic gets services, team, contact and appointments", t("clinic") === "services,team,contact,ordering" && businessTabs("clinic", { products: [], services: [], people: [], collections: [] }).at(-1)?.label === "Appointments");
  ok("a section a website's pages use brings its tab, whatever the design was made for", t("store", {}, ["team"]).includes("team") && t("bakery", {}, ["services"]).includes("services") && t("clinic", {}, ["menu"]).startsWith("products,categories"));
  ok("data a website already holds keeps its tab", t("clinic", { products: [blankProduct("p-1", "p-1")] }).startsWith("products,categories,services"));

  ok("before publishing, editing the website may change its data", mayChangeData({ edit: true, publish: false, published: false }));
  ok("once published, only publishing may, as it has no draft", !mayChangeData({ edit: true, publish: false, published: true }) && mayChangeData({ edit: false, publish: true, published: true }));
  ok("with neither, nobody may", !mayChangeData({ edit: false, publish: false, published: false }));
}

console.log("\nB. Each design's sample data");
for (const design of [ATELIER_SKINCARE, HEARTH_BAKERY, CLARITY_DENTAL]) {
  const data = design.data as SiteData;
  const checked = checkSiteData(clone(data));
  ok(`${design.key}: its sample data is clean, with nothing to fix`, checked.issues.length === 0 && dataProblems(checked.value).length === 0, { issues: checked.issues, problems: dataProblems(checked.value) });
  ok(`${design.key}: a round trip changes nothing`, JSON.stringify(checkSiteData(clone(checked.value)).value) === JSON.stringify(checked.value));
  ok(`${design.key}: it has its tabs`, businessTabs(design.doc.vertical, checked.value).every((tab) => tab.key !== "products" || checked.value.products.length > 0 || design.doc.vertical !== "clinic"));

  // As the screen adds: a product with a name and a price, its address from its name; a service; a person.
  const next = clone(checked.value);
  const pid = newDataId("product", next.products.map((p) => p.id));
  next.products.push({ ...blankProduct(pid, uniqueSlug("Rose & saffron tea cake", next.products.map((p) => p.slug), pid)), name: "Rose & saffron tea cake", price: paiseFrom("1,250.50")!, compareAt: paiseFrom("1400")!, options: [{ id: "size", name: "Size", kind: "choice", values: [{ id: "half", label: "Half kg", priceDelta: 0, available: true }, { id: "one", label: "1 kg", priceDelta: 60000, available: true }] }] });
  const sid = newDataId("service", next.services.map((s) => s.id));
  next.services.push({ ...blankService(sid, "General"), name: "Consultation", priceFrom: 50000 });
  const mid = newDataId("person", next.people.map((p) => p.id));
  next.people.push({ ...blankPerson(mid), name: "Dr Asha Rao", services: [sid] });
  next.sample = false;
  ok(`${design.key}: added as the screen adds them, nothing to fix`, dataProblems(next).length === 0, dataProblems(next));
  const back = checkSiteData(clone(next));
  const kept = back.value.products.find((p) => p.id === pid);
  ok(
    `${design.key}: and the server keeps them as sent`,
    back.issues.length === 0 && kept?.slug === "rose-and-saffron-tea-cake" && kept.price === 125050 && kept.compareAt === 140000 && kept.options.length === 1 && back.value.services.some((s) => s.id === sid) && back.value.people.find((p) => p.id === mid)?.services[0] === sid && back.value.sample === false,
    back.issues,
  );

  const gone = withoutService(next, sid);
  ok(`${design.key}: a service deleted leaves nobody pointing at it`, !gone.services.some((s) => s.id === sid) && gone.people.every((p) => !p.services.includes(sid)));
  const cat = next.collections[0];
  if (cat) {
    const without = withoutCollection(next, cat.id);
    ok(`${design.key}: a category deleted leaves no product in it`, without.products.every((p) => !p.collections.includes(cat.id)));
  }
}

{
  const d = clone(HEARTH_BAKERY.data as SiteData);
  d.products[0]!.name = " ";
  d.products[1]!.slug = d.products[2]!.slug;
  d.products[3]!.compareAt = d.products[3]!.price;
  d.products.push({ ...blankProduct("bad-1", "Not An Address"), name: "Odd", price: 10000 });
  d.products.push({ ...blankProduct("bad-2", "free"), name: "Free" });
  const withChoice = d.products.find((p) => p.options.some((o) => o.kind === "choice"))!;
  const choice = withChoice.options.find((o) => o.kind === "choice")!;
  if (choice.kind === "choice") choice.values = choice.values.map((v) => ({ ...v, label: "" }));
  d.collections.push({ id: "c-x", name: "", blurb: "" });
  d.hours = [{ day: 1, open: "18:00", close: "09:00" }];
  d.shipping.methods.push({ id: "m-x", label: "", price: 0, eta: "" });
  const found = dataProblems(d);
  const has = (tab: string, words: string) => found.some((p) => p.tab === tab && p.text.includes(words));
  ok(
    "what stops a save is said in words, on the tab it's on",
    has("products", "needs a name") && has("products", "same web address") && has("products", "earlier price must be more") && has("products", "lower-case letters") && has("products", "at least one choice") && has("products", "Free needs a price") && has("categories", "Category") && has("contact", "Monday: closing time") && has("ordering", "Delivery option"),
    found,
  );
}

console.log("\nC. The wiring");
{
  const action = read("src/actions/site-studio.ts");
  const save = action.slice(action.indexOf("export async function saveStudioData"), action.indexOf("export type StartCheck"));
  ok("the save asks who may change data once the website is published", save.includes("mayChangeData({ edit, publish, published: !!site.liveRevisionId })") && save.includes('person("either")'));
  ok("and it records who changed it", save.includes("recordAudit("));
  const store = read("src/lib/sites/studio/store.ts");
  ok("the first save makes the data's row", /if \(expectedVersion === 0\) \{\s*const made = await client\.siteData\s*\.create\(/.test(store));
  ok("the route is there", existsSync(path.join(process.cwd(), "src/app/(dashboard)/site/business/page.tsx")));
  ok("the Website menu has it, for whoever edits or publishes", read("src/lib/modules.ts").includes('{ href: "/site/business", label: "Business details", icon: Store, permission: ["site.edit", "site.publish"] }') && read("src/lib/navigation.ts").includes('"/site/business"'));
  ok("the action file is classified", /"site-studio\.ts":\s*\["site"\]/.test(read("src/lib/module-actions.ts")));
  const shell = read("src/components/sites/admin/business/business-details.tsx");
  ok("the screen warns before leaving with changes, and before saving to a live website", shell.includes("useUnsavedGuard(dirty)") && shell.includes("saving changes what visitors see at once"));
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
