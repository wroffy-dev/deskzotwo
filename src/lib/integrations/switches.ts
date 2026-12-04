import { cache } from "react";
import { db } from "@/lib/db";
import { integrationOf } from "@/lib/integrations/catalogue";

/**
 * The company's integration switches (Settings › Integrations — src/lib/integrations/catalogue.ts), read once per
 * request. Absent means on, as a module's switch is: nothing a workspace already used stopped when the marketplace
 * arrived.
 *
 * This answers only "did the company switch it off". Whether the plan includes it is the module's question
 * (src/lib/modules-access.ts), already asked wherever the integration's module is.
 */
const switches = cache(async (): Promise<Map<string, boolean>> => {
  const rows = await db.integrationSwitch.findMany({ select: { key: true, enabled: true } });
  return new Map(rows.map((r) => [r.key, r.enabled]));
});

export async function integrationSwitchedOn(key: string): Promise<boolean> {
  return (await switches()).get(key) ?? true;
}

/** What somebody is told when they reach a switched-off integration — a button on a stale page, a sync. */
export function integrationOffMessage(key: string): string {
  const name = integrationOf(key)?.name ?? key;
  return `${name} is switched off for this company. An admin can switch it back on in Settings › Integrations.`;
}

/** Thrown where an integration's work begins, when the company has switched it off. */
export class IntegrationSwitchedOff extends Error {
  constructor(readonly key: string) {
    super(integrationOffMessage(key));
    this.name = "IntegrationSwitchedOff";
  }
}

/** For the narrowest chokepoint of an integration: refuses, with the reason, when it is switched off. */
export async function requireIntegrationOn(key: string): Promise<void> {
  if (!(await integrationSwitchedOn(key))) throw new IntegrationSwitchedOff(key);
}
