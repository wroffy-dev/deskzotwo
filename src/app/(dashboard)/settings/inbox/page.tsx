import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { planGate } from "@/components/settings/module-disabled-notice";
import { InboxSettings } from "@/components/inbox/inbox-settings";
import { WhatsAppStartSettings } from "@/components/inbox/whatsapp-start-settings";
import { readStartSettings } from "@/lib/inbox/start-chat";
import { can } from "@/lib/authz/resolve";
import { db } from "@/lib/db";
import { assignablePeople, inboxSettings } from "@/lib/inbox/server";
import { blockedCustomers, savedReplies } from "@/lib/inbox/team";
import { channelSettings, type InboxKind } from "@/lib/inbox/settings";
import { channelPagesState } from "@/lib/inbox/knowledge";
import { countKnowledgeForCustomers } from "@/lib/ai-knowledge/store";
import { aiService } from "@/lib/ai/gateway";
import { currentUser } from "@/lib/session";
import { protocolFor } from "@/lib/tenancy/host";
import { metaAppForPage } from "@/lib/inbox/meta-app";
import { WhatsAppTemplates } from "@/components/inbox/whatsapp-templates";
import { approvedTemplates, listTemplateViews, ownAccount, templateAccounts } from "@/lib/inbox/templates";

/**
 * Settings › Customer inbox (owner, 24 Oct 2026; src/lib/inbox): the website bubbles and WhatsApp numbers
 * conversations come in on, each with its bot's set answers and whether new customers become leads, and
 * the workspace's WhatsApp credentials and webhook. No secret is sent to the page — only whether one is set.
 */
export default async function InboxSettingsPage() {
  const gate = await planGate("inbox", "Customer inbox");
  if (gate) return gate;
  const user = await currentUser();
  if (!user || !(await can(user.id, "settings.manage"))) notFound();

  const host = (await headers()).get("host") ?? "";
  const origin = `${protocolFor(host)}://${host}`;
  const [channels, settings, people, provider, ai, replies, blocks, knowledgeForCustomers, links, businessApp] = await Promise.all([
    db.inboxChannel.findMany({ orderBy: { createdAt: "asc" }, include: { _count: { select: { conversations: true } } } }),
    inboxSettings(),
    assignablePeople(),
    db.messagingProvider.findFirst({ where: { kind: "WHATSAPP", key: "whatsapp_cloud", enabled: true }, select: { id: true, secretCipher: true } }),
    // Where Deskzo AI's answers would go, said before anybody switches them on; null until staff route the feature.
    aiService("inbox.answer").catch(() => null),
    savedReplies(),
    blockedCustomers(),
    // How many AI Knowledge files the bot may answer customers from (security audit, 11 Nov 2026 — SEC-46).
    countKnowledgeForCustomers(),
    // The numbers connected from the WhatsApp Business app — asked on their own: none before the migration.
    db.inboxWhatsAppLink.findMany({ select: { channelId: true } }).catch(() => []),
    metaAppForPage(),
  ]);
  const [templates, templateAccountList, own, approved] = await Promise.all([listTemplateViews(), templateAccounts(), ownAccount(), approvedTemplates()]);
  const fromApp = new Set(links.map((l) => l.channelId));
  const read = channels.map((c) => ({ c, settings: channelSettings(c.settings, c.kind as InboxKind) }));
  const chargedIds = [...new Set(read.map((r) => r.settings.bot.ai.chargedTo).filter((v): v is string => !!v))];
  // What each website channel's AI has read of its site (owner, 31 Oct 2026).
  const pagesRead = new Map(await Promise.all(read.map(async (r) => [r.c.id, r.c.kind === "WEB" ? await channelPagesState(r.c.id) : null] as const)));
  const charged = new Map((await db.user.findMany({ where: { id: { in: chargedIds } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-text">Customer inbox</h1>
        <p className="mt-1 text-sm text-muted">
          Website chats and WhatsApp messages, answered from one inbox. Each channel has a bot that answers from your own set answers and hands over to a person.
        </p>
      </div>
      <InboxSettings
        origin={origin}
        people={people}
        savedReplies={replies}
        blocks={blocks}
        knowledgeForCustomers={knowledgeForCustomers}
        ai={ai ? { model: ai.model, residency: ai.residency, noTraining: ai.noTraining } : null}
        channels={read.map(({ c, settings: s }) => ({
          id: c.id,
          kind: c.kind as InboxKind,
          name: c.name,
          active: c.active,
          publicKey: c.publicKey,
          phoneNumberId: c.phoneNumberId,
          displayPhone: c.displayPhone,
          ownerUserId: c.ownerUserId,
          fromApp: fromApp.has(c.id),
          settings: s,
          conversations: c._count.conversations,
          aiChargedTo: s.bot.ai.chargedTo ? (charged.get(s.bot.ai.chargedTo) ?? "somebody who has left") : null,
          pagesRead: pagesRead.get(c.id) ?? null,
        }))}
        businessApp={!!businessApp}
        whatsapp={{
          webhookUrl: `${origin}/api/inbox/public/whatsapp`,
          verifyToken: settings.whatsappVerifyToken,
          hasAppSecret: !!settings.whatsappAppSecretCipher,
          hasToken: !!settings.whatsappTokenCipher,
          providerToken: !!provider?.secretCipher,
          language: settings.whatsappLanguage ?? "",
        }}
      />
      {/* Templates made here and sent to Meta, or synced from WhatsApp Manager (owner, 27 Nov 2026 — Deskzo Inbox phase 1). */}
      <WhatsAppTemplates initial={templates} accounts={templateAccountList} ownAccount={own} />
      {/* Starting WhatsApp chats from a lead or contact: off until switched on here (owner, 27 Nov 2026). */}
      <WhatsAppStartSettings initial={await readStartSettings()} approved={approved} />
    </div>
  );
}
