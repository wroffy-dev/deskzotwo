/**
 * Contact Support's per-country contact (owner, 27 Nov 2026 — "this should be country specific"): the console sets the
 * support email, helpline, hours and languages for every country, and a country may have its own, field by field.
 *
 *   npm run check:support-countries
 *
 * Pure: what is stored is read back as saved, a bad value is refused naming the country, a country's own fields
 * win over every country's and the rest fall through, and every reader of the contact goes through the country.
 */
import { readFileSync } from "node:fs";
import { parseSupportSettings, validateSupportSettings, SUPPORT_DEFAULTS } from "@/lib/support/settings";
import { supportForCountry } from "@/lib/support/types";

let failed = 0;
let passed = 0;
function ok(name: string, cond: boolean, detail?: unknown) {
  if (cond) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.log(` FAIL  ${name}${detail === undefined ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
  }
}
function refused(fn: () => unknown, words: RegExp): boolean {
  try {
    fn();
    return false;
  } catch (err) {
    return err instanceof Error && words.test(err.message);
  }
}

const base = { enabled: true, email: "support@deskzo.com", helpline: "+91 97979 70004", hours: "Mon–Fri, 9:30 AM – 6:30 PM", languages: "English, Hindi", recording: true, retentionDays: 365 };

console.log("\nA. Saving");
const saved = validateSupportSettings({
  ...base,
  countries: { ae: { email: " uae@deskzo.com ", helpline: "+971 4 123 4567", hours: "Sun–Thu, 9 AM – 6 PM GST", languages: "English, Arabic" }, GB: { email: "", helpline: "", hours: "9–5 UK", languages: "" }, US: { email: "", helpline: null } },
});
ok("a country's code is upper-cased and its fields trimmed", saved.countries.AE?.email === "uae@deskzo.com" && saved.countries.AE?.helpline === "+971 4 123 4567", saved.countries);
ok("only the fields set are kept", JSON.stringify(saved.countries.GB) === JSON.stringify({ hours: "9–5 UK" }), saved.countries.GB);
ok("a country with nothing set is dropped", !("US" in saved.countries), saved.countries);
ok("no countries sent is none", Object.keys(validateSupportSettings(base).countries).length === 0);
ok("a bad email is refused, naming the country", refused(() => validateSupportSettings({ ...base, countries: { AE: { email: "not-an-address" } } }), /email for AE/));
ok("a bad helpline is refused, naming the country", refused(() => validateSupportSettings({ ...base, countries: { AE: { helpline: "call us" } } }), /helpline for AE/));
ok("long hours are refused", refused(() => validateSupportSettings({ ...base, countries: { AE: { hours: "x".repeat(81) } } }), /hours for AE/));
ok("something that isn't a country code is refused", refused(() => validateSupportSettings({ ...base, countries: { UAE: { hours: "9–5" } } }), /isn't a country code/));
ok("countries not sent as an object are refused", refused(() => validateSupportSettings({ ...base, countries: ["AE"] }), /weren't sent as expected/));
const many = Object.fromEntries(Array.from({ length: 61 }, (_, i) => [String.fromCharCode(65 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26)), { hours: "9–5" }]));
ok("more than 60 countries are refused", refused(() => validateSupportSettings({ ...base, countries: many }), /At most 60/));

console.log("\nB. Reading back");
const read = parseSupportSettings({ "support.email": base.email, "support.countries": JSON.stringify(saved.countries) });
ok("what was saved reads back the same", JSON.stringify(read.countries) === JSON.stringify(saved.countries), read.countries);
ok("nothing stored is no countries", Object.keys(parseSupportSettings({}).countries).length === 0 && Object.keys(SUPPORT_DEFAULTS.countries).length === 0);
ok("broken JSON is no countries", Object.keys(parseSupportSettings({ "support.countries": "{not json" }).countries).length === 0);
const odd = parseSupportSettings({ "support.countries": JSON.stringify({ AE: { email: "nope", hours: "9–5" }, uae: { hours: "x" }, IN: {} }) });
ok("a stored value this wouldn't save is left out, field by field", JSON.stringify(odd.countries) === JSON.stringify({ AE: { hours: "9–5" } }), odd.countries);

console.log("\nC. A workspace's country");
const settings = { ...read, brandName: "Deskzo" };
const uae = supportForCountry(settings, "ae");
ok("a country's own fields win", uae.email === "uae@deskzo.com" && uae.helpline === "+971 4 123 4567" && uae.languages === "English, Arabic", uae);
ok("the brand name and the shared settings come along", uae.brandName === "Deskzo" && uae.retentionDays === read.retentionDays && uae.enabled === read.enabled);
const uk = supportForCountry(settings, "GB");
ok("what a country leaves out is every country's", uk.hours === "9–5 UK" && uk.email === base.email && uk.helpline === read.helpline, uk);
ok("a country with none of its own gets every country's", supportForCountry(settings, "IN") === settings);
ok("no country gets every country's", supportForCountry(settings, null) === settings);

console.log("\nD. Every reader goes through the country");
const src = (p: string) => readFileSync(p, "utf8");
ok("the requester (dialog, new-request mail) uses the workspace's country", /supportForCountry\(config, tenant\.country\)/.test(src("src/lib/support/requester.ts")));
ok("the dashboard's and rail's contact uses the workspace's country", /supportForCountry\(every, workspaceCountry\(\)\)/.test(src("src/actions/support.ts")));
ok("a console reply's Reply-To is the request's country's", /supportForCountry\(settings, r\.tenant\.country\)\.email/.test(src("src/actions/platform/console-support.ts")));
ok("the console's request view shows the request's country's address", /supportForCountry\(settings, row\.tenant\.country\)\.email/.test(src("src/lib/support/console.ts")));
ok("the setting is a platform setting the console may write", /"support\.countries"/.test(src("src/lib/platform/settings.ts")));

console.log(`\n${failed ? `${failed} check(s) FAILED, ` : ""}${passed} passed.`);
process.exit(failed ? 1 : 0);
