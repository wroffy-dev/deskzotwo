import Papa from "papaparse";
import type { SuppressionReason } from "@prisma/client";
import { db } from "@/lib/db";
import { parseEmailAddress } from "@/lib/email-verification";
import { TOPICS } from "@/lib/marketing/topics";
import { workspaceClock } from "@/lib/time/workspace";

/**
 * The old system's unsubscribes, bounces and complaints, brought across (owner, 28 Nov 2026 — the DPDP toolkit: "upload
 * the old system's unsubscribes" when moving to Deskzo, the step migrations most often miss). Each address goes on the
 * suppression list — never mailed again, whatever list it turns up on — and a contact Deskzo has at it is unsubscribed
 * from every topic. An unsubscribe or complaint already here is never softened by a bounce.
 */

export const MAX_OLD_UNSUBSCRIBES = 50_000;

export type OldUnsubscribesResult = { addresses: number; unsubscribed: number; bounced: number; complained: number; invalid: number; contacts: number };

const EMAIL_HEADING = /^(e-?mail|email ?address|e-?mail id|address|subscriber|contact)$/i;
const REASON_HEADING = /^(reason|status|type|event)$/i;

/** What a row's reason column says, in the old system's words: a bounce, a complaint, or (by default) an unsubscribe. */
export function reasonOf(word: string | undefined): SuppressionReason {
  const w = String(word ?? "").toLowerCase();
  if (/bounce|invalid|undeliver|hard/.test(w)) return "HARD_BOUNCE";
  if (/complain|spam|abuse/.test(w)) return "COMPLAINT";
  return "UNSUBSCRIBED";
}

/** Reads the file: one address a row, the reason where there's a column for it. */
export function parseOldUnsubscribes(text: string): { rows: { email: string; reason: SuppressionReason }[]; invalid: number; error?: string } {
  const parsed = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ""), { header: true, skipEmptyLines: "greedy", transformHeader: (h) => h.trim() });
  const headers = parsed.meta.fields ?? [];
  const emailCol = headers.find((h) => EMAIL_HEADING.test(h)) ?? (headers.length === 1 ? headers[0] : undefined);
  if (!emailCol) return { rows: [], invalid: 0, error: "No email column — name it Email, or upload a file with one column of addresses." };
  const reasonCol = headers.find((h) => REASON_HEADING.test(h));
  const seen = new Map<string, SuppressionReason>();
  let invalid = 0;
  for (const raw of parsed.data) {
    const parts = parseEmailAddress(String(raw[emailCol] ?? ""));
    const email = parts ? `${parts.local}@${parts.domain}` : null;
    if (!email) {
      invalid += 1;
      continue;
    }
    const reason = reasonOf(reasonCol ? raw[reasonCol] : undefined);
    // The strongest of an address's rows: a complaint over an unsubscribe over a bounce.
    const was = seen.get(email);
    const rank = (r: SuppressionReason) => (r === "COMPLAINT" ? 3 : r === "UNSUBSCRIBED" ? 2 : 1);
    if (!was || rank(reason) > rank(was)) seen.set(email, reason);
  }
  if (seen.size > MAX_OLD_UNSUBSCRIBES) return { rows: [], invalid, error: `That's over ${MAX_OLD_UNSUBSCRIBES.toLocaleString("en-IN")} addresses — split the file.` };
  return { rows: [...seen].map(([email, reason]) => ({ email, reason })), invalid };
}

export async function importOldUnsubscribes(text: string, fileName: string, userId: string): Promise<{ ok: true; data: OldUnsubscribesResult } | { ok: false; error: string }> {
  const parsed = parseOldUnsubscribes(text);
  if (parsed.error) return { ok: false, error: parsed.error };
  if (!parsed.rows.length) return { ok: false, error: "No addresses in that file." };
  const now = new Date();
  const day = (await workspaceClock()).today(now);
  const note = `From the old system's list "${fileName.slice(0, 120)}", brought across on ${day}.`;
  const out: OldUnsubscribesResult = { addresses: parsed.rows.length, unsubscribed: 0, bounced: 0, complained: 0, invalid: parsed.invalid, contacts: 0 };

  const existing = new Map(
    (await db.suppression.findMany({ where: { scope: "EMAIL", value: { in: parsed.rows.map((r) => r.email) } }, select: { value: true, reason: true } })).map((s) => [s.value, s.reason]),
  );
  for (const r of parsed.rows) {
    if (r.reason === "COMPLAINT") out.complained += 1;
    else if (r.reason === "UNSUBSCRIBED") out.unsubscribed += 1;
    else out.bounced += 1;
    const was = existing.get(r.email);
    // Their own "no" already here stays; a bounce never softens it.
    if (was === "UNSUBSCRIBED" || was === "COMPLAINT") continue;
    if (was) await db.suppression.update({ where: { scope_value: { scope: "EMAIL", value: r.email } }, data: { reason: r.reason, note } });
    else await db.suppression.create({ data: { scope: "EMAIL", value: r.email, reason: r.reason, note, createdById: userId } });
  }

  // The people they were: unsubscribed from every topic, as they asked the old system.
  const asked = parsed.rows.filter((r) => r.reason !== "HARD_BOUNCE").map((r) => r.email);
  for (let i = 0; i < asked.length; i += 500) {
    const contacts = await db.contact.findMany({ where: { OR: asked.slice(i, i + 500).map((email) => ({ email: { equals: email, mode: "insensitive" as const } })) }, select: { id: true } });
    for (const c of contacts) {
      for (const topic of TOPICS) {
        await db.contactConsent.upsert({
          where: { contactId_channel_topic: { contactId: c.id, channel: "EMAIL", topic: topic.key } },
          create: { contactId: c.id, channel: "EMAIL", topic: topic.key, status: "UNSUBSCRIBED", source: "IMPORT", evidence: `Unsubscribed in the old system. ${note}`, capturedById: userId, withdrawnAt: now },
          update: { status: "UNSUBSCRIBED", withdrawnAt: now, evidence: `Unsubscribed in the old system. ${note}` },
        });
      }
    }
    out.contacts += contacts.length;
  }
  return { ok: true, data: out };
}
