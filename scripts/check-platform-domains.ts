/**
 * The platform's domains (src/lib/tenancy/domain-state.ts): several served at once, one primary for
 * links and new addresses, and how a host is read under each.
 *
 *   npm run check:platform-domains
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { normaliseDomain, parseDomainSetting, platformDomain, platformDomains, setPlatformDomainEntries, validPlatformDomain } from "../src/lib/tenancy/domain-state";
import { classifyHost } from "../src/lib/tenancy/host";

let failures = 0;
function ok(label: string, pass: boolean, detail = "") {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail ? ` — ${detail}` : ""}`);
  if (!pass) failures += 1;
}
const entry = (domain: string, primary: boolean) => ({ domain, primary, addedAt: "", addedBy: "check", checkedAt: null, working: true, checkNote: null });

console.log("\n— Reading the setting —\n");
ok("names are cleaned", normaliseDomain(" HTTPS://Deskzo.COM/path ") === "deskzo.com");
ok("a real domain is valid", validPlatformDomain("deskzo.wroffy.online") && validPlatformDomain("deskzo.com"));
ok("nonsense is not", !validPlatformDomain("deskzo") && !validPlatformDomain("-bad.com") && !validPlatformDomain("a..b"));
ok("exactly one primary, or the setting is not used", parseDomainSetting(JSON.stringify([entry("a.com", true), entry("b.com", true)])) === null && parseDomainSetting(JSON.stringify([entry("a.com", false)])) === null);
ok("a good list is read", parseDomainSetting(JSON.stringify([entry("a.com", true), entry("b.com", false)]))?.length === 2);
ok("not JSON: not used", parseDomainSetting("{") === null);

console.log("\n— Serving several domains —\n");
setPlatformDomainEntries([entry("wroffy.online", false), entry("deskzo.wroffy.online", true)]);
ok("the primary is where links point", platformDomain() === "deskzo.wroffy.online");
ok("the longer domain is matched first", platformDomains()[0] === "deskzo.wroffy.online");
const t = classifyHost("wroffy.deskzo.wroffy.online");
ok("<name>.<primary> is that workspace", t.kind === "tenant" && t.slug === "wroffy");
const old = classifyHost("wroffy.wroffy.online");
ok("<name>.<other domain> is the same workspace", old.kind === "tenant" && old.slug === "wroffy");
ok("www.<primary> is the site (signup)", classifyHost("www.deskzo.wroffy.online").kind === "root");
ok("the primary itself is the site", classifyHost("deskzo.wroffy.online").kind === "root");
ok("admin.<domain> stays the platform's", classifyHost("admin.deskzo.wroffy.online").kind === "console");
ok("a name under no platform domain is a custom domain", classifyHost("crm.acme.com").kind === "other");
setPlatformDomainEntries([entry("deskzo.com", true)]);
ok("after a move, the new primary's addresses", classifyHost("bisleriwater.deskzo.com").kind === "tenant" && platformDomain() === "deskzo.com");
ok("and a removed domain answers no more", classifyHost("wroffy.deskzo.wroffy.online").kind === "other");
setPlatformDomainEntries(null);
ok("with no setting, the environment's domain", platformDomains().length === 1);

console.log("\n— The rules in the console —\n");
const rules = readFileSync(join(__dirname, "../src/lib/platform/platform-domains-console.ts"), "utf8");
ok("the primary can't be removed", rules.includes("is the primary. Make another working domain primary first"));
ok("only a domain checked working in the last day becomes primary", rules.includes("!entry.working || !fresh"));
ok("a check proves the installation (fingerprint) and the wildcard", rules.includes("platformKeyFingerprint()") && rules.includes("deskzo-check."));
const actions = readFileSync(join(__dirname, "../src/actions/platform/console-platform-domains.ts"), "utf8");
ok("owners only, every change audited", actions.includes("requireStaff(OWNERS") && (actions.match(/consoleAudit\(/g) ?? []).length === 4);
const proxy = readFileSync(join(__dirname, "../src/proxy.ts"), "utf8");
ok("the proxy reads the domains before classifying a host", proxy.indexOf("await refreshPlatformDomains()") > 0 && proxy.indexOf("await refreshPlatformDomains()") < proxy.indexOf("const host = requestHost(req.headers);"));

console.log(failures ? `\n${failures} failed.\n` : "\nAll passed.\n");
process.exit(failures ? 1 : 0);
