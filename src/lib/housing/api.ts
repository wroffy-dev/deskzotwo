import { createHmac } from "node:crypto";
import type { LeadPayload } from "@/lib/lead-capture/intake";
import { emailOf, phoneOf, readDate as readIstDate } from "@/lib/magicbricks/api";

export { emailOf, phoneOf };

/**
 * Housing.com's two ways to a CRM (owner, 4 Dec 2026). No database and no network of its own: server.ts fetches and
 * keeps.
 *
 *   · Its lead API, as Housing.com's "Developer's CRM Integration Document" gives it:
 *       GET leads.housing.com/api/v0/get-builder-leads?start_date=…&end_date=…&current_time=…&hash=…&id=…
 *     - The three times are epoch seconds.
 *     - `id` is the ID Housing.com gives the account on registration. Housing.com says it isn't a secret.
 *     - `hash` is the HMAC-SHA256 of current_time, under the API key Housing.com issues, in hex.
 *     - A wrong hash is refused with a 401. So is a request more than fifteen minutes old by Housing.com's clock.
 *     - A missing or malformed parameter gets a 422.
 *     - Each lead carries lead_name, lead_phone, lead_email (which may be empty), project_id, project_name, locality and
 *       lead_date (epoch). It carries no id of its own.
 *   · Push: Housing.com's team points the account at an address the CRM gives, with the secret in the address. NeoDove's
 *     and LeadSquared's connectors work this way. Its format isn't published, so it's read loosely, as JSON or a form,
 *     by the same names.
 *
 * The document doesn't say how the list is wrapped, nor any limit on the window. So an answer is read for its records
 * wherever they sit, and each read asks for a day at most, inside the week LeadSquared's connector allows.
 */

export const PULL_URL = "https://leads.housing.com/api/v0/get-builder-leads";
export const PULL_EVERY_MS = 15 * 60_000;
export const MIN_GAP_MS = 5 * 60_000;
/** How far back a read catches up: a week, inside what LeadSquared's connector allows. */
export const MAX_HISTORY_MS = 7 * 86_400_000;
/** Each read starts this far before the last one ended, for an enquiry Housing.com lists a little late. Repeats are dropped. */
export const OVERLAP_MS = 15 * 60_000;
/** The longest window one read asks for, and the first read's: the last day. */
export const WINDOW_MS = 86_400_000;

/**
 * The window the next read asks for. It starts a little before the last read ended and runs a day at most, up to now.
 * The first read covers the last day. A read far behind starts at most a week back.
 */
export function nextWindow(pulledThrough: Date | null, now: Date): { from: Date; to: Date } {
  const start = pulledThrough ? pulledThrough.getTime() - OVERLAP_MS : now.getTime() - WINDOW_MS;
  const from = Math.min(Math.max(start, now.getTime() - MAX_HISTORY_MS), now.getTime());
  return { from: new Date(from), to: new Date(Math.min(from + WINDOW_MS, now.getTime())) };
}

/** A moment as Housing.com wants it: whole epoch seconds, as text. */
export const epochOf = (at: Date) => String(Math.floor(at.getTime() / 1000));

/** The request's signature: HMAC-SHA256 of the current time (epoch seconds, as text) under the API key, in hex. */
export const hashOf = (apiKey: string, currentTime: string) => createHmac("sha256", apiKey).update(currentTime).digest("hex");

/** The address one read asks, signed for `now`. */
export function pullUrl(profileId: string, apiKey: string, from: Date, to: Date, now: Date): string {
  const u = new URL(PULL_URL);
  const t = epochOf(now);
  u.searchParams.set("start_date", epochOf(from));
  u.searchParams.set("end_date", epochOf(to));
  u.searchParams.set("current_time", t);
  u.searchParams.set("hash", hashOf(apiKey, t));
  u.searchParams.set("id", profileId);
  return u.toString();
}

/** The account's ID, as Housing.com issues it (a number, in its example). Null when it can't be one. */
export function readProfileId(input: string): string | null {
  const v = String(input ?? "").trim();
  return /^[A-Za-z0-9_.-]{1,64}$/.test(v) ? v : null;
}

