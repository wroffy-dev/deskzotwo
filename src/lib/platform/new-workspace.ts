import { randomInt } from "node:crypto";
import bcrypt from "bcryptjs";
import { controlDb } from "@/lib/platform/control-db";
import { ConsoleRefused } from "@/lib/platform/refused";
import { startProvisioning } from "@/lib/platform/provisioning";
import { WORLD_COUNTRIES } from "@/lib/geo/world-countries";
import { platformDomain, protocolFor } from "@/lib/tenancy/host";
import { SLUG_PATTERN } from "@/lib/workspace-names";

/**
 * A workspace set up by staff from the console (owner, 30 Nov 2026) — no signup form, no server command.
 *
 *   · Staff give the company, its address (<name>.<primary domain>), one plan, the country and the owner.
 *   · The owner gets a temporary password, shown to staff once, and must choose their own at the first
 *     sign-in. Its hash goes on the job and is cleared once the owner exists, like a signup's.
 *   · The address is judged as an invitation that holds it for a manager would be: staff may use a
 *     reserved or blocked word, never a platform address (admin, www…) nor one already taken.
 *   · The platform worker sets the database up in a minute or so; the workspace shows "Setting up" till then.
 */

export type NewWorkspaceOptions = {
  plans: { key: string; name: string }[];
  countries: { code: string; name: string }[];
  /** ".<primary domain>[:port]", shown after the address field. */
  suffix: string;
};

export async function newWorkspaceOptions(): Promise<NewWorkspaceOptions> {
  const plans = await controlDb().plan.findMany({ where: { active: true, kind: "EDITION" }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { key: true, name: true } });
  const port = process.env.PLATFORM_PORT?.trim() ? `:${process.env.PLATFORM_PORT.trim()}` : "";
  return { plans, countries: WORLD_COUNTRIES.map((c) => ({ code: c.code, name: c.name })), suffix: `.${platformDomain()}${port}` };
}

/** 4 groups of 4 from letters and digits nobody misreads: "k7Pm-x2Rq-9Tzv-Hw3n". */
function temporaryPassword(): string {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => chars[randomInt(chars.length)]).join("")).join("-");
}

export type NewWorkspaceInput = { companyName: string; slug: string; planKey: string; ownerName: string; ownerEmail: string; country: string };
export type NewWorkspaceResult = { tenantId: string; slug: string; url: string; ownerEmail: string; temporaryPassword: string };

export async function createWorkspaceFromConsole(input: NewWorkspaceInput): Promise<NewWorkspaceResult> {
  const companyName = String(input.companyName ?? "").trim().slice(0, 120);
  const slug = String(input.slug ?? "").trim().toLowerCase();
  const ownerName = String(input.ownerName ?? "").trim().slice(0, 100);
  const ownerEmail = String(input.ownerEmail ?? "").trim().toLowerCase();
  const planKey = String(input.planKey ?? "").trim();
  if (companyName.length < 2) throw new ConsoleRefused("Enter the company's name.");
  if (!SLUG_PATTERN.test(slug)) throw new ConsoleRefused("The address takes 3–40 lower-case letters, digits or hyphens, starting and ending with a letter or digit.");
  if (ownerName.length < 2) throw new ConsoleRefused("Enter the owner's name.");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ownerEmail) || ownerEmail.length > 254) throw new ConsoleRefused("Enter the owner's email address.");
  if (!planKey) throw new ConsoleRefused("Choose a plan.");

  const password = temporaryPassword();
  const created = await startProvisioning({
    slug,
    companyName,
    ownerName,
    ownerEmail,
    ownerPasswordHash: await bcrypt.hash(password, 10),
    ownerMustChangePassword: true,
    country: String(input.country ?? "IN"),
    planKey,
    // Judged as a manager's invitation holding the address would be: reserved words allowed, platform addresses and taken names never.
    hold: { slug, skipsReserved: true, codeHash: "console:new-workspace" },
  });
  const port = process.env.PLATFORM_PORT?.trim() ? `:${process.env.PLATFORM_PORT.trim()}` : "";
  const host = `${slug}.${platformDomain()}${port}`;
  return { tenantId: created.tenantId, slug, url: `${protocolFor(host)}://${host}`, ownerEmail, temporaryPassword: password };
}
