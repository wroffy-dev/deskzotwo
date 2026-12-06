/**
 * Lead sources each workspace manages (owner, 6 Dec 2026 — Settings › Lead sources, src/lib/leads/source-options.ts).
 *
 *   npm run check:lead-sources
 *
 * Pure: the migration, the list in code and the settings, reset and portability registries are read off disk.
 *
 *   · Deskzo's own sources the migration writes are exactly the channels, with the ids, names and order the code falls back
 *     on before a workspace is migrated — so a form never offers an id the table doesn't have.
 *   · What a form starts on, and how a built-in id reads back as its channel.
 *   · The table is setup, put back after a reset, has a portability disposition, and its column is read by name.
 *   · Settings › Lead sources is listed, gated on settings.manage and part of Leads.
 */
import fs from "node:fs";
import path from "node:path";
import { BUILT_IN_SOURCE_PICKS, LEAD_SOURCE_LABELS, LEAD_SOURCE_VALUES, builtInSourceId, kindOfBuiltInId, startingSourceId } from "../src/lib/leads/source";
import { SETUP_MODELS } from "../src/lib/reset-classes";
import { MODEL_DISPOSITIONS } from "../src/lib/portability/entities";
import { SETTINGS_ITEMS } from "../src/lib/settings/catalogue";

let failures = 0;
function ok(label: string, pass: boolean, detail: unknown = "") {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && detail !== null ? ` — ${String(detail)}` : ""}`);
  if (!pass) failures += 1;
}

const root = path.join(__dirname, "..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

console.log("\n— The migration's sources are the code's —\n");
const sql = read("prisma/migrations/20261235905000_lead_sources/migration.sql");
const rows = [...sql.matchAll(/\('(lsrc_[a-z_]+)', '([^']+)', '([A-Z_]+)', true, (\d+), CURRENT_TIMESTAMP\)/g)].map((m) => ({ id: m[1]!, name: m[2]!, kind: m[3]!, sortOrder: Number(m[4]) }));
ok("one row for every channel", rows.length === LEAD_SOURCE_VALUES.length, `${rows.length} rows, ${LEAD_SOURCE_VALUES.length} channels`);
ok(
  "  each with the id, name and channel the code falls back on, in its order",
  BUILT_IN_SOURCE_PICKS.every((p, i) => rows[i]?.id === p.id && rows[i]?.name === p.name && rows[i]?.kind === p.kind && rows[i]?.sortOrder === (i + 1) * 10),
  rows.filter((r, i) => r.id !== BUILT_IN_SOURCE_PICKS[i]?.id || r.name !== BUILT_IN_SOURCE_PICKS[i]?.name).map((r) => r.id).join(", "),
);
ok("  names unique, as the table insists", new Set(rows.map((r) => r.name.toLowerCase())).size === rows.length);
ok("the lead's column is added nullable, cleared when its source is deleted", /ADD COLUMN "sourceOptionId" TEXT;/.test(sql) && /ON DELETE SET NULL/.test(sql));

console.log("\n— Forms —\n");
ok("a built-in id reads back as its channel", LEAD_SOURCE_VALUES.every((k) => kindOfBuiltInId(builtInSourceId(k)) === k));
ok("  and anything else as none", kindOfBuiltInId("clxyz123") === null && kindOfBuiltInId("") === null);
ok("a form starts on the channel's own source", startingSourceId(BUILT_IN_SOURCE_PICKS, "CALLING") === "lsrc_calling");
const custom = [{ id: "c1", name: "Trade show", kind: "EVENT" as const }, { id: "lsrc_website", name: "Website", kind: "WEBSITE" as const }];
ok("  else one counting as it", startingSourceId(custom, "EVENT") === "c1");
ok("  else the list's first", startingSourceId(custom, "CALLING") === "c1");
ok("Outbound call is still what the forms call CALLING", LEAD_SOURCE_LABELS.CALLING === "Outbound call");

console.log("\n— Registries —\n");
ok("the table is setup, kept by Keep my setup", Object.values(SETUP_MODELS).flat().includes("LeadSourceOption"));
ok("  and its starter rows are put back after a full reset", /table: "lead_source_options",\s*migration: "20261235905000_lead_sources"/.test(read("src/lib/data-reset.ts")));
ok("it has a portability disposition", MODEL_DISPOSITIONS.LeadSourceOption?.disposition === "specification");
ok("the lead's column is read by name until every workspace has it", /lead: \{[^}]*sourceOptionId: true[^}]*\}/.test(read("src/lib/tenancy/clients.ts")));

console.log("\n— Settings —\n");
const item = SETTINGS_ITEMS.find((i) => i.key === "lead-sources");
ok("Settings › Lead sources is listed", !!item);
ok("  gated on Manage settings, as its actions are", item?.permission === "settings.manage" && /hasEffectivePermission\(user\.id, "settings\.manage"\)/.test(read("src/actions/lead-sources.ts")));
ok("  and part of Leads", item?.module === "leads" && /requireModuleUser\("leads"\)/.test(read("src/actions/lead-sources.ts")));
ok("every change is audited", (read("src/actions/lead-sources.ts").match(/recordAudit\(/g) ?? []).length >= 3);

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll lead source checks passed.");
process.exit(failures ? 1 : 0);
