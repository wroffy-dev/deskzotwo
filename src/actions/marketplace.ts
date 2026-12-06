"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser, viewAsContext } from "@/lib/session";
import { can } from "@/lib/authz/resolve";
import { hasEffectivePermission } from "@/actions/permission";
import { recordAudit } from "@/lib/audit";
import { MODULE_REGISTRY, getModuleDefinition, type ModuleDefinition } from "@/lib/modules";
import { dependentsOf, moduleEntitled, soldIn, withDependencies } from "@/lib/entitlements";
import { switchedOn } from "@/lib/modules-access";
import { ADD_ONS, BASE_MODULES, PRODUCTS } from "@/lib/products";
import { INDUSTRY_TEMPLATES } from "@/lib/industry-templates/catalogue";
import { MARKETPLACE_INDUSTRIES, SOON_MODULES, industriesOfModule, marketplaceIndustry, recommendedModules, soonModule, type MarketplaceIndustryKey, type SoonModule } from "@/lib/marketplace/catalogue";
import { currentTenant } from "@/lib/tenancy/resolve";
import { workspacePack } from "@/lib/country-pack";
import type { ActionResult } from "@/actions/company";

/**
 * Settings › Marketplace (owner, 5 Dec 2026 — src/lib/marketplace/catalogue.ts): every module, by the kind of business
 * it serves, installed or taken away here.
 *
 * Installing is switching on — the same `system_modules` row Settings › Modules writes — with whatever the module can't
 * work without (`requires`) switched on along with it. Taking one away switches it off with whatever needs it, and
 * keeps every record: installing it again brings them back. Neither changes the plan: a module outside it says what it
 * comes with, and only whoever manages billing is sent to buy it (Settings › Plan & billing).
 */

export type MarketplaceState = "installed" | "available" | "not-in-plan" | "core";
/** "free": in every plan; "in-plan": this workspace's plan has it; "paid": it comes with a product or add-on it doesn't have. */
export type MarketplacePrice = "core" | "free" | "in-plan" | "paid";

type Named = { key: string; label: string };

export type MarketplaceModule = {
  key: string;
  label: string;
  description: string;
  /** Its sidebar group (NAV_GROUP_ORDER), as the category it is filed under. */
  group: string;
  state: MarketplaceState;
  price: MarketplacePrice;
  /** Its first page, once installed. */
  href: string | null;
  /** Switched on with it when installed: what it needs and isn't on yet. */
  installsWith: Named[];
  /** Switched off with it when taken away: what needs it and is on. */
  takesWith: Named[];
  /** Outside the plan: the products and add-ons it comes with. */
  comesWith: string[];
  industries: MarketplaceIndustryKey[];
};

export type MarketplaceIndustryView = {
  key: MarketplaceIndustryKey;
  label: string;
  examples: string;
  conversion: string;
  modules: string[];
  soon: string[];
  templates: { key: string; name: string; summary: string }[];
};

export type MarketplaceView = {
  modules: MarketplaceModule[];
  soon: SoonModule[];
  industries: MarketplaceIndustryView[];
  /** Holds settings.manage: may install and take away. */
  mayChange: boolean;
  /** Holds billing.manage, as themselves: may be sent to buy what isn't in the plan. */
  mayBuy: boolean;
};

const named = (key: string): Named => ({ key, label: getModuleDefinition(key)?.label ?? key });

