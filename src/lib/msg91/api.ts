/**
 * MSG91's SMS API (owner, 4 Dec 2026 — docs.msg91.com): the company's templates, one template's words, and a send.
 *
 *   · **The key.** Every call carries the account's auth key in an `authkey` header. A key MSG91 doesn't know is a 401.
 *   · **Templates.** An Indian SMS goes only as a template registered with DLT, and MSG91 keeps them: `GET /flows` lists
 *     them, and `getTemplateVersions` gives one's words, its sender ID and its DLT template ID. The words mark each
 *     variable `##name##`.
 *   · **A send.** `POST /flow` with the template and, for each recipient, the number with its country code and a value
 *     for each variable by its name. MSG91 answers `{type: "success", message: <request id>}`, or `type: "error"`.
 *
 * Nothing here touches the database: the caller passes the key and gets an answer or why not, in words.
 */

const BASE = "https://control.msg91.com/api/v5";
const TIMEOUT_MS = 15_000;

export type Fetcher = typeof fetch;
export type Msg91Answer<T> = { ok: true; data: T } | { ok: false; error: string; /** MSG91 refused the key itself. */ unauthorised?: boolean };

export type Msg91Template = { id: string; name: string };
export type Msg91TemplateDetail = {
  id: string;
  name: string;
  /** The words, with `##variable##` where a value goes. */
  text: string;
  /** Each variable once, in the order it first appears. */
  variables: string[];
  senderId: string | null;
  dltTemplateId: string | null;
  /** MSG91 marks it approved and active. */
  approved: boolean;
};

const VARIABLE = /##([A-Za-z0-9_]+)##/g;

/** A template's variables, each once, in the order they first appear. Pure. */
export function templateVariables(text: string): string[] {
  const seen: string[] = [];
  for (const m of text.matchAll(VARIABLE)) if (!seen.includes(m[1])) seen.push(m[1]);
  return seen;
}

/** The words as they go: each variable replaced by its value. Pure. */
export function fillTemplate(text: string, values: Record<string, string>): string {
  return text.replace(VARIABLE, (whole, name: string) => values[name] ?? whole);
}

/** A number as MSG91 wants it: digits with the country code — a bare ten-digit number taken as India's. Null if too short. */
export function msg91Number(phone: string): string | null {
  const digits = phone.replace(/[^0-9]/g, "").replace(/^0+/, "");
  if (digits.length < 10) return null;
  return digits.length === 10 ? `91${digits}` : digits;
}

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);

/** What MSG91 said was wrong, from any of the shapes its errors come in. */
function problemIn(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const errors = b.errors;
  if (typeof errors === "string" && errors.trim()) return errors.trim();
  if (Array.isArray(errors) && errors.length) return errors.map((e) => (typeof e === "string" ? e : JSON.stringify(e))).join("; ");
  if (errors && typeof errors === "object" && !Array.isArray(errors)) {
    const first = Object.values(errors as Record<string, unknown>)[0];
    if (first) return Array.isArray(first) ? String(first[0]) : String(first);
  }
  return text(b.message) ?? text(b.msg) ?? null;
}

async function call(authKey: string, path: string, init: { method: "GET" | "POST"; body?: unknown }, fetcher: Fetcher): Promise<Msg91Answer<Record<string, unknown>>> {
  let res: Response;
  try {
    res = await fetcher(`${BASE}${path}`, {
      method: init.method,
      headers: { authkey: authKey, accept: "application/json", ...(init.body !== undefined ? { "content-type": "application/json" } : {}) },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    return { ok: false, error: "MSG91 couldn't be reached. Try again in a minute." };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  const b = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  if (res.status === 401 || res.status === 403 || String(b.code ?? "") === "401" || /unauthori[sz]ed|invalid auth ?key|authentication failure/i.test(problemIn(b) ?? "")) {
    return { ok: false, unauthorised: true, error: "MSG91 doesn't accept this auth key. Copy it again from MSG91's dashboard, under Authkey." };
  }
  if (!res.ok) return { ok: false, error: `MSG91 refused the request (${res.status})${problemIn(b) ? `: ${problemIn(b)}` : "."}` };
  const failed = b.hasError === true || /^(error|fail)/i.test(String(b.type ?? b.status ?? ""));
  if (failed) return { ok: false, error: problemIn(b) ?? "MSG91 said it couldn't do that." };
  return { ok: true, data: b };
}

/** The account's SMS templates — also how a key is checked. */
export async function listTemplates(authKey: string, fetcher: Fetcher = fetch): Promise<Msg91Answer<Msg91Template[]>> {
  const out = await call(authKey, "/flows", { method: "GET" }, fetcher);
  if (!out.ok) return out;
  const rows = Array.isArray(out.data.data) ? (out.data.data as Record<string, unknown>[]) : [];
  const templates = rows
    .map((r) => ({ id: text(r.flow_id) ?? text(r.template_id) ?? text(r.id), name: text(r.flow_name) ?? text(r.template_name) ?? text(r.name) }))
    .filter((t): t is { id: string; name: string | null } => !!t.id)
    .map((t) => ({ id: t.id, name: t.name ?? t.id }));
  return { ok: true, data: templates };
}

/** One template's words, sender and variables: its active version, else its newest. */
export async function templateDetail(authKey: string, templateId: string, fetcher: Fetcher = fetch): Promise<Msg91Answer<Msg91TemplateDetail>> {
  const out = await call(authKey, "/sms/getTemplateVersions", { method: "POST", body: { template_id: templateId } }, fetcher);
  if (!out.ok) return out.unauthorised ? out : { ok: false, error: `MSG91 has no template ${templateId}: ${out.error}` };
  const versions = Array.isArray(out.data.data) ? (out.data.data as Record<string, unknown>[]) : [];
  if (!versions.length) return { ok: false, error: `MSG91 has no template ${templateId}.` };
  const v = versions.find((x) => String(x.active_status) === "1") ?? versions[versions.length - 1];
  const words = text(v.template_data) ?? "";
  if (!words) return { ok: false, error: `MSG91's template ${templateId} has no words.` };
  return {
    ok: true,
    data: {
      id: text(v.template_id) ?? templateId,
      name: text(v.template_name) ?? templateId,
      text: words,
      variables: templateVariables(words),
      senderId: text(v.sender_id),
      dltTemplateId: text(v.DLT_ID) ?? text(v.dlt_id),
      approved: String(v.active_status ?? "1") === "1" && String(v.status ?? "1") !== "0",
    },
  };
}

/** One SMS: the template to one number, a value for each of its variables. MSG91's request id when it took it. */
export async function sendSms(
  authKey: string,
  input: { templateId: string; mobile: string; values: Record<string, string> },
  fetcher: Fetcher = fetch,
): Promise<Msg91Answer<{ requestId: string | null }>> {
  const out = await call(authKey, "/flow", { method: "POST", body: { template_id: input.templateId, short_url: "0", recipients: [{ mobiles: input.mobile, ...input.values }] } }, fetcher);
  if (!out.ok) return out;
  return { ok: true, data: { requestId: text(out.data.message) ?? text(out.data.request_id) } };
}