/** The API key: printable, no spaces. Housing.com doesn't say more about its form. Null when it can't be one. */
export function readApiKey(input: string): string | null {
  const v = String(input ?? "").trim();
  return /^[\x21-\x7e]{8,300}$/.test(v) ? v : null;
}

/** The last four of a key, to show which one is kept. */
export const keyHint = (key: string) => `••••${key.slice(-4)}`;

/** One enquiry, however it came. Strings are "" where Housing.com left the field out. */
export type HcEnquiry = {
  /** Housing.com's own id for it, when it sends one (the lead API doesn't). Shown, not relied on. */
  leadId: string;
  name: string;
  phone: string;
  email: string;
  projectId: string;
  project: string;
  locality: string;
  city: string;
  message: string;
  /** What it's for, as sent: buy, rent and so on. */
  serviceType: string;
  budget: string;
  at: Date | null;
  /** Anything else it carried, by its own name. Kept in the lead's description. */
  extra: [string, string][];
};

type Field = Exclude<keyof HcEnquiry, "extra">;

/**
 * The names each field is known by: the lead API's own first, then names a push might use. Matched whatever their
 * case, with "_", "-" and spaces ignored. A field inside an object is matched by its full name first ("contact" +
 * "phone"), then its own.
 */
const FIELDS: Record<Field, string[]> = {
  leadId: ["leadid", "enquiryid", "queryid"],
  name: ["leadname", "name", "customername", "contactname", "fullname", "username", "buyername"],
  phone: ["leadphone", "phone", "mobile", "mobileno", "mobilenumber", "phoneno", "phonenumber", "contactnumber", "contactphone", "customerphone", "leadmobile", "userphone"],
  email: ["leademail", "email", "emailid", "emailaddress", "contactemail", "customeremail", "useremail"],
  projectId: ["projectid", "propertyid", "listingid"],
  project: ["projectname", "project", "propertyname", "listingname"],
  locality: ["locality", "localityname", "projectlocality"],
  city: ["city", "cityname"],
  message: ["message", "msg", "query", "remark", "remarks", "comment", "comments", "requirement"],
  serviceType: ["servicetype", "enquirytype", "leadtype", "type"],
  budget: ["pricerange", "budget", "budgetrange", "price"],
  at: ["leaddate", "leadcreatedtime", "createdat", "createdtime", "created", "date", "time", "submittedat"],
};
/**
 * Never kept, even in the description. That covers the account's own ID, the request's signature and times, and
 * anything that could be a secret. A bare "id" is the account's ID in Housing.com's request, so a lead's id is only
 * taken by a name that says so.
 */
const IGNORED = new Set([
  ...["id", "profileid", "hash", "signature", "currenttime", "startdate", "enddate", "key", "apikey", "token", "secret", "password", "uuid", "integrationuuid"],
  // A wrapper's own bookkeeping, nothing about the enquiry.
  ...["status", "success", "ok", "code", "count", "total"],
]);

const norm = (name: string) => name.toLowerCase().replace(/[_\-\s.]/g, "");
const FIELD_OF = new Map<string, Field>();
for (const [field, names] of Object.entries(FIELDS) as [Field, string[]][]) for (const n of names) FIELD_OF.set(n, field);
const CONTACT: ReadonlySet<Field | null> = new Set<Field | null>(["name", "phone", "email"]);

type Entry = { label: string; field: Field | null; value: string };

/** An object's fields, its own first, then those of the objects inside it, one level down. */
function entriesOf(o: Record<string, unknown>): Entry[] {
  const own: Entry[] = [];
  const inner: Entry[] = [];
  for (const [k, v] of Object.entries(o)) {
    if (v === null || v === undefined) continue;
    if (typeof v !== "object") {
      const n = norm(k);
      if (!IGNORED.has(n)) own.push({ label: k, field: FIELD_OF.get(n) ?? null, value: String(v).trim() });
      continue;
    }
    if (Array.isArray(v)) continue;
    for (const [k2, v2] of Object.entries(v as Record<string, unknown>)) {
      if (v2 === null || v2 === undefined || typeof v2 === "object") continue;
      const joined = norm(k) + norm(k2);
      if (FIELD_OF.has(joined)) inner.push({ label: `${k}.${k2}`, field: FIELD_OF.get(joined)!, value: String(v2).trim() });
      else if (!IGNORED.has(norm(k2)) && !IGNORED.has(joined)) inner.push({ label: `${k}.${k2}`, field: FIELD_OF.get(norm(k2)) ?? null, value: String(v2).trim() });
    }
  }
  return [...own, ...inner].filter((e) => e.value);
}

