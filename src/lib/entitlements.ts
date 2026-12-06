import { COUNTRY_FEATURES, MODULE_REGISTRY, getModuleDefinition, type CountryFeature, type ModuleDefinition } from "@/lib/modules";

/**
 * What a workspace may use: the rules, in one place, for the control plane that works them out
 * (src/lib/platform/entitlements.ts) and the workspace that obeys them (src/lib/modules-access.ts).
 *
 * The answer is kept on the workspace's own control-plane row and travels with it through the
 * registry, so asking "is this module in the plan" never costs a query.
 */
export type Entitlements = {
  v: 1;
  /** Every module there is, including ones added after this was worked out. */
  all: boolean;
  /** Module keys, dependencies included. Core modules and the every-plan ones are implied. */
  modules: string[];
  /** People who may hold an active account. Null: no limit. */
  seats: number | null;
  /**
   * Deskzo AI credits a month, across everybody (src/lib/ai/credits.ts). Null: no limit; 0: none. Counted
   * copilot tokens until 17 Oct 2026, when AI moved to credits; the name is older.
   */
  copilotTokens: number | null;
  /**
   * Addresses of its own it may add (src/lib/platform/domains.ts) — every one it has, waiting,
   * live or stopped, counts. Null: no limit; 0: none.
   */
  customDomains: number | null;
  /**
   * Websites it may have on Deskzo Sites (owner, 6 Dec 2026): every edition includes one, staff may raise it on a plan
   * or for one workspace. Null: no limit.
   */
  websites: number | null;
  /**
   * Deskzo Automate's limits (src/lib/automate/limits.ts): active workflows, steps a month across
   * everybody, days of run history, connector level — each null for no limit. Absent: worked out before
   * they existed — no limit until worked out again.
   */
  automation?: { workflows: number | null; steps: number | null; historyDays: number | null; connectors: number | null };
  /**
   * The plan's lead caps (owner, 12 Nov 2026 — Phase 4 lead limits, audit H.6; src/lib/leads/limits.ts): leads created a
   * month across the workspace, and leads open at once. Each absent for no cap, and absent altogether — every plan
   * worked out before — is no cap at all.
   */
  leads?: { monthly?: number; open?: number };
  /**
   * Deskzo Connect's active guests (owner, 20 Nov 2026 — src/lib/connect/allowance.ts): 10 for each unit of the add-on,
   * 3 on Deskzo One, no limit on an internal plan; 0 — none, Connect isn't in the plan. Null: no limit. Absent: worked
   * out before Connect was sold — no limit until it is worked out again.
   */
  connectGuests?: number | null;
  /**
   * Storage for the workspace's files, in MB (owner, 20 Nov 2026 — src/lib/storage/quota.ts): the edition's, with any
   * storage add-ons on top, for the workspace as a whole. Null: no limit. Absent: worked out before storage was in the
   * plans — no limit until it is worked out again.
   */
  storageMb?: number | null;
  /**
   * The integrations its plans keep (owner, 4 Dec 2026 — the console decides which integrations a plan keeps, and staff
   * give or take one for a workspace; src/lib/integrations/catalogue.ts keys). `all`: every one there is. Absent: worked
   * out before integrations were chosen — every one, until it is worked out again.
   */
  integrations?: { all: boolean; keys: string[] };
  /** The plans it came from, by key — for showing, never for deciding. */
  plans: string[];
  /** Its seats are a free trial's (console › Settings): it pays for nothing yet. Absent: they are not. */
  trial?: boolean;
  /**
   * Worked out since AI moved to credits, so `copilotTokens` counts credits. Absent: an answer from before,
   * whose number counted tokens — src/lib/ai/credits.ts works it out again before relying on it.
   */
  inCredits?: true;
};

/**
 * A workspace from the environment — the installation as it was before workspaces — has everything: the modules sold
 * separately too, which "all" leaves out, so they're listed.
 */
export const UNRESTRICTED: Entitlements = { v: 1, all: true, modules: MODULE_REGISTRY.filter((m) => m.soldSeparately).map((m) => m.key), seats: null, copilotTokens: null, customDomains: null, websites: null, plans: [] };

/**
 * A workspace whose entitlements were never worked out: the core, its first owner, and nothing else.
 * Failing closed — a plan nobody wrote down is not a plan of everything.
 */
export const CORE_ONLY: Entitlements = { v: 1, all: false, modules: [], seats: 1, copilotTokens: 0, customDomains: 0, websites: 1, automation: { workflows: 0, steps: 0, historyDays: 7, connectors: 0 }, plans: [] };

const limit = (value: unknown): number | null | undefined =>
  value === null ? null : typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;

/**
 * Read back from the control plane; anything malformed is the core only. An answer worked out before
 * custom domains existed has no `customDomains`: none, until it is worked out again. One from before websites were
 * counted has no `websites`: the one every plan includes.
 */
export function parseEntitlements(json: unknown): Entitlements {
  if (!json || typeof json !== "object") return CORE_ONLY;
  const e = json as Record<string, unknown>;
  const seats = limit(e.seats);
  const copilotTokens = limit(e.copilotTokens);
  const customDomains = e.customDomains === undefined ? 0 : limit(e.customDomains);
  const websites = e.websites === undefined ? 1 : limit(e.websites);
  if (e.v !== 1 || typeof e.all !== "boolean" || !Array.isArray(e.modules) || seats === undefined || copilotTokens === undefined || customDomains === undefined) return CORE_ONLY;
  if (websites === undefined) return CORE_ONLY;
  return {
    v: 1,
    all: e.all,
    modules: e.modules.filter((m): m is string => typeof m === "string"),
    seats,
    copilotTokens,
    customDomains,
    websites,
    ...automationOf(e.automation),
    ...leadsOf(e.leads),
    ...(e.connectGuests !== undefined && limit(e.connectGuests) !== undefined ? { connectGuests: limit(e.connectGuests) as number | null } : {}),
    ...(e.storageMb !== undefined && limit(e.storageMb) !== undefined ? { storageMb: limit(e.storageMb) as number | null } : {}),
    ...integrationsOf(e.integrations),
    plans: Array.isArray(e.plans) ? e.plans.filter((p): p is string => typeof p === "string") : [],
    ...(e.trial === true ? { trial: true } : {}),
    ...(e.inCredits === true ? { inCredits: true as const } : {}),
  };
}

