import { db } from "@/lib/db";
import { ApiError } from "@/lib/api/handler";
import type { ApiActor } from "@/lib/api/actor";
import { needModule } from "@/lib/api/v1/shared";
import { readLead } from "@/lib/api/v1/leads";
import { mayReadContacts, readCompany, readContact } from "@/lib/api/v1/companies";
import { readTicket } from "@/lib/api/v1/work";
import { readInvoice } from "@/lib/api/v1/sales";
import { hookEventOf, type HookEventKey } from "@/lib/api/hooks/events";

/**
 * What a REST hook posts (src/lib/api/hooks), and what GET /api/v1/events answers — one shape for both, so a Zap's
 * sample is what it will be sent:
 *
 *   { "id": "<the occurrence>", "event": "lead.won", "occurred_at": "…", "data": { the record }, "from"?, "to"? }
 *
 * `data` is the record exactly as the API's own read gives it to the key's person (src/lib/api/v1) — called here inside
 * that person's API call (src/lib/api/actor.ts), so what reaches them, the field masking and the scopes decide what is
 * in it, as they do for GET /api/v1/leads/{ref}. A record the person can't see isn't posted at all.
 *
 * `id` is the automation event's for Automate's events, so each stage move is its own; for a new contact or company,
 * the record's own id — it is made once.
 */

export type HookOccurrence = {
  id: string;
  event: HookEventKey;
  occurred_at: string;
  data: Record<string, unknown>;
  from?: StageAt;
  to?: StageAt;
};

type StageAt = { status: string; stage: { id: string; key: string; name: string } | null; pipeline_id: string | null };

type AutomatePayload = {
  lead?: { id?: string };
  ticket?: { id?: string };
  document?: { id?: string };
  from?: { stageId?: string | null; status?: string; pipelineId?: string | null };
  to?: { stageId?: string | null; status?: string; pipelineId?: string | null };
};

/** The record an occurrence is about — from Automate's payload where it carries one, else the row it was recorded for. */
export function recordIdOf(event: HookEventKey, recordId: string, payload: unknown): string {
  const p = (payload ?? {}) as AutomatePayload;
  if (event.startsWith("lead.")) return p.lead?.id ?? recordId.split(/[>@]/)[0]!;
  if (event === "ticket.created") return p.ticket?.id ?? recordId;
  if (event === "invoice.paid") return p.document?.id ?? recordId;
  return recordId;
}

/**
 * The record as the key's person reads it through the API, or null when it doesn't reach them: gone, outside what they
 * may see, or its module closed to them. Only inside `runAsApiActor` (the API's own readers ask `requireUser`).
 */
export async function recordFor(event: HookEventKey, recordId: string, actor: ApiActor): Promise<Record<string, unknown> | null> {
  const kind = hookEventOf(event);
  if (!kind) return null;
  try {
    await needModule(kind.module, actor.userId, kind.moduleName);
    switch (kind.record) {
      case "lead":
        return (await readLead(actor.userId, recordId, { contactDetails: mayReadContacts(actor.scopes) })) as Record<string, unknown>;
      case "contact":
        return (await readContact(actor.userId, recordId)) as Record<string, unknown>;
      case "company":
        return (await readCompany(actor.userId, recordId, { withContacts: mayReadContacts(actor.scopes) })) as Record<string, unknown>;
      case "ticket":
        return (await readTicket(recordId)) as Record<string, unknown>;
      case "invoice":
        return (await readInvoice(recordId)) as Record<string, unknown>;
    }
  } catch (err) {
    // Not found, or not theirs: the API's own refusals. Anything else is a real failure, for the caller to see.
    if (err instanceof ApiError && (err.status === 404 || err.status === 403)) return null;
    throw err;
  }
}

/** A lead move's from and to, with the stages named — Automate's payload has only their ids. */
async function stagesOf(payload: AutomatePayload): Promise<{ from?: StageAt; to?: StageAt }> {
  if (!payload.from && !payload.to) return {};
  const ids = [payload.from?.stageId, payload.to?.stageId].filter((id): id is string => !!id);
  const stages = ids.length ? await db.leadStage.findMany({ where: { id: { in: ids } }, select: { id: true, key: true, label: true } }) : [];
  const named = new Map(stages.map((s) => [s.id, { id: s.id, key: s.key, name: s.label }]));
  const at = (side: AutomatePayload["from"]): StageAt | undefined =>
    side ? { status: String(side.status ?? ""), stage: side.stageId ? (named.get(side.stageId) ?? null) : null, pipeline_id: side.pipelineId ?? null } : undefined;
  return { from: at(payload.from), to: at(payload.to) };
}

/** One occurrence, as posted and as listed — or null when its record doesn't reach the key's person. */
export async function occurrenceFor(
  source: { id: string; event: HookEventKey; recordId: string; payload: unknown; occurredAt: Date },
  actor: ApiActor,
): Promise<HookOccurrence | null> {
  const data = await recordFor(source.event, recordIdOf(source.event, source.recordId, source.payload), actor);
  if (!data) return null;
  const moves = source.event === "lead.stage_changed" || source.event === "lead.won" ? await stagesOf((source.payload ?? {}) as AutomatePayload) : {};
  return { id: source.id, event: source.event, occurred_at: source.occurredAt.toISOString(), data, ...moves };
}