export async function getMarketplace(): Promise<MarketplaceView> {
  const user = await requireUser();
  const [mayChange, billing, viewingAs, tenant] = await Promise.all([hasEffectivePermission(user.id, "settings.manage"), can(user.id, "billing.manage"), viewAsContext(), currentTenant()]);
  const { country, entitlements } = tenant;
  const sold = MODULE_REGISTRY.filter((m) => soldIn(m, country));
  const on = new Map(await Promise.all(sold.map(async (m) => [m.key, await switchedOn(m.key)] as const)));
  const entitled = (key: string) => moduleEntitled(entitlements, country, key);
  const outsideIndia = !workspacePack().india;

  const modules = sold.map((def): MarketplaceModule => {
    const isOn = on.get(def.key) ?? false;
    const state: MarketplaceState = def.core ? "core" : !entitled(def.key) ? "not-in-plan" : isOn ? "installed" : "available";
    return {
      key: def.key,
      label: def.label,
      description: (outsideIndia && def.descriptionOutsideIndia) || def.description,
      group: def.navGroup,
      state,
      price: priceOf(def, entitled(def.key)),
      href: state === "installed" || state === "core" ? (def.navItems.find((i) => !i.countries || i.countries.includes(country))?.href ?? null) : null,
      installsWith: [...withDependencies([def.key])].filter((k) => k !== def.key && !getModuleDefinition(k)?.core && !on.get(k)).map(named),
      takesWith: [...dependentsOf(def.key)].filter((k) => on.get(k) && !getModuleDefinition(k)?.core).map(named),
      comesWith: state === "not-in-plan" ? comesWith(def.key) : [],
      industries: industriesOfModule(def.key),
    };
  });

  const soldKeys = new Set(sold.map((m) => m.key));
  return {
    modules,
    soon: [...SOON_MODULES],
    industries: MARKETPLACE_INDUSTRIES.map((i) => ({
      key: i.key,
      label: i.label,
      examples: i.examples,
      conversion: i.conversion,
      modules: recommendedModules(i).filter((k) => soldKeys.has(k)),
      soon: [...i.soon],
      templates: i.templates.flatMap((t) => {
        const template = INDUSTRY_TEMPLATES.find((x) => x.key === t);
        return template ? [{ key: template.key, name: template.name, summary: template.summary }] : [];
      }),
    })),
    mayChange,
    mayBuy: billing && !viewingAs,
  };
}

function priceOf(def: ModuleDefinition, entitled: boolean): MarketplacePrice {
  if (def.core) return "core";
  if (def.inEveryPlan || BASE_MODULES.includes(def.key)) return "free";
  return entitled ? "in-plan" : "paid";
}

/**
 * The products and add-ons a module comes with, by name — Deskzo One last, which has everything but what's sold
 * separately (src/lib/modules.ts `soldSeparately`).
 */
function comesWith(key: string): string[] {
  const products = PRODUCTS.filter((p) => p.key !== "one" && p.modules.includes(key)).map((p) => p.name);
  const addOns = ADD_ONS.filter((a) => a.modules.includes(key)).map((a) => `${a.name} (add-on)`);
  const one = getModuleDefinition(key)?.soldSeparately ? undefined : PRODUCTS.find((p) => p.key === "one");
  return [...new Set([...products, ...addOns, ...(one ? [one.name] : [])])];
}

/** Whoever may change the workspace's modules: settings.manage, as on Settings › Modules. */
async function changer(): Promise<{ ok: true; userId: string } | { ok: false; error: string }> {
  const user = await requireUser();
  if (!(await hasEffectivePermission(user.id, "settings.manage"))) return { ok: false, error: "You can't change which modules this workspace has." };
  return { ok: true, userId: user.id };
}

/**
 * Switches modules on, each with what it needs. Refused whole — nothing switched — when one of them is on the way
 * (soon), unknown, or outside the plan, so the company never ends up with half of what it asked for.
 */
