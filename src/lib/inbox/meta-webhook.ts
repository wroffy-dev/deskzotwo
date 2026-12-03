import { moduleAvailableForTenant } from "@/lib/modules-access";
import { applyWhatsAppStatus, receiveWhatsApp, receiveWhatsAppEcho } from "@/lib/inbox/server";
import { parseWebhook, type InboundWhatsApp, type WhatsAppEcho, type WhatsAppStatus } from "@/lib/inbox/whatsapp";
import { runAsTenant } from "@/lib/tenancy/resolve";
import type { Tenant } from "@/lib/tenancy/state";

/**
 * What Deskzo's one WhatsApp address does with a signed call from Meta (src/app/api/inbox/public/meta): its messages,
 * receipts and phone-app replies sorted by the number each is on, and each number's taken to its own workspace, as
 * that workspace. A number no workspace has is dropped; a workspace held (switched off, restoring) has Meta try again
 * later; one without the inbox in its plan takes it and drops it, as its own address does.
 */

export type MetaDelivery = { retry: null | "held" | "failed"; delivered: number; dropped: number };

type Batch = { messages: InboundWhatsApp[]; statuses: WhatsAppStatus[]; echoes: WhatsAppEcho[] };

export async function deliverMetaWebhook(
  body: unknown,
  deps: { tenantFor: (phoneNumberId: string) => Promise<Tenant | null>; held: (tenant: Tenant) => boolean; heard?: (phoneNumberId: string) => Promise<void> },
): Promise<MetaDelivery> {
  const { messages, statuses, echoes } = parseWebhook(body);
  const byNumber = new Map<string, Batch>();
  const batch = (id: string) => byNumber.get(id) ?? byNumber.set(id, { messages: [], statuses: [], echoes: [] }).get(id)!;
  for (const m of messages) batch(m.phoneNumberId).messages.push(m);
  for (const e of echoes) batch(e.phoneNumberId).echoes.push(e);
  for (const st of statuses) if (st.phoneNumberId) batch(st.phoneNumberId).statuses.push(st);

  const outcome: MetaDelivery = { retry: null, delivered: 0, dropped: 0 };
  for (const [phoneNumberId, b] of byNumber) {
    const count = b.messages.length + b.echoes.length + b.statuses.length;
    const tenant = await deps.tenantFor(phoneNumberId).catch(() => null);
    if (!tenant) {
      outcome.dropped += count;
      continue;
    }
    if (deps.held(tenant)) {
      outcome.retry = "held";
      continue;
    }
    try {
      await runAsTenant(tenant, async () => {
        // Signed, but the inbox isn't in its plan (or is switched off): taken, and dropped, so Meta stops retrying.
        if (!(await moduleAvailableForTenant("inbox"))) {
          outcome.dropped += count;
          return;
        }
        for (const m of b.messages) await receiveWhatsApp(m);
        for (const e of b.echoes) await receiveWhatsAppEcho(e);
        for (const st of b.statuses) await applyWhatsAppStatus(st);
        outcome.delivered += count;
      });
      void deps.heard?.(phoneNumberId);
    } catch (err) {
      console.error(`[inbox] a WhatsApp delivery for ${tenant.slug} couldn't be kept; Meta will retry`, err instanceof Error ? err.message : err);
      outcome.retry = outcome.retry ?? "failed";
    }
  }
  return outcome;
}