const hasContact = (o: Record<string, unknown>) => entriesOf(o).some((e) => CONTACT.has(e.field));

/**
 * A date as Housing.com might send one: epoch seconds, as the lead API does, or milliseconds, or an ISO time with its
 * zone. Anything else is read as IST. Nothing before 2010.
 */
export function readDate(value: string): Date | null {
  const v = String(value ?? "").trim();
  let at: Date | null;
  if (/^\d{9,10}(\.\d+)?$/.test(v)) at = new Date(Math.floor(Number(v) * 1000));
  else if (/^\d{12,13}$/.test(v)) at = new Date(Number(v));
  else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i.test(v)) at = new Date(v.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  else at = readIstDate(v);
  return at && !Number.isNaN(at.getTime()) && at.getTime() >= EARLIEST ? at : null;
}
const EARLIEST = Date.UTC(2010, 0, 1);

/**
 * One enquiry from its fields: one record of the lead API's answer, or a pushed one. `fillIn` (a push address's query
 * string) only fills what the fields lack. Null when nothing in it is a name, a number or an email.
 */
export function enquiryOf(fields: Record<string, unknown>, fillIn: Record<string, unknown> = {}): HcEnquiry | null {
  const out: HcEnquiry = { leadId: "", name: "", phone: "", email: "", projectId: "", project: "", locality: "", city: "", message: "", serviceType: "", budget: "", at: null, extra: [] };
  let dated = "";
  for (const e of [...entriesOf(fields), ...entriesOf(fillIn)]) {
    if (e.field === "at") dated ||= e.value;
    else if (e.field) {
      if (!out[e.field]) out[e.field] = e.value.slice(0, e.field === "message" ? 4000 : 300);
    } else if (out.extra.length < 12 && !out.extra.some(([k]) => k === e.label)) out.extra.push([e.label.slice(0, 40), e.value.slice(0, 300)]);
  }
  out.at = dated ? readDate(dated) : null;
  if (!/^[A-Za-z0-9_.:-]{1,64}$/.test(out.leadId)) out.leadId = "";
  return out.name || out.phone || out.email ? out : null;
}

/** The most records one answer is read for. LeadSquared's connector takes 4,000 at once. */
export const MAX_LISTED = 5000;

/**
 * Every record in a JSON answer, wherever it sits: a bare list, or a list inside a wrapper such as { data: [...] },
 * { leads: [...] }, or one lead on its own. A record is an object carrying a name, a number or an email. `listed`
 * counts the objects found in lists, so that a list of things that aren't leads can be told from an empty one.
 */
export function recordsOfJson(body: unknown): { records: Record<string, unknown>[]; listed: number } {
  const records: Record<string, unknown>[] = [];
  let listed = 0;
  const walk = (v: unknown, depth: number, inList: boolean) => {
    if (depth > 6 || records.length >= MAX_LISTED) return;
    if (Array.isArray(v)) {
      for (const x of v) walk(x, depth + 1, true);
      return;
    }
    if (!v || typeof v !== "object") return;
    if (inList) listed += 1;
    const o = v as Record<string, unknown>;
    if (hasContact(o)) {
      records.push(o);
      return;
    }
    for (const x of Object.values(o)) if (x && typeof x === "object") walk(x, depth + 1, false);
  };
  walk(body, 0, false);
  return { records, listed };
}

export type PullAnswer =
  | { kind: "leads"; enquiries: HcEnquiry[] }
  | { kind: "none" }
  /** The ID or key is wrong. Or the request reached Housing.com too late: this server's clock is out. */
  | { kind: "bad-key"; message: string }
  | { kind: "error"; message: string };