async function install(userId: string, keys: readonly string[], why: string): Promise<ActionResult<{ installed: Named[] }>> {
  for (const key of keys) {
    const soon = soonModule(key);
    if (soon) return { ok: false, error: `${soon.label} is on the way — it can't be installed yet.` };
    if (!getModuleDefinition(key)) return { ok: false, error: "There's no such module." };
  }
  const tenant = await currentTenant();
  const wanted = [...withDependencies(keys)].filter((k) => !getModuleDefinition(k)!.core);
  const outside = wanted.find((k) => !moduleEntitled(tenant.entitlements, tenant.country, k));
  if (outside) {
    const asked = keys.includes(outside) ? null : keys.find((k) => withDependencies([k]).has(outside));
    const label = getModuleDefinition(outside)!.label;
    return {
      ok: false,
      error: asked ? `${getModuleDefinition(asked)!.label} needs ${label}, which isn't in this workspace's plan.` : `${label} isn't in this workspace's plan.`,
    };
  }
  const off = (await Promise.all(wanted.map(async (k) => ((await switchedOn(k)) ? null : k)))).filter((k): k is string => !!k);
  if (off.length) {
    await db.$transaction(async (tx) => {
      for (const key of off) await tx.systemModule.upsert({ where: { key }, update: { enabled: true }, create: { key, enabled: true } });
    });
    for (const key of off) {
      await recordAudit({ userId, action: "UPDATE", entityType: "SystemModule", entityId: key, entityLabel: `${getModuleDefinition(key)!.label} module installed from the Marketplace${why}` });
    }
    revalidatePath("/settings");
  }
  return { ok: true, data: { installed: off.map(named) } };
}

/** Installs one module, and what it needs. */
export async function installModule(key: string): Promise<ActionResult<{ installed: Named[] }>> {
  const a = await changer();
  if (!a.ok) return a;
  return install(a.userId, [key], "");
}

/**
 * Installs what an industry starts with (src/lib/marketplace/catalogue.ts `recommendedModules`) — those in the plan;
 * what the plan doesn't have is skipped and named, never bought.
 */
export async function installIndustry(industryKey: string): Promise<ActionResult<{ installed: Named[]; notInPlan: Named[] }>> {
  const a = await changer();
  if (!a.ok) return a;
  const industry = marketplaceIndustry(industryKey);
  if (!industry) return { ok: false, error: "There's no such industry." };
  const tenant = await currentTenant();
  const keys = recommendedModules(industry).filter((k) => soldIn(getModuleDefinition(k)!, tenant.country));
  // In the plan with everything it needs — a plan worked out by the control plane always is; one that isn't is skipped
  // and named, rather than refusing the rest.
  const inPlan = keys.filter((k) => [...withDependencies([k])].every((d) => getModuleDefinition(d)?.core || moduleEntitled(tenant.entitlements, tenant.country, d)));
  const notInPlan = keys.filter((k) => !inPlan.includes(k)).map(named);
  const result = await install(a.userId, inPlan, ` (${industry.label})`);
  if (!result.ok) return result;
  return { ok: true, data: { installed: result.data.installed, notInPlan } };
}

/**
 * Takes a module away: switched off, with every module that needs it. Its records stay where they are — installing it
 * again brings them back — and nothing about the plan changes.
 */
export async function uninstallModule(key: string): Promise<ActionResult<{ removed: Named[] }>> {
  const a = await changer();
  if (!a.ok) return a;
  if (soonModule(key)) return { ok: false, error: "That module isn't here yet." };
  const def = getModuleDefinition(key);
  if (!def) return { ok: false, error: "There's no such module." };
  if (def.core) return { ok: false, error: `${def.label} is core to the app and can't be taken away.` };
  const keys = [key, ...dependentsOf(key)].filter((k) => !getModuleDefinition(k)?.core);
  const on = (await Promise.all(keys.map(async (k) => ((await switchedOn(k)) ? k : null)))).filter((k): k is string => !!k);
  if (on.length) {
    await db.$transaction(async (tx) => {
      for (const k of on) await tx.systemModule.upsert({ where: { key: k }, update: { enabled: false }, create: { key: k, enabled: false } });
    });
    for (const k of on) {
      const label = getModuleDefinition(k)!.label;
      await recordAudit({ userId: a.userId, action: "UPDATE", entityType: "SystemModule", entityId: k, entityLabel: `${label} module taken away from the Marketplace${k === key ? "" : ` (it needs ${def.label})`}` });
    }
    revalidatePath("/settings");
  }
  return { ok: true, data: { removed: on.map(named) } };
}
