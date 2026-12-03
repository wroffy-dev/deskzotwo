import { db } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { notMigratedYet } from "@/lib/not-migrated";
import { whatsappCredentials } from "@/lib/inbox/whatsapp";
import { blanksIn } from "@/lib/inbox/start-shared";
import {
  checkDraft,
  fromMeta,
  metaComponents,
  readButtons,
  readExamples,
  type ApprovedTemplate,
  type TemplateDraft,
  type TemplateStatusUpdate,
  type TemplateView,
} from "@/lib/inbox/templates-shared";

/**
 * WhatsApp message templates (owner, 27 Nov 2026 — Deskzo Inbox phase 1, docs/notes/deskzo-inbox-product-plan.md): an
 * admin writes one in Settings › Customer inbox and it goes to Meta for approval, or "Sync from Meta" brings in the ones
 * made in WhatsApp Manager. Meta's answer comes back by the `message_template_status_update` webhook on the workspace's
 * own address, and by the sync — which the settings screen runs by itself while any is waiting, since Deskzo's one address
 * for numbers connected from the WhatsApp Business app finds a workspace by number and these name only the account.
 *
 * Templates belong to a WhatsApp Business account: one connected from the WhatsApp Business app brings its account and
 * token (InboxWhatsAppLink); the inbox's own token works on the account an admin names (InboxWhatsAppAccount).
 *
 * The approved ones are what every sender picks from — the inbox's composer after 24 hours, starting a chat, campaigns
 * and workflows — and a template is sent in the language Meta approved it in (src/lib/inbox/whatsapp.ts).
 *
 * Plain, not "use server": the actions (src/actions/whatsapp-templates.ts) ask who may; check scripts call it.
 */

const GRAPH = "https://graph.facebook.com/v21.0";
const LIST_FIELDS = "id,name,language,status,category,components,rejected_reason";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export type TemplateApi = {
  create(wabaId: string, token: string, payload: Record<string, unknown>): Promise<Result<{ id: string; status: string }>>;
  edit(metaId: string, token: string, payload: Record<string, unknown>): Promise<Result>;
  list(wabaId: string, token: string): Promise<Result<{ rows: unknown[] }>>;
  remove(wabaId: string, token: string, name: string, metaId: string | null): Promise<Result>;
};

let testApi: TemplateApi | null = null;

/** For the checks: every call to Meta goes here instead. Null puts Meta back. */
export function setTestTemplateApi(api: TemplateApi | null) {
  testApi = api;
}