const KEY_WORDS = /invalid\s*(api\s*)?key|invalid\s*hash|hash\s*(mismatch|invalid|is\s*invalid)|unauthori[sz]ed|not\s*authori[sz]ed|access\s*denied|forbidden|authentication|invalid\s*(profile|id)\b|delayed/i;
const ERROR_WORDS = /error|exception|fail|invalid|denied|not\s*allowed|too\s*many|required|missing/i;
const NO_LEADS = /no\s+(record|data|lead|enquir(y|ie))s?\s*(found|available)?/i;

/** What a JSON answer says in words: its message, error, detail or status, at the top. */
function wordsOf(json: unknown): string {
  if (typeof json === "string") return json.replace(/\s+/g, " ").trim().slice(0, 200);
  if (!json || typeof json !== "object" || Array.isArray(json)) return "";
  const o = json as Record<string, unknown>;
  const out: string[] = [];
  for (const k of ["message", "msg", "error", "errors", "detail", "reason", "description", "status"]) {
    const v = o[k];
    if (typeof v === "string") out.push(v);
    else if (v && typeof v === "object" && !Array.isArray(v) && typeof (v as Record<string, unknown>).message === "string") out.push((v as Record<string, string>).message);
  }
  return out.join(" — ").replace(/\s+/g, " ").trim().slice(0, 200);
}

/** Whether a JSON answer says it failed in so many words: success false, an error status, an error set. */
function saysFailed(json: unknown): boolean {
  if (!json || typeof json !== "object" || Array.isArray(json)) return false;
  const o = json as Record<string, unknown>;
  if (o.success === false || o.ok === false || o.error === true) return true;
  if (typeof o.status === "string" && /^(error|fail(ed|ure)?)$/i.test(o.status)) return true;
  if (typeof o.status === "number" && o.status >= 400) return true;
  return typeof o.error === "string" && o.error.trim() !== "";
}

/**
 * What a lead API answer says. Anything that isn't one is an error, never "none", so that no window is passed over.
 * That covers a page, something that isn't JSON, nothing at all, and a list Deskzo can't read.
 */
export function readPullAnswer(status: number, body: string): PullAnswer {
  const text = String(body ?? "").trim();
  const said = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  let json: unknown = undefined;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  const words = json === undefined ? said : wordsOf(json);
  if (status === 401 || status === 403) return { kind: "bad-key", message: words };
  if (status === 422) return { kind: "error", message: `Housing.com called the request incomplete (422)${words ? ` — ${words}` : ""}.` };
  if (status >= 400) return { kind: "error", message: `Housing.com answered ${status}${words ? ` — ${words}` : ""}.` };
  if (!text) return { kind: "error", message: "Housing.com answered with nothing." };
  if (json === undefined) {
    if (KEY_WORDS.test(said) && !said.startsWith("<")) return { kind: "bad-key", message: said };
    return { kind: "error", message: text.startsWith("<") ? "Housing.com answered with a page, not its lead API's answer." : `Housing.com answered with something that isn't JSON${said ? ` — ${said}` : ""}.` };
  }
  const { records, listed } = recordsOfJson(json);
  const enquiries = records.map((r) => enquiryOf(r)).filter((e): e is HcEnquiry => e !== null);
  if (enquiries.length) return { kind: "leads", enquiries };
  if (KEY_WORDS.test(words)) return { kind: "bad-key", message: words };
  if (listed > 0) return { kind: "error", message: `Housing.com listed ${listed} ${listed === 1 ? "thing" : "things"} Deskzo couldn't read as leads${words ? ` — ${words}` : ""}.` };
  if (saysFailed(json) || (ERROR_WORDS.test(words) && !NO_LEADS.test(words))) return { kind: "error", message: words || "Housing.com said the read failed." };
  return { kind: "none" };
}

/** The enquiry's kind, for the lead's source line: a project's enquiry says so, and anything else is an enquiry. */
export const kindLabel = (e: Pick<HcEnquiry, "project" | "projectId">) => (e.project || e.projectId ? "Project enquiry" : "Enquiry");

