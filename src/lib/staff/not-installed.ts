import { MODULE_REGISTRY } from "@/lib/modules";
import { switchedOn } from "@/lib/modules-access";
import { PERMISSIONS } from "@/lib/permissions";
import { waitsToInstall } from "@/lib/staff/permission-modules";

/**
 * The modules this workspace hasn't installed: those that wait to be installed from Settings › Marketplace
 * (`offUntilInstalled`, owner, 5 Dec 2026) with no switch turned on. A module in the plan and installed, then switched
 * off, is not one of them — its permissions stay on the role screens with the note that it is off.
 */
export async function modulesNotInstalled(): Promise<Set<string>> {
  const out = new Set<string>();
  for (const m of MODULE_REGISTRY) if (m.offUntilInstalled && !(await switchedOn(m.key))) out.add(m.key);
  return out;
}

/** The permission keys (menu sections included) the role screens leave out here: see `waitsToInstall`. */
export async function permissionsWaitingInstall(): Promise<Set<string>> {
  const notInstalled = await modulesNotInstalled();
  return new Set(PERMISSIONS.filter((d) => waitsToInstall(d.key, notInstalled)).map((d) => d.key));
}