async function graph(url: string, token: string, init: { method?: string; body?: unknown } = {}): Promise<Result<{ data: Record<string, unknown> }>> {
  try {
    const response = await fetch(url, {
      method: init.method ?? "GET",
      headers: { Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown> & { error?: { message?: string; error_user_msg?: string } };
    if (!response.ok) return { ok: false, error: (data.error?.error_user_msg || data.error?.message || `Meta answered ${response.status}.`).slice(0, 300) };
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: `Meta couldn't be reached: ${err instanceof Error ? err.message : String(err)}`.slice(0, 300) };
  }
}

const metaApi: TemplateApi = {
  async create(wabaId, token, payload) {
    const r = await graph(`${GRAPH}/${encodeURIComponent(wabaId)}/message_templates`, token, { method: "POST", body: payload });
    if (!r.ok) return r;
    return { ok: true, id: String(r.data.id ?? ""), status: String(r.data.status ?? "PENDING").toUpperCase() };
  },
  async edit(metaId, token, payload) {
    const r = await graph(`${GRAPH}/${encodeURIComponent(metaId)}`, token, { method: "POST", body: payload });
    return r.ok ? { ok: true } : r;
  },
  async list(wabaId, token) {
    const rows: unknown[] = [];
    let url: string | null = `${GRAPH}/${encodeURIComponent(wabaId)}/message_templates?fields=${LIST_FIELDS}&limit=100`;
    for (let page = 0; url && page < 20; page++) {
      const r = await graph(url, token);
      if (!r.ok) return r;
      rows.push(...(Array.isArray(r.data.data) ? r.data.data : []));
      const next = (r.data.paging as { next?: unknown } | undefined)?.next;
      // Only Meta's own address is followed, whatever the answer says.
      url = typeof next === "string" && next.startsWith("https://graph.facebook.com/") ? next : null;
    }
    return { ok: true, rows };
  },
  async remove(wabaId, token, name, metaId) {
    const q = new URLSearchParams({ name, ...(metaId ? { hsm_id: metaId } : {}) });
    const r = await graph(`${GRAPH}/${encodeURIComponent(wabaId)}/message_templates?${q}`, token, { method: "DELETE" });
    return r.ok ? { ok: true } : r;
  },
};

const api = () => testApi ?? metaApi;

// ─── Accounts ────────────────────────────────────────────────────────────────────────────────────

export type TemplateAccount = { wabaId: string; label: string; source: "app" | "own" };

/** The WhatsApp Business accounts this workspace can make templates on, each with its token (never sent to a page). */
async function accountsWithTokens(): Promise<(TemplateAccount & { token: string | null })[]> {
  const out: (TemplateAccount & { token: string | null })[] = [];
  const links = await db.inboxWhatsAppLink
    .findMany({ orderBy: { connectedAt: "asc" }, select: { wabaId: true, tokenCipher: true, channel: { select: { name: true, displayPhone: true } } } })
    .catch(() => []);
  for (const l of links) {
    if (out.some((a) => a.wabaId === l.wabaId)) continue;
    const token = await decryptSecret(l.tokenCipher).catch(() => null);
    out.push({ wabaId: l.wabaId, label: `${l.channel.name}${l.channel.displayPhone ? ` (${l.channel.displayPhone})` : ""}`, source: "app", token });
  }
  const own = await ownAccount();
  if (own && !out.some((a) => a.wabaId === own)) {
    const credentials = await whatsappCredentials().catch(() => null);
    out.push({ wabaId: own, label: "Your own Meta app's account", source: "own", token: credentials?.token ?? null });
  }
  return out;
}

export async function templateAccounts(): Promise<TemplateAccount[]> {
  return (await accountsWithTokens()).map(({ wabaId, label, source }) => ({ wabaId, label, source }));
}

/** The account behind the inbox's own token, as an admin named it; null when none is named. */
export async function ownAccount(): Promise<string | null> {
  try {
    return (await db.inboxWhatsAppAccount.findUnique({ where: { id: "global" }, select: { wabaId: true } }))?.wabaId ?? null;
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

export async function saveOwnAccount(userId: string, wabaId: string | null): Promise<Result> {
  const id = (wabaId ?? "").trim();
  if (!id) {
    await db.inboxWhatsAppAccount.deleteMany({});
    return { ok: true };
  }
  if (!/^\d{6,30}$/.test(id)) return { ok: false, error: "Give the WhatsApp Business account ID from WhatsApp Manager — digits only." };
  await db.inboxWhatsAppAccount.upsert({ where: { id: "global" }, create: { id: "global", wabaId: id, updatedById: userId }, update: { wabaId: id, updatedById: userId } });
  return { ok: true };
}

async function tokenFor(wabaId: string): Promise<Result<{ token: string }>> {
  const account = (await accountsWithTokens()).find((a) => a.wabaId === wabaId);
  if (!account) return { ok: false, error: "That WhatsApp Business account isn't connected to this workspace." };
  if (!account.token) return { ok: false, error: account.source === "own" ? "Add the inbox's WhatsApp access token first." : "The number's connection has lost its token — connect it again from the WhatsApp Business app." };
  return { ok: true, token: account.token };
}

// ─── Templates ───────────────────────────────────────────────────────────────────────────────────

type Row = Awaited<ReturnType<typeof db.whatsAppTemplate.findFirstOrThrow>>;

function view(r: Row): TemplateView {
  return {
    id: r.id,
    wabaId: r.wabaId,
    name: r.name,
    language: r.language,
    category: r.category,
    status: r.status,
    headerFormat: r.headerFormat,
    headerText: r.headerText,
    body: r.body,
    footer: r.footer,
    buttons: readButtons(r.buttons),
    examples: readExamples(r.examples),
    rejectedReason: r.rejectedReason,
    submittedAt: r.submittedAt?.toISOString() ?? null,
    syncedAt: r.syncedAt?.toISOString() ?? null,
  };
}

export async function listTemplateViews(): Promise<TemplateView[]> {
  try {
    return (await db.whatsAppTemplate.findMany({ orderBy: [{ name: "asc" }, { language: "asc" }] })).map(view);
  } catch (err) {
    if (notMigratedYet(err)) return [];
    throw err;
  }
}

/** The approved templates every sender picks from, one per name (the first language). */
export async function approvedTemplates(): Promise<ApprovedTemplate[]> {
  try {
    const rows = await db.whatsAppTemplate.findMany({
      where: { status: "APPROVED" },
      orderBy: [{ name: "asc" }, { language: "asc" }],
      select: { name: true, language: true, category: true, body: true, headerFormat: true },
    });
    const seen = new Set<string>();
    return rows.filter((r) => !seen.has(r.name) && !!seen.add(r.name)).map((r) => ({ ...r, blanks: blanksIn(r.body) }));
  } catch (err) {
    if (notMigratedYet(err)) return [];
    throw err;
  }
}

/** The language Meta approved this template in, for sending it; null when it isn't in the list here. Never throws. */
export async function templateLanguage(name: string): Promise<string | null> {
  try {
    const row = await db.whatsAppTemplate.findFirst({ where: { name, status: "APPROVED" }, orderBy: { language: "asc" }, select: { language: true } });
    return row?.language ?? null;
  } catch {
    return null;
  }
}

/**
 * A template sent to Meta: a new one, or — with `id` — a rejected or approved one changed (Meta allows an approved
 * template's words to change once a day; its name, language and category stay).
 */
export async function submitTemplate(userId: string, input: { id?: string | null; wabaId: string; draft: unknown }): Promise<Result<{ template: TemplateView }>> {
  const checked = checkDraft(input?.draft);
  if (!checked.ok) return checked;
  const d: TemplateDraft = checked.draft;
  const existing = input?.id ? await db.whatsAppTemplate.findUnique({ where: { id: String(input.id) } }) : null;
  if (input?.id && !existing) return { ok: false, error: "That template isn't there any more — sync from Meta." };
  const wabaId = existing?.wabaId ?? String(input?.wabaId ?? "");
  const token = await tokenFor(wabaId);
  if (!token.ok) return token;
  const components = metaComponents(d);
  const now = new Date();
  const data = {
    headerFormat: d.headerText ? "TEXT" : null,
    headerText: d.headerText,
    body: d.body,
    footer: d.footer,
    buttons: d.buttons,
    examples: d.examples,
    rejectedReason: null,
    submittedAt: now,
    createdById: userId,
  };

  if (existing) {
    if (!existing.metaId) return { ok: false, error: "Meta doesn't know this template yet — sync from Meta first." };
    if (!["REJECTED", "APPROVED", "PAUSED"].includes(existing.status)) return { ok: false, error: "Meta lets a template change only once it's approved, rejected or paused." };
    if (d.name !== existing.name || d.language !== existing.language) return { ok: false, error: "A template's name and language can't change — make a new one instead." };
    if (existing.status === "APPROVED" && d.category !== existing.category) return { ok: false, error: "An approved template's category can't change." };
    const sent = await api().edit(existing.metaId, token.token, { ...(existing.status === "APPROVED" ? {} : { category: d.category }), components });
    if (!sent.ok) return sent;
    const row = await db.whatsAppTemplate.update({ where: { id: existing.id }, data: { ...data, category: d.category, status: "PENDING" } });
    return { ok: true, template: view(row) };
  }

  const clash = await db.whatsAppTemplate.findUnique({ where: { wabaId_name_language: { wabaId, name: d.name, language: d.language } }, select: { id: true } });
  if (clash) return { ok: false, error: `There's already a template called ${d.name} in that language — change that one, or choose another name.` };
  const sent = await api().create(wabaId, token.token, { name: d.name, language: d.language, category: d.category, components });
  if (!sent.ok) return sent;
  const row = await db.whatsAppTemplate.create({
    data: { ...data, wabaId, metaId: sent.id || null, name: d.name, language: d.language, category: d.category, status: sent.status || "PENDING" },
  });
  return { ok: true, template: view(row) };
}

/** Every account's templates as Meta has them now: new ones added, changed ones updated, ones gone from Meta removed. */
export async function syncTemplates(): Promise<Result<{ added: number; updated: number; removed: number; failed: string[] }>> {
  const accounts = await accountsWithTokens();
  if (accounts.length === 0) return { ok: false, error: "Connect a WhatsApp number from the WhatsApp Business app, or name your own Meta app's WhatsApp Business account, first." };
  let added = 0;
  let updated = 0;
  let removed = 0;
  const failed: string[] = [];
  for (const account of accounts) {
    if (!account.token) {
      failed.push(`${account.label}: no token`);
      continue;
    }
    const listed = await api().list(account.wabaId, account.token);
    if (!listed.ok) {
      failed.push(`${account.label}: ${listed.error}`);
      continue;
    }
    const now = new Date();
    const keep = new Set<string>();
    for (const raw of listed.rows) {
      const t = fromMeta(raw);
      if (!t) continue;
      keep.add(`${t.name}|${t.language}`);
      const { name, language, ...rest } = t;
      const data = { ...rest, metaId: rest.metaId || null, syncedAt: now };
      const before = await db.whatsAppTemplate.findUnique({ where: { wabaId_name_language: { wabaId: account.wabaId, name, language } }, select: { id: true } });
      await db.whatsAppTemplate.upsert({
        where: { wabaId_name_language: { wabaId: account.wabaId, name, language } },
        create: { wabaId: account.wabaId, name, language, ...data },
        update: data,
      });
      if (before) updated++;
      else added++;
    }
    const gone = (await db.whatsAppTemplate.findMany({ where: { wabaId: account.wabaId }, select: { id: true, name: true, language: true } })).filter((r) => !keep.has(`${r.name}|${r.language}`));
    if (gone.length) {
      await db.whatsAppTemplate.deleteMany({ where: { id: { in: gone.map((r) => r.id) } } });
      removed += gone.length;
    }
  }
  return { ok: true, added, updated, removed, failed };
}

/** A template deleted at Meta, then here. Meta won't take its name again for 30 days. */
export async function deleteTemplate(id: string): Promise<Result<{ name: string }>> {
  const row = await db.whatsAppTemplate.findUnique({ where: { id: String(id ?? "") } });
  if (!row) return { ok: false, error: "That template isn't there any more." };
  if (row.metaId || row.status !== "DRAFT") {
    const token = await tokenFor(row.wabaId);
    if (!token.ok) return token;
    const gone = await api().remove(row.wabaId, token.token, row.name, row.metaId);
    if (!gone.ok) return gone;
  }
  // Meta deletes every language of a name at once; so does this.
  await db.whatsAppTemplate.deleteMany({ where: { wabaId: row.wabaId, name: row.name } });
  return { ok: true, name: row.name };
}

/** Meta's word on templates, from the webhook: each matched by its id, else its account, name and language. */
export async function applyTemplateUpdates(updates: TemplateStatusUpdate[]): Promise<number> {
  let applied = 0;
  for (const u of updates) {
    const where = u.metaId
      ? { OR: [{ metaId: u.metaId }, { wabaId: u.wabaId, name: u.name, ...(u.language ? { language: u.language } : {}) }] }
      : { wabaId: u.wabaId, name: u.name, ...(u.language ? { language: u.language } : {}) };
    try {
      if (u.status === "DELETED") {
        applied += (await db.whatsAppTemplate.deleteMany({ where })).count;
        continue;
      }
      applied += (await db.whatsAppTemplate.updateMany({ where, data: { status: u.status, rejectedReason: u.status === "REJECTED" ? u.reason : null, syncedAt: new Date() } })).count;
    } catch (err) {
      if (notMigratedYet(err)) return applied;
      throw err;
    }
  }
  return applied;
}
