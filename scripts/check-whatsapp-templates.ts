/**
 * WhatsApp message templates (owner, 27 Nov 2026 — Deskzo Inbox phase 1; src/lib/inbox/templates.ts) and WhatsApp's
 * receipts for campaign messages.
 *
 *   1. Meta's rules, said before anything is sent: name, language, category, blanks and their samples, header, footer,
 *      buttons. Meta's shapes read: the template list, and the status webhook.
 *   2. A template sent to Meta for approval, kept as waiting; the same name and language refused; Meta's approval by
 *      webhook; the approved list every sender picks from, in the language Meta approved.
 *   3. Changing one: an approved one's category stays, its words go back to waiting.
 *   4. Syncing: what WhatsApp Manager has comes in, what it no longer has goes.
 *   5. Deleting, at Meta and here, every language of the name.
 *   6. WhatsApp's delivered and read receipts for a campaign's message: kept once, never moving back.
 *   7. Every sender is offered the approved templates, and the actions ask who may.
 *
 * Nothing is sent to Meta (a stand-in answers every call). On the local database, every row named ZZPROBE_WATPL or on
 * its WhatsApp Business account, removed in a finally.
 *
 *   npm run check:whatsapp-templates
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { directClient } from "../src/lib/tenancy/direct-client";

const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

const db = directClient();
const TAG = "ZZPROBE_WATPL";
const WABA = "880000000799";
const PHONE = "990000000799";

let failures = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (!pass) failures += 1;
};
const section = (t: string) => console.log(`\n— ${t} —\n`);
const refusedWith = (r: { ok: boolean; error?: string }, words: RegExp) => !r.ok && words.test(r.error ?? "");

async function cleanup() {
  await db.whatsAppTemplate.deleteMany({ where: { wabaId: WABA } });
  const channels = await db.inboxChannel.findMany({ where: { OR: [{ name: { startsWith: TAG } }, { phoneNumberId: PHONE }] }, select: { id: true } });
  await db.inboxChannel.deleteMany({ where: { id: { in: channels.map((c) => c.id) } } });
  await db.marketingMessage.deleteMany({ where: { token: { startsWith: TAG } } });
  await db.company.deleteMany({ where: { name: { startsWith: TAG } } });
}

const good = { name: "zz_order_update", language: "en", category: "UTILITY", headerText: "Your order", body: "Hi {{1}}, your order {{2}} has shipped. Thank you.", footer: "Deskzo", buttons: [{ type: "QUICK_REPLY", text: "Thanks" }, { type: "URL", text: "Track it", url: "https://example.com/track" }], examples: ["Priya", "DZ-1042"] };

async function main() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const shared = require("../src/lib/inbox/templates-shared") as typeof import("../src/lib/inbox/templates-shared");
  const templates = require("../src/lib/inbox/templates") as typeof import("../src/lib/inbox/templates");
  const server = require("../src/lib/inbox/server") as typeof import("../src/lib/inbox/server");
  const { encryptSecret } = require("../src/lib/crypto") as typeof import("../src/lib/crypto");
  /* eslint-enable @typescript-eslint/no-require-imports */

  section("1. Meta's rules, before anything is sent");
  const draft = shared.checkDraft(good);
  ok("a good template is taken", draft.ok);
  const bad = (patch: Record<string, unknown>, words: RegExp, label: string) => ok(label, refusedWith(shared.checkDraft({ ...good, ...patch }), words), shared.checkDraft({ ...good, ...patch }));
  bad({ name: "Order Update!" }, /lower case/, "a name with capitals and spaces is lower-cased into a name Meta takes");
  ok("  …and lower-cased, it's taken", shared.checkDraft({ ...good, name: "Order_Update" }).ok);
  bad({ name: "order update" }, /lower case/, "a name with a space is refused");
  bad({ language: "English" }, /language/, "a language that isn't Meta's code is refused");
  bad({ category: "AUTHENTICATION" }, /Marketing or Utility/, "authentication templates aren't made here");
  bad({ body: "Hi {{1}}, your order {{3}} has shipped. Thanks" }, /\{\{2\}\} isn't there/, "a blank skipped is refused");
  bad({ body: "{{1}}, your order has shipped" }, /starts or ends with a blank/, "a message starting with a blank is refused");
  bad({ body: "Your order has shipped, {{1}}", examples: ["Priya"] }, /starts or ends with a blank/, "a message ending with a blank is refused");
  bad({ body: "Hi {{name}}, your order has shipped. Thanks" }, /numbers only/, "a named blank is refused");
  bad({ examples: ["Priya"] }, /sample for \{\{2\}\}/, "a blank without a sample is refused");
  bad({ headerText: "Order {{1}}" }, /header can't have a blank/, "a blank in the header is refused");
  bad({ footer: "x".repeat(61) }, /footer to 60/, "a long footer is refused");
  bad({ buttons: [{ type: "URL", text: "Open", url: "http://example.com" }] }, /https/, "a website button that isn't https is refused");
  bad({ buttons: [{ type: "PHONE_NUMBER", text: "Call", phone: "98765 43210" }] }, /country code/, "a call button without the country code is refused");
  bad({ buttons: [{ type: "PHONE_NUMBER", text: "Call", phone: "+919876543210" }, { type: "PHONE_NUMBER", text: "Call 2", phone: "+919876543211" }] }, /One call button/, "two call buttons are refused");
  bad({ buttons: [{ type: "QUICK_REPLY", text: "Yes" }, { type: "URL", text: "Open", url: "https://example.com" }, { type: "QUICK_REPLY", text: "No" }] }, /together/, "reply buttons split by a link are refused");
  bad({ buttons: [{ type: "QUICK_REPLY", text: "x".repeat(26) }] }, /25 characters/, "a long button is refused");
  if (draft.ok) {
    const components = shared.metaComponents(draft.draft);
    const body = components.find((c) => c.type === "BODY") as { text: string; example?: { body_text: string[][] } } | undefined;
    ok("Meta's form: header, body with its samples, footer, buttons", components.map((c) => c.type).join(",") === "HEADER,BODY,FOOTER,BUTTONS" && JSON.stringify(body?.example?.body_text) === JSON.stringify([["Priya", "DZ-1042"]]), components);
  }
  const listed = shared.fromMeta({ id: "77", name: "zz_photo_offer", language: "hi", status: "APPROVED", category: "MARKETING", components: [{ type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "Namaste {{1}}", example: { body_text: [["Priya"]] } }, { type: "BUTTONS", buttons: [{ type: "PHONE_NUMBER", text: "Call", phone_number: "+919876543210" }] }] });
  ok("Meta's listed template is read: image header, body, samples, a call button", listed?.headerFormat === "IMAGE" && listed.body === "Namaste {{1}}" && listed.examples[0] === "Priya" && listed.buttons[0]?.type === "PHONE_NUMBER", listed);
  ok("  one with no body is left out", shared.fromMeta({ id: "1", name: "x", language: "en", components: [] }) === null);
  const updates = shared.parseTemplateUpdates({ object: "whatsapp_business_account", entry: [{ id: WABA, changes: [{ field: "message_template_status_update", value: { event: "REJECTED", message_template_id: 123, message_template_name: "zz_x", message_template_language: "en", reason: "INVALID_FORMAT" } }, { field: "messages", value: {} }] }] });
  ok("Meta's status webhook is read, other changes left alone", updates.length === 1 && updates[0]!.status === "REJECTED" && updates[0]!.metaId === "123" && updates[0]!.reason === "INVALID_FORMAT" && updates[0]!.wabaId === WABA, updates);

  await cleanup();
  const calls: { op: string; args: unknown[] }[] = [];
  let listAnswer: unknown[] = [];
  templates.setTestTemplateApi({
    async create(...args) {
      calls.push({ op: "create", args });
      return { ok: true, id: `meta-${calls.length}`, status: "PENDING" };
    },
    async edit(...args) {
      calls.push({ op: "edit", args });
      return { ok: true };
    },
    async list(...args) {
      calls.push({ op: "list", args });
      return { ok: true, rows: listAnswer };
    },
    async remove(...args) {
      calls.push({ op: "remove", args });
      return { ok: true };
    },
  });

  try {
    const channel = await db.inboxChannel.create({ data: { kind: "WHATSAPP", name: `${TAG} number`, phoneNumberId: PHONE, displayPhone: "+91 99000 00799" } });
    await db.inboxWhatsAppLink.create({ data: { channelId: channel.id, wabaId: WABA, tokenCipher: await encryptSecret("EAAzzprobeTemplatesToken") } });

    section("2. Sent to Meta, approved, offered");
    ok("the number's account is one templates can be made on", (await templates.templateAccounts()).some((a) => a.wabaId === WABA && a.source === "app"));
    const notOurs = await templates.submitTemplate("zz", { wabaId: "123456789", draft: good });
    ok("an account this workspace hasn't connected is refused", refusedWith(notOurs, /isn't connected/), notOurs);
    const sent = await templates.submitTemplate("zz", { wabaId: WABA, draft: good });
    ok("sent to Meta and kept as waiting, with Meta's id", sent.ok && sent.template.status === "PENDING" && sent.template.name === "zz_order_update", sent);
    const created = calls.find((c) => c.op === "create");
    ok("  Meta was asked on the right account, with the number's own token", created?.args[0] === WABA && created?.args[1] === "EAAzzprobeTemplatesToken" && (created?.args[2] as { name?: string })?.name === "zz_order_update");
    ok("the same name and language again is refused", refusedWith(await templates.submitTemplate("zz", { wabaId: WABA, draft: good }), /already a template/));
    ok("a waiting one isn't offered to senders", !(await templates.approvedTemplates()).some((t) => t.name === "zz_order_update"));
    const metaId = sent.ok ? (await db.whatsAppTemplate.findUnique({ where: { id: sent.template.id } }))!.metaId : null;
    await templates.applyTemplateUpdates([{ wabaId: WABA, metaId, name: "zz_order_update", language: "en", status: "APPROVED", reason: null }]);
    const offered = (await templates.approvedTemplates()).find((t) => t.name === "zz_order_update");
    ok("Meta's approval by webhook: offered to senders, with its 2 blanks", offered?.blanks === 2 && offered.language === "en", offered);
    await db.whatsAppTemplate.update({ where: { id: sent.ok ? sent.template.id : "" }, data: { language: "en_GB" } });
    ok("  sent in the language Meta approved it in", (await templates.templateLanguage("zz_order_update")) === "en_GB");
    await db.whatsAppTemplate.update({ where: { id: sent.ok ? sent.template.id : "" }, data: { language: "en" } });
    ok("  a name not in the list has no language here (the workspace's is used)", (await templates.templateLanguage("zz_not_here")) === null);

    section("3. Changing one");
    const id = sent.ok ? sent.template.id : "";
    ok("an approved one's category can't change", refusedWith(await templates.submitTemplate("zz", { id, wabaId: WABA, draft: { ...good, category: "MARKETING" } }), /category can't change/));
    ok("its name can't change", refusedWith(await templates.submitTemplate("zz", { id, wabaId: WABA, draft: { ...good, name: "zz_other" } }), /name and language can't change/));
    const changed = await templates.submitTemplate("zz", { id, wabaId: WABA, draft: { ...good, body: "Hello {{1}}, order {{2}} is on its way. Thank you." } });
    ok("its words changed: sent to Meta by its id, waiting again", changed.ok && changed.template.status === "PENDING" && calls.some((c) => c.op === "edit" && c.args[0] === metaId), changed);
    ok("  a waiting one can't change again until Meta answers", refusedWith(await templates.submitTemplate("zz", { id, wabaId: WABA, draft: good }), /only once it's approved, rejected or paused/));
    await templates.applyTemplateUpdates([{ wabaId: WABA, metaId, name: "zz_order_update", language: "en", status: "REJECTED", reason: "INVALID_FORMAT" }]);
    const rejected = await db.whatsAppTemplate.findUnique({ where: { id } });
    ok("Meta's rejection by webhook keeps its reason", rejected?.status === "REJECTED" && rejected.rejectedReason === "INVALID_FORMAT");

    section("4. Syncing from Meta");
    await db.whatsAppTemplate.create({ data: { wabaId: WABA, name: "zz_gone_at_meta", language: "en", category: "UTILITY", status: "APPROVED", body: "Bye {{1}} now", metaId: "999" } });
    listAnswer = [
      { id: metaId, name: "zz_order_update", language: "en", status: "APPROVED", category: "UTILITY", components: [{ type: "BODY", text: "Hello {{1}}, order {{2}} is on its way. Thank you." }] },
      { id: "88", name: "zz_from_manager", language: "hi", status: "APPROVED", category: "MARKETING", components: [{ type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "Namaste {{1}}, offer inside." }] },
      { id: "89", name: "Not A Template", language: "en", components: [{ type: "BODY", text: "x" }] },
    ];
    const synced = await templates.syncTemplates();
    const after = await db.whatsAppTemplate.findMany({ where: { wabaId: WABA }, orderBy: { name: "asc" } });
    ok("one made in WhatsApp Manager comes in, one changed is updated, one gone is removed", synced.ok && synced.added === 1 && synced.updated === 1 && synced.removed === 1 && after.map((r) => r.name).join(",") === "zz_from_manager,zz_order_update", { synced, names: after.map((r) => r.name) });
    ok("  the approved status and words are Meta's now", after.find((r) => r.name === "zz_order_update")?.status === "APPROVED" && after.find((r) => r.name === "zz_from_manager")?.headerFormat === "IMAGE");

    section("5. Deleting");
    await db.whatsAppTemplate.create({ data: { wabaId: WABA, name: "zz_order_update", language: "hi", category: "UTILITY", status: "APPROVED", body: "Namaste {{1}} ji", metaId: "91" } });
    const gone = await templates.deleteTemplate(id);
    ok("deleted at Meta by name and id, and here in every language", gone.ok && calls.some((c) => c.op === "remove" && c.args[2] === "zz_order_update" && c.args[3] === metaId) && (await db.whatsAppTemplate.count({ where: { wabaId: WABA, name: "zz_order_update" } })) === 0, gone);

    section("6. WhatsApp's receipts for a campaign's message");
    const company = await db.company.create({ data: { name: `${TAG} customer`, normalizedName: `${TAG.toLowerCase()} customer`, createdById: (await db.user.findFirstOrThrow({ select: { id: true } })).id }, select: { id: true } });
    const message = await db.marketingMessage.create({ data: { token: `${TAG}-1`, companyId: company.id, channel: "WHATSAPP", body: "x", scheduledFor: new Date(), status: "SENT", providerMessageId: "wamid.zzcampaign1", sentAt: new Date() }, select: { id: true } });
    await server.applyWhatsAppStatus({ id: "wamid.zzcampaign1", status: "DELIVERED", error: null });
    await server.applyWhatsAppStatus({ id: "wamid.zzcampaign1", status: "DELIVERED", error: null });
    const delivered = await db.marketingMessage.findUnique({ where: { id: message.id }, select: { status: true, events: { select: { type: true } } } });
    ok("delivered: the message says so, and its event is kept once though Meta sent it twice", delivered?.status === "DELIVERED" && delivered.events.length === 1 && delivered.events[0]!.type === "DELIVERED", delivered);
    await server.applyWhatsAppStatus({ id: "wamid.zzcampaign1", status: "READ", error: null });
    await server.applyWhatsAppStatus({ id: "wamid.zzcampaign1", status: "DELIVERED", error: null });
    const read = await db.marketingMessage.findUnique({ where: { id: message.id }, select: { status: true, events: { select: { type: true } } } });
    ok("read counts as opened, and a late 'delivered' doesn't move it back", read?.status === "OPENED" && read.events.some((e) => e.type === "OPEN"), read);
  } finally {
    templates.setTestTemplateApi(null);
    await cleanup();
    ok("everything named for this check is gone", (await db.whatsAppTemplate.count({ where: { wabaId: WABA } })) === 0 && (await db.inboxChannel.count({ where: { phoneNumberId: PHONE } })) === 0);
  }

  section("7. Every sender, and who may");
  const src = (p: string) => readFileSync(p, "utf8");
  ok("the inbox's composer after 24 hours offers the approved ones", /list="inbox-approved-templates"/.test(src("src/components/inbox/inbox-app.tsx")));
  ok("starting a chat's settings add an approved one", /Add an approved template/.test(src("src/components/inbox/whatsapp-start-settings.tsx")));
  ok("campaigns, quick messages and payment reminders offer them", ["src/components/marketing/template-editor.tsx", "src/components/settings/message-templates.tsx", "src/components/settings/payment-collection-settings.tsx"].every((p) => /<ApprovedTemplateList id=/.test(src(p))));
  ok("the inbox and campaign senders send in the approved language", /templateLanguage\(message\.template\.name\)/.test(src("src/lib/inbox/whatsapp.ts")) && /approvedIn \?\? language/.test(src("src/lib/marketing/providers/whatsapp.ts")));
  ok("the workspace's webhook takes Meta's template updates", /applyTemplateUpdates\(parseTemplateUpdates\(body\)\)/.test(src("src/app/api/inbox/public/whatsapp/route.ts")));
  const actions = src("src/actions/whatsapp-templates.ts");
  ok("making, syncing, deleting and the account need settings.manage, and not while viewing as somebody", /can\(user\.id, "settings\.manage"\)/.test(actions) && /refuseWhileViewingAs/.test(actions) && (actions.match(/await admin\(\)/g) ?? []).length === 4);
}

main()
  .then(() => {
    console.log(failures ? `\n${failures} check(s) failed.` : "\nAll WhatsApp template checks passed.");
    process.exit(failures ? 1 : 0);
  })
  .catch(async (err) => {
    console.error(err);
    templates_cleanup().finally(() => process.exit(1));
  });

async function templates_cleanup() {
  await cleanup().catch(() => undefined);
}
