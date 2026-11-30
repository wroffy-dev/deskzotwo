"use server";

import type { StaffRole } from "@deskzo/control-client";
import type { ConsoleResult } from "@/actions/platform/console";
import { OWNERS, cleanText, consoleAudit, consoleRefusal, revalidateConsole } from "@/lib/platform/console-guard";
import { addPlatformDomain, checkPlatformDomain, makePlatformDomainPrimary, removePlatformDomain } from "@/lib/platform/platform-domains-console";
import { StaffRefused, requireStaff, type Staff } from "@/lib/platform/staff-session";
import type { PlatformDomainEntry } from "@/lib/tenancy/domain-state";

/**
 * Settings › Domains (src/lib/platform/platform-domains-console.ts): owners add a domain, check it, make a
 * working one primary, and take an old one off. Every change is in the platform's audit log.
 */

async function asOwner<T>(work: (staff: Staff) => Promise<T>): Promise<ConsoleResult<T>> {
  let staff: Staff;
  try {
    staff = await requireStaff(OWNERS as readonly StaffRole[]);
  } catch (err) {
    if (err instanceof StaffRefused) return { ok: false, error: err.message };
    throw err;
  }
  try {
    const data = await work(staff);
    revalidateConsole();
    return { ok: true, data };
  } catch (err) {
    const refusal = consoleRefusal(err);
    if (refusal !== null) return { ok: false, error: refusal };
    throw err;
  }
}

const domainOf = (input: unknown) => cleanText(input, 200).toLowerCase();

export async function consoleAddPlatformDomain(domain: string): Promise<ConsoleResult<PlatformDomainEntry>> {
  return asOwner(async (staff) => {
    const entry = await addPlatformDomain(domainOf(domain), staff.id);
    await consoleAudit(staff, "platform.domain.add", { domain: entry.domain });
    return entry;
  });
}

export async function consoleCheckPlatformDomain(domain: string): Promise<ConsoleResult<PlatformDomainEntry>> {
  return asOwner(async (staff) => {
    const entry = await checkPlatformDomain(domainOf(domain), staff.id);
    await consoleAudit(staff, "platform.domain.check", { domain: entry.domain, working: entry.working });
    return entry;
  });
}

export async function consoleMakePlatformDomainPrimary(domain: string): Promise<ConsoleResult<null>> {
  return asOwner(async (staff) => {
    await makePlatformDomainPrimary(domainOf(domain), staff.id);
    await consoleAudit(staff, "platform.domain.primary", { domain: domainOf(domain) });
    return null;
  });
}

export async function consoleRemovePlatformDomain(domain: string): Promise<ConsoleResult<null>> {
  return asOwner(async (staff) => {
    await removePlatformDomain(domainOf(domain), staff.id);
    await consoleAudit(staff, "platform.domain.remove", { domain: domainOf(domain) });
    return null;
  });
}