/** How many websites the workspace may have on Deskzo Sites. Null: no limit. */
export function websitesAllowed(e: Entitlements): number | null {
  return e.websites;
}

/** The integrations as cached, kept only when whole: one unreadable reads as never worked out — every integration. */
function integrationsOf(raw: unknown): { integrations?: NonNullable<Entitlements["integrations"]> } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const i = raw as Record<string, unknown>;
  if (typeof i.all !== "boolean" || !Array.isArray(i.keys)) return {};
  return { integrations: { all: i.all, keys: i.keys.filter((k): k is string => typeof k === "string") } };
}

/**
 * Whether this workspace's plans keep the integration (src/lib/integrations/switches.ts asks, with the platform's switch, the
 * company's and the integration's health). Worked out before integrations were chosen: every one.
 */
export function integrationEntitled(entitlements: Entitlements, key: string): boolean {
  const i = entitlements.integrations;
  return !i || i.all || i.keys.includes(key);
}

/** Automate's limits as cached, kept only when whole: one unreadable reads as never worked out (no limit). */
function automationOf(raw: unknown): { automation?: NonNullable<Entitlements["automation"]> } {
  if (!raw || typeof raw !== "object") return {};
  const a = raw as Record<string, unknown>;
  const [workflows, steps, historyDays, connectors] = [limit(a.workflows), limit(a.steps), limit(a.historyDays), limit(a.connectors)];
  if (workflows === undefined || steps === undefined || historyDays === undefined || connectors === undefined) return {};
  return { automation: { workflows, steps, historyDays, connectors } };
}

/**
 * The lead caps as cached (owner, 12 Nov 2026 — Phase 4 lead limits, audit H.6), read as Automate's are: kept only when
 * whole, so one unreadable number reads as never worked out — no cap — rather than as a cap nobody chose. A null or
 * missing number is no cap on that count.
 */
function leadsOf(raw: unknown): { leads?: NonNullable<Entitlements["leads"]> } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const l = raw as Record<string, unknown>;
  const [monthly, open] = [l.monthly === undefined ? null : limit(l.monthly), l.open === undefined ? null : limit(l.open)];
  if (monthly === undefined || open === undefined) return {};
  return { leads: { ...(monthly !== null ? { monthly } : {}), ...(open !== null ? { open } : {}) } };
}

/** Whether a module is sold in this country at all. */
export function soldIn(def: Pick<ModuleDefinition, "countries">, country: string): boolean {
  return !def.countries || def.countries.includes(country);
}

/**
 * Leads were part of the core until 14 Oct 2026, when they became a module sold with Deskzo Pipeline, CRM
 * and One. A plan saved before then doesn't list them. Until `platform:plans -- products` saves it again,
 * a plan holding the contact library — which only CRM and Pipeline sell — has leads too, so nobody paying
 * for a CRM loses their pipeline between the deploy and that run. Harmless after it: those plans list leads.
 */
const LEADS_CARRIED_BY = "contacts_library";

/** Whether this workspace's plan includes the module. Unknown keys are never included. */
export function moduleEntitled(entitlements: Entitlements, country: string, key: string): boolean {
  const def = getModuleDefinition(key);
  if (!def) return false;
  if (def.core) return true;
  if (!soldIn(def, country)) return false;
  if (key === "leads" && entitlements.modules.includes(LEADS_CARRIED_BY)) return true;
  // "All" is every module but those sold separately (src/lib/modules.ts `soldSeparately`): only listed, they're in.
  return (entitlements.all && !def.soldSeparately) || !!def.inEveryPlan || entitlements.modules.includes(key);
}

/** Every module this workspace's plan includes, core and every-plan ones among them. */
export function entitledModuleKeys(entitlements: Entitlements, country: string): string[] {
  return MODULE_REGISTRY.filter((m) => moduleEntitled(entitlements, country, m.key)).map((m) => m.key);
}

/** A country-bound part of a module — the e-invoice and e-way bill systems are India's. */
export function featureAvailable(country: string, feature: CountryFeature): boolean {
  return (COUNTRY_FEATURES[feature] as readonly string[]).includes(country);
}

/** The modules and everything they need, transitively. */
export function withDependencies(keys: Iterable<string>): Set<string> {
  const out = new Set<string>();
  const add = (key: string) => {
    if (out.has(key)) return;
    out.add(key);
    for (const dep of getModuleDefinition(key)?.requires ?? []) add(dep);
  };
  for (const key of keys) add(key);
  return out;
}

/** The modules that need this one, transitively — what taking it away takes with it. */
export function dependentsOf(key: string): Set<string> {
  const out = new Set<string>();
  const visit = (target: string) => {
    for (const m of MODULE_REGISTRY) {
      if (m.requires?.includes(target) && !out.has(m.key)) {
        out.add(m.key);
        visit(m.key);
      }
    }
  };
  visit(key);
  return out;
}
