/**
 * Custom fields that belong to some brands only (owner, 29 Nov 2026 — "Tenant ID" on Microsoft orders, "Contract number"
 * on Autodesk's; src/lib/custom-fields/rules.ts `forBrand`).
 *
 *   1. The rule: a field with no brands is for every record; one with brands only for a product (or an order's product)
 *      of one of them, never for a product with no brand.
 *   2. Saving: another brand's field is never asked for or required, and what it holds is kept as it is; its own brand's
 *      is asked for, required, and taken.
 *   3. Showing: the record page and its form leave another brand's field out.
 *   4. Every writer and reader passes the brand: order create, order and product pages, the order and product forms,
 *      the product import, the settings screen.
 *
 * On the local database, every row named ZZPROBE_CFBRAND, removed in a finally.
 *
 *   npm run check:custom-field-brands
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { directClient } from "../src/lib/tenancy/direct-client";

const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

const db = directClient();
const TAG = "ZZPROBE_CFBRAND";
const KEY = "zzprobe_cfbrand_tenant";

let failures = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (!pass) failures += 1;
};

async function cleanup() {
  await db.customFieldDefinition.deleteMany({ where: { key: KEY } });
  await db.brand.deleteMany({ where: { name: { startsWith: TAG } } });
}

async function main() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const rules = require("../src/lib/custom-fields/rules") as typeof import("../src/lib/custom-fields/rules");
  const server = require("../src/lib/custom-fields/server") as typeof import("../src/lib/custom-fields/server");
  /* eslint-enable @typescript-eslint/no-require-imports */

  console.log("\n1. The rule");
  ok("no brands: every record, a product with no brand too", rules.forBrand({ brandIds: [] }, "b1") && rules.forBrand({}, null));
  ok("its brands: only a product of one of them", rules.forBrand({ brandIds: ["b1", "b2"] }, "b2") && !rules.forBrand({ brandIds: ["b1"] }, "b3"));
  ok("  never a product with no brand", !rules.forBrand({ brandIds: ["b1"] }, null));
  ok("the keys another brand's record doesn't have", rules.offBrandKeys([{ key: "a", brandIds: ["b1"] }, { key: "b" }, { key: "c", brandIds: ["b2"] }], "b1").join() === "c");
  ok("only products and orders are scoped by brand", rules.BRAND_SCOPED_ENTITIES.join() === "ORDER,ITEM");

  await cleanup();
  try {
    const admin = await db.user.findFirstOrThrow({ where: { active: true, role: "ADMIN" }, select: { id: true } });
    const [microsoft, autodesk] = await Promise.all([db.brand.create({ data: { name: `${TAG} Microsoft` } }), db.brand.create({ data: { name: `${TAG} Autodesk` } })]);
    const def = await db.customFieldDefinition.create({ data: { entity: "ORDER", key: KEY, label: "Zzprobe tenant ID", type: "TEXT", required: true, sortOrder: 990 } });
    await db.customFieldBrandScope.create({ data: { definitionId: def.id, brandIds: [microsoft.id] } });

    const read = (await server.definitionsFor("ORDER")).find((d) => d.key === KEY);
    ok("the field is read with its brands", read?.brandIds?.join() === microsoft.id, read?.brandIds);
    ok("  and a form receives them", server.clientDef(read!).brandIds?.join() === microsoft.id);

    console.log("\n2. Saving");
    const other = await server.prepareCustomFields({ entity: "ORDER", userId: admin.id, input: {}, checkRequired: true, brandId: autodesk.id });
    ok("an Autodesk order isn't asked for the Microsoft-only required field", other.ok && !(KEY in other.values), other);
    const sentAnyway = await server.prepareCustomFields({ entity: "ORDER", userId: admin.id, input: { [KEY]: "contoso.onmicrosoft.com" }, existing: { [KEY]: "kept" }, checkRequired: true, brandId: autodesk.id });
    ok("  a value sent for it anyway is ignored, and what it held is kept", sentAnyway.ok && sentAnyway.values[KEY] === "kept", sentAnyway);
    const noBrand = await server.prepareCustomFields({ entity: "ORDER", userId: admin.id, input: {}, checkRequired: true, brandId: null });
    ok("  nor is an order whose product has no brand", noBrand.ok && !(KEY in noBrand.values), noBrand);
    const missing = await server.prepareCustomFields({ entity: "ORDER", userId: admin.id, input: {}, checkRequired: true, brandId: microsoft.id });
    ok("a Microsoft order must answer it", !missing.ok && /Zzprobe tenant ID/.test(missing.error), missing);
    const given = await server.prepareCustomFields({ entity: "ORDER", userId: admin.id, input: { [KEY]: "contoso.onmicrosoft.com" }, checkRequired: true, brandId: microsoft.id });
    ok("  and its answer is taken", given.ok && given.values[KEY] === "contoso.onmicrosoft.com", given);

    console.log("\n3. Showing");
    const shownOther = await server.displayFields("ORDER", admin.id, { [KEY]: "kept" }, { brandId: autodesk.id });
    const shownOwn = await server.displayFields("ORDER", admin.id, { [KEY]: "contoso" }, { brandId: microsoft.id });
    const has = (shown: Awaited<ReturnType<typeof server.displayFields>>) => shown.some((g) => g.fields.some((f) => f.key === KEY));
    ok("an Autodesk order's page doesn't show it; a Microsoft one's does", !has(shownOther) && has(shownOwn));
    const formOther = await server.formSetup("ORDER", admin.id, {}, { brandId: autodesk.id });
    ok("  nor does an Autodesk order's form", !formOther.fields.some((f) => f.key === KEY));
  } finally {
    await cleanup();
    ok("everything named for this check is gone", (await db.customFieldDefinition.count({ where: { key: KEY } })) === 0 && (await db.brand.count({ where: { name: { startsWith: TAG } } })) === 0);
  }

  console.log("\n4. Every writer and reader passes the brand");
  const src = (p: string) => readFileSync(p, "utf8");
  ok("a new order is checked against its product's brand", /customFieldsForCreate\("ORDER", user\.id, data\.customFields, \{ checkRequired: true, brandId: await brandOfItem\(data\.itemId\) \}\)/.test(src("src/actions/order.ts")));
  ok("a new product against its own brand", /customFieldsForCreate\("ITEM", user\.id, parsed\.data\.customFields, \{ brandId: rest\.brandId \|\| null \}\)/.test(src("src/actions/item.ts")));
  ok("an edit reads the record's brand", /await brandOfRecord\(entity, id\)/.test(src("src/lib/custom-fields/server.ts")));
  ok("the order page shows and edits its brand's", /displayFields\("ORDER", userId, customValues, \{ brandId: orderBrand \}\)/.test(src("src/components/orders/order-detail.tsx")) && /brandId: orderBrand \}\) : null/.test(src("src/components/orders/order-detail.tsx")));
  ok("the product page too", /displayFields\("ITEM", user\.id, customValues, \{ brandId: item\.brandId \?\? null \}\)/.test(src("src/app/(dashboard)/items/[id]/page.tsx")));
  ok("the order and product forms follow the brand chosen", /forBrand\(d, selectedItem\?\.brandId \?\? null\)/.test(src("src/components/orders/new-order-form.tsx")) && /forBrand\(d, brandId \|\| null\)/.test(src("src/components/items/new-item-form.tsx")));
  ok("the product picker carries the brand", /brandId: true,\s*\} as const;/.test(src("src/actions/item.ts")));
  ok("the product import ignores another brand's column", /skip: offBrandKeys\(itemDefs, brandId\)/.test(src("src/actions/item.ts")));
  ok("the settings screen saves the brands, products' and orders' only", /BRAND_SCOPED_ENTITIES\.includes\(data\.entity\)/.test(src("src/actions/custom-fields.ts")) && /Only for these brands/.test(src("src/components/settings/custom-fields-manager.tsx")));
}

main()
  .then(() => {
    console.log(failures ? `\n${failures} check(s) failed.` : "\nAll brand-only field checks passed.");
    process.exit(failures ? 1 : 0);
  })
  .catch(async (err) => {
    console.error(err);
    await cleanup().catch(() => undefined);
    process.exit(1);
  });