/** A number Housing.com hid ("98XXXXXX10"): there, but not one to call. */
export const maskedPhone = (value: string) => /\d/.test(value ?? "") && /[xX*•]{2,}/.test(value ?? "");

const clip = (v: string, max: number) => (v ?? "").trim().slice(0, max);

/** The name Housing.com's enquirers go by when it sent none. */
const NO_NAME = "Housing.com Enquirer";

/**
 * One enquiry as the lead capture's payload (src/lib/lead-capture/intake.ts), the same intake a website's enquiry goes
 * through. The project, or the locality, is what it's interested in. Anything without a field of its own goes in the
 * message.
 */
export function leadPayloadOf(e: HcEnquiry): LeadPayload {
  const about = clip(e.project, 200) || (e.locality ? `Property in ${clip(e.locality, 150)}` : "");
  const lines = [
    `${kindLabel(e)} on Housing.com${e.leadId ? ` (${clip(e.leadId, 64)})` : ""}.`,
    e.projectId ? `Project ID: ${clip(e.projectId, 40)}` : "",
    e.locality ? `Locality: ${clip(e.locality, 200)}` : "",
    e.serviceType ? `Service type: ${clip(e.serviceType, 60)}` : "",
    e.budget ? `Budget: ${clip(e.budget, 100)}` : "",
    ...e.extra.map(([k, v]) => `${k}: ${v}`),
  ].filter(Boolean);
  const said = clip(e.message, 4000).replace(/\r\n?/g, "\n").replace(/[\t\b]/g, " ").trim();
  return {
    name: clip(e.name, 120) || NO_NAME,
    email: emailOf(e.email),
    phone: phoneOf(e.phone).slice(0, 20),
    company: "",
    city: clip(e.city, 80),
    state: "",
    pincode: "",
    country: "India",
    product_interest: about,
    message: [said, lines.join("\n")].filter(Boolean).join("\n\n").slice(0, 5000),
    source: "HOUSING",
  } as LeadPayload;
}

const IST_OFFSET_MS = 330 * 60_000;
/** A moment's date in India: "2026-12-04". */
export const istDate = (at: Date) => new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

/**
 * What makes an enquiry the same one when it comes again: who asked (number, email and name), about which project,
 * and the day in IST. The day is the enquiry's own, or the day it reached us. The lead API sends no id, a push may
 * send one, and the same enquiry both ways in is one, so no id goes in. Nor does the time or what they wrote, since a
 * push may carry what a read doesn't.
 */
export function fingerprintSource(e: HcEnquiry, receivedAt: Date): string {
  return JSON.stringify([
    phoneOf(e.phone) || clip(e.phone, 40).replace(/\s+/g, ""),
    emailOf(e.email),
    clip(e.name, 120).toLowerCase(),
    (clip(e.project, 200) || clip(e.projectId, 40)).toLowerCase(),
    istDate(e.at ?? receivedAt),
  ]);
}

/** The most enquiries one push is read for. */
export const MAX_PUSHED = 50;

/**
 * What Housing.com pushed, as the enquiries in it: JSON (one, a list, or a wrapper), a form, or only the address's
 * query string. None when nothing in it is one. Where the body carries one enquiry, the query string fills in what it
 * lacks.
 */
export function readPushBody(raw: string, query: URLSearchParams): HcEnquiry[] {
  const text = String(raw ?? "").trim();
  const fromQuery: Record<string, string> = {};
  for (const [k, v] of query) if (!(k in fromQuery)) fromQuery[k] = v;
  let records: Record<string, unknown>[] = [];
  if (text.startsWith("{") || text.startsWith("[")) {
    try {
      records = recordsOfJson(JSON.parse(text)).records.slice(0, MAX_PUSHED);
    } catch {
      records = [];
    }
  } else if (text.includes("=")) {
    const form: Record<string, string> = {};
    for (const [k, v] of new URLSearchParams(text)) if (!(k in form)) form[k] = v;
    records = [form];
  }
  const out = records.length === 1 ? [enquiryOf(records[0], fromQuery)] : records.length ? records.map((r) => enquiryOf(r)) : [enquiryOf(fromQuery)];
  return out.filter((e): e is HcEnquiry => e !== null);
}
