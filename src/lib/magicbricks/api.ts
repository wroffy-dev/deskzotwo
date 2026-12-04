import type { LeadPayload } from "@/lib/lead-capture/intake";
import { parseXml, type XmlNode } from "@/lib/xml/read";

/**
 * MagicBricks' two ways to a CRM (owner, 4 Dec 2026). MagicBricks publishes no documentation of either; this follows
 * what CRMs that connect it say (LeadSquared's MagicBricks connector, Anarock's and Brixi's guides, and others). Plain
 * and client-safe: no database, no network of its own — server.ts fetches and keeps.
 *
 *   · The Pull API: MagicBricks' team gives the account a key — or the whole "Pull API URL" with it — for
 *     rating.magicbricks.com/mbRating/download.xml?key=…&startDate=YYYYMMDD&endDate=YYYYMMDD&startTime=HHMMSS&endTime=HHMMSS.
 *     It answers XML. Its element names aren't published; one CRM's mapping names id, name, mobile, email, msg, address,
 *     city and subject.
 *   · Push: the account manager points MagicBricks at an address the CRM gives, the secret in the address. Its fields
 *     aren't published either; connectors quote name, mobile, email, remark, project, pid, source and responsetype, as
 *     query parameters or a form.
 *
 * So both are read the same, loosely: a record is whatever carries a name, a number or an email, and each field is found
 * by the names MagicBricks has been seen to use. What isn't recognised is kept in the lead's description, not lost.
 * Neither MagicBricks' limits nor its time zone are published; times are IST, as for every Indian portal, and reads keep
 * to a day at a time, as every connector does.
 */

export const DEFAULT_PULL_URL = "http://rating.magicbricks.com/mbRating/download.xml";
export const PULL_EVERY_MS = 15 * 60_000;
export const MIN_GAP_MS = 5 * 60_000;
/** How far back a read catches up — MagicBricks publishes no limit, so a week, which every connector stays inside. */
export const MAX_HISTORY_MS = 7 * 86_400_000;
/** Each read starts this far before the last one ended, for an enquiry MagicBricks lists a little late. Repeats are dropped. */
export const OVERLAP_MS = 15 * 60_000;

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000;
const pad = (n: number) => String(n).padStart(2, "0");

/** A moment's IST date and clock, as the Pull API wants them: "20261204", "153000". */
export function istParts(at: Date): { date: string; time: string } {
  const t = new Date(at.getTime() + IST_OFFSET_MS);
  return {
    date: `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}`,
    time: `${pad(t.getUTCHours())}${pad(t.getUTCMinutes())}${pad(t.getUTCSeconds())}`,
  };
}

/** The IST midnight that starts the day a moment falls in. */
export function istMidnight(at: Date): Date {
  const local = at.getTime() + IST_OFFSET_MS;
  return new Date(local - (((local % DAY_MS) + DAY_MS) % DAY_MS) - IST_OFFSET_MS);
}

/**
 * The window the next read asks for: one IST day at most, since the Pull API takes one date. From a little before the
 * last read ended — never back into a day already read to its end — to the end of that day or now. The first read is
 * today's; a read far behind starts at most a week back.
 */
export function nextWindow(pulledThrough: Date | null, now: Date): { from: Date; to: Date } {
  let start: number;
  if (!pulledThrough) start = istMidnight(now).getTime();
  else {
    const day = istMidnight(pulledThrough).getTime();
    start = pulledThrough.getTime() - day >= DAY_MS - 1000 ? day + DAY_MS : Math.max(pulledThrough.getTime() - OVERLAP_MS, day);
  }
  const from = Math.min(Math.max(start, now.getTime() - MAX_HISTORY_MS), now.getTime());
  const dayEnd = istMidnight(new Date(from)).getTime() + DAY_MS - 1000;
  return { from: new Date(from), to: new Date(Math.max(from, Math.min(dayEnd, now.getTime()))) };
}

/**
 * What the admin pasted — the Pull API URL MagicBricks' team shared, or the key alone — as the address and key to read
 * with. Only MagicBricks' own hosts are accepted, so the address can't be pointed anywhere else. Null when it's neither.
 */
export function readKeyInput(input: string): { base: string; key: string } | null {
  const raw = String(input ?? "").trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) {
    let u: URL;
    try {
      u = new URL(raw);
    } catch {
      return null;
    }
    const host = u.hostname.toLowerCase();
    if (host !== "magicbricks.com" && !host.endsWith(".magicbricks.com")) return null;
    // Read as written, not as a form: a "+" in the key is a "+", not a space.
    const written = /[?&]key=([^&#]*)/i.exec(u.search)?.[1] ?? "";
    let key = written;
    try {
      key = decodeURIComponent(written).trim();
    } catch {
      return null;
    }
    if (!/^[A-Za-z0-9+/=_.-]{8,300}$/.test(key)) return null;
    // Whatever else the URL carries stays; the key and the window are set on each read.
    const base = new URL(`${u.protocol}//${u.host}${u.pathname}`);
    for (const [k, v] of u.searchParams) if (!/^(key|startdate|enddate|starttime|endtime)$/i.test(k)) base.searchParams.append(k, v);
    return { base: base.toString(), key };
  }
  // A key on its own, as MagicBricks emails it — sometimes still URL-encoded (it ends "%3D" for "=").
  let key = raw;
  try {
    key = decodeURIComponent(raw);
  } catch {
    key = raw;
  }
  return /^[A-Za-z0-9+/=_.-]{8,300}$/.test(key) ? { base: DEFAULT_PULL_URL, key } : null;
}

/** The last four of a key, to show which one is kept. */
export const keyHint = (key: string) => `••••${key.slice(-4)}`;

export function pullUrl(base: string, key: string, from: Date, to: Date): string {
  const u = new URL(base);
  const a = istParts(from);
  const b = istParts(to);
  u.searchParams.set("key", key);
  u.searchParams.set("startDate", a.date);
  u.searchParams.set("endDate", a.date);
  u.searchParams.set("startTime", a.time);
  u.searchParams.set("endTime", b.time);
  return u.toString();
}

/** One enquiry, however it came. Strings are "" where MagicBricks left the field out. */
export type MbEnquiry = {
  /** MagicBricks' own id for it, when it sends one. */
  id: string;
  name: string;
  phone: string;
  email: string;
  message: string;
  city: string;
  address: string;
  project: string;
  subject: string;
  propertyId: string;
  /** responsetype, as sent — "lead", or a call or chat. */
  kind: string;
  source: string;
  at: Date | null;
  /** Anything else it carried, by its own name — kept in the lead's description. */
  extra: [string, string][];
};

/** The names each field has been seen under. Matched whatever their case, with "_" and "-" ignored. */
const FIELDS: Record<Exclude<keyof MbEnquiry, "extra" | "at">, string[]> & { at: string[] } = {
  id: ["id", "leadid", "queryid", "responseid", "enquiryid", "rid", "uid"],
  name: ["name", "contactname", "buyername", "fullname", "custname", "customername", "username"],
  phone: ["mobile", "mobileno", "mobilenumber", "phone", "phoneno", "phonenumber", "contactno", "contactnumber", "contact", "isdmobile"],
  email: ["email", "emailid", "mail", "emailaddress"],
  message: ["msg", "message", "remark", "remarks", "query", "comment", "comments", "requirement"],
  city: ["city", "cityname"],
  address: ["address", "locality", "location"],
  project: ["project", "projectname", "propertyname"],
  subject: ["subject", "title", "heading"],
  propertyId: ["pid", "propid", "propertyid", "projectid"],
  kind: ["responsetype", "leadtype", "type"],
  source: ["source"],
  at: ["date", "datetime", "time", "createdate", "created", "createdon", "receivedon", "leaddate", "enquirydate", "querydate", "responsedate"],
};
/** Never kept, even in the description: the account's own id, and anything that could be a secret. */
const IGNORED = new Set(["account", "key", "token", "password", "pswd", "secret"]);

const norm = (name: string) => name.toLowerCase().replace(/[_\-\s]/g, "");
const FIELD_OF = new Map<string, keyof typeof FIELDS>();
for (const [field, names] of Object.entries(FIELDS) as [keyof typeof FIELDS, string[]][]) for (const n of names) FIELD_OF.set(n, field);
const CONTACT_NAMES = new Set([...FIELDS.name, ...FIELDS.phone, ...FIELDS.email]);

/** A date MagicBricks might write — "2026-12-04 10:15:00", "04/12/2026 10:15 AM", "20261204 101500" — as IST. */
export function readDate(value: string): Date | null {
  const v = (value ?? "").trim();
  let y: string, mo: string, d: string, h = "0", mi = "0", s = "0", ap = "";
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?/i.exec(v);
  if (m) [, y, mo, d, h = "0", mi = "0", s = "0", ap = ""] = m;
  else if ((m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?/i.exec(v))) [, d, mo, y, h = "0", mi = "0", s = "0", ap = ""] = m;
  else if ((m = /^(\d{4})(\d{2})(\d{2})(?:[ T]?(\d{2})(\d{2})(\d{2}))?$/.exec(v))) [, y, mo, d, h = "0", mi = "0", s = "0"] = m;
  else return null;
  let hour = Number(h);
  if (ap) hour = (hour % 12) + (/pm/i.test(ap) ? 12 : 0);
  const at = new Date(`${y}-${pad(Number(mo))}-${pad(Number(d))}T${pad(hour)}:${pad(Number(mi))}:${pad(Number(s))}+05:30`);
  return Number.isNaN(at.getTime()) || Number(mo) > 12 || Number(d) > 31 ? null : at;
}

const clip = (v: string, max: number) => (v ?? "").trim().slice(0, max);

/** One enquiry from its fields, by name — a pushed form, query string or JSON, or one record of the Pull API's XML. */
export function enquiryOf(fields: Record<string, unknown>): MbEnquiry | null {
  const out: MbEnquiry = { id: "", name: "", phone: "", email: "", message: "", city: "", address: "", project: "", subject: "", propertyId: "", kind: "", source: "", at: null, extra: [] };
  let dated = "";
  for (const [rawName, rawValue] of Object.entries(fields)) {
    if (rawValue === null || rawValue === undefined || typeof rawValue === "object") continue;
    const value = String(rawValue).trim();
    const name = norm(rawName);
    if (!value || IGNORED.has(name)) continue;
    const field = FIELD_OF.get(name);
    if (field === "at") dated ||= value;
    else if (field) {
      if (!out[field]) out[field] = value.slice(0, field === "message" ? 4000 : 300);
    } else if (out.extra.length < 12) out.extra.push([rawName.slice(0, 40), value.slice(0, 300)]);
  }
  out.at = dated ? readDate(dated) : null;
  if (!/^[A-Za-z0-9_.:-]{1,64}$/.test(out.id)) out.id = "";
  return out.name || out.phone || out.email ? out : null;
}

/** A pushed body's fields: a JSON object (or the first of a list, or the object inside a wrapper), as name → value. */
export function fieldsOfJson(body: unknown): Record<string, unknown> | null {
  const pick = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
  const top = Array.isArray(body) ? pick(body[0]) : pick(body);
  if (!top) return null;
  if (Object.keys(top).some((k) => CONTACT_NAMES.has(norm(k)))) return top;
  for (const v of Object.values(top)) {
    const inner = Array.isArray(v) ? pick(v[0]) : pick(v);
    if (inner && Object.keys(inner).some((k) => CONTACT_NAMES.has(norm(k)))) return inner;
  }
  return null;
}

/** An element's own leaf children and attributes, as name → text. */
function flat(node: XmlNode): Record<string, string> {
  const out: Record<string, string> = { ...node.attrs };
  for (const c of node.children) if (!c.children.length && !(c.name in out)) out[c.name] = c.text.trim();
  return out;
}

/** Every record in an XML answer: the deepest elements whose own children carry a name, a number or an email. */
export function recordsOf(root: XmlNode): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  const isRecord = (n: XmlNode) => n.children.some((c) => !c.children.length && CONTACT_NAMES.has(norm(c.name))) || Object.keys(n.attrs).some((k) => CONTACT_NAMES.has(norm(k)));
  const walk = (n: XmlNode) => {
    for (const c of n.children) walk(c);
    if (isRecord(n)) out.push(flat(n));
  };
  walk(root);
  return out;
}

export type PullAnswer =
  | { kind: "leads"; enquiries: MbEnquiry[] }
  | { kind: "none" }
  /** The key is wrong, expired or withdrawn. */
  | { kind: "bad-key"; message: string }
  | { kind: "error"; message: string };

const KEY_WORDS = /invalid\s*key|key\s*(is\s*)?(invalid|expired|not\s*valid|missing)|unauthori[sz]ed|not\s*authori[sz]ed|access\s*denied|forbidden|authentication/i;
const ERROR_WORDS = /error|exception|fail|invalid|denied|not\s*allowed|too\s*many/i;
const textAll = (n: XmlNode): string => [n.text, ...n.children.map(textAll)].join(" ").replace(/\s+/g, " ").trim();

/** What a Pull API answer says. Anything that isn't an XML answer — a page, nothing — is an error, never "none", so no window is passed over. */
export function readPullAnswer(status: number, body: string): PullAnswer {
  const text = String(body ?? "").trim();
  const said = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  if (status === 401 || status === 403) return { kind: "bad-key", message: said || `MagicBricks answered ${status}.` };
  if (status >= 400) return { kind: "error", message: `MagicBricks answered ${status}${said ? ` — ${said}` : ""}.` };
  if (!text) return { kind: "error", message: "MagicBricks answered with nothing." };
  if (!text.startsWith("<")) return KEY_WORDS.test(text) ? { kind: "bad-key", message: said } : { kind: "error", message: `MagicBricks answered with something that isn't XML${said ? ` — ${said}` : ""}.` };
  const root = parseXml(text);
  if (!root || /^(html|body|head)$/i.test(root.name)) return { kind: "error", message: "MagicBricks answered with a page, not its Pull API's answer." };
  const enquiries = recordsOf(root)
    .map(enquiryOf)
    .filter((e): e is MbEnquiry => e !== null);
  if (enquiries.length) return { kind: "leads", enquiries };
  const words = textAll(root);
  if (KEY_WORDS.test(words)) return { kind: "bad-key", message: words.slice(0, 200) };
  if (ERROR_WORDS.test(words) && !/no\s+(record|data|lead|response)s?\s*(found)?/i.test(words)) return { kind: "error", message: words.slice(0, 200) };
  return { kind: "none" };
}

/** The enquiry's kind, for the lead's source line. A project's enquiry says so; anything else is an enquiry. */
export const kindLabel = (e: Pick<MbEnquiry, "project">) => (e.project ? "Project enquiry" : "Enquiry");

/** "+91-9876543210", "919876543210", "09876543210" → "+919876543210"; a masked or odd number → "". */
export function phoneOf(value: string): string {
  const raw = clip(value, 40).replace(/[\s().-]/g, "");
  if (/^\+\d{6,15}$/.test(raw)) return raw;
  if (/^0?[6-9]\d{9}$/.test(raw)) return `+91${raw.slice(-10)}`;
  if (/^91[6-9]\d{9}$/.test(raw)) return `+${raw}`;
  return /^\d{6,15}$/.test(raw) ? raw : "";
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const emailOf = (value: string) => {
  const e = clip(value, 200).toLowerCase();
  return EMAIL.test(e) ? e : "";
};

/** The name MagicBricks' enquirers go by when they gave none. */
const NO_NAME = "MagicBricks Enquirer";

/**
 * One enquiry as the lead capture's payload (src/lib/lead-capture/intake.ts) — the same intake a website's enquiry goes
 * through. The project, or the listing's subject, is what it's interested in; what has no field of its own goes in the
 * message.
 */
export function leadPayloadOf(e: MbEnquiry): LeadPayload {
  const about = clip(e.project, 200) || clip(e.subject, 200);
  const lines = [
    `${kindLabel(e)} on MagicBricks${e.id ? ` (${clip(e.id, 64)})` : ""}.`,
    e.subject && clip(e.subject, 200) !== about ? `Subject: ${clip(e.subject, 300)}` : "",
    e.propertyId ? `Property ID: ${clip(e.propertyId, 40)}` : "",
    e.address ? `Address: ${clip(e.address, 300)}` : "",
    e.kind && !/^lead$/i.test(e.kind) ? `Response type: ${clip(e.kind, 40)}` : "",
    e.source ? `Source: ${clip(e.source, 60)}` : "",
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
    source: "MAGICBRICKS",
  } as LeadPayload;
}

/**
 * What makes an enquiry without MagicBricks' own id the same one when it comes again: who, what about, what, and the
 * day (IST) — its own, or the day it reached us. Not the time: a push may carry none where the read has one, and the
 * same enquiry both ways in is one.
 */
export function fingerprintSource(e: MbEnquiry, receivedAt: Date): string {
  return JSON.stringify([
    phoneOf(e.phone),
    emailOf(e.email),
    clip(e.name, 120).toLowerCase(),
    clip(e.project || e.subject, 200).toLowerCase(),
    clip(e.message, 500).replace(/\s+/g, " "),
    istParts(e.at ?? receivedAt).date,
  ]);
}

/** The most enquiries one push is read for. */
export const MAX_PUSHED = 50;

/**
 * What MagicBricks pushed — JSON, XML, a form, or only the address's query string, whichever it sends — as the
 * enquiries in it; none when nothing in it is one. Where the body carries one enquiry, the query string's fields fill in
 * what it lacks.
 */
export function readPushBody(raw: string, query: URLSearchParams): MbEnquiry[] {
  const text = String(raw ?? "").trim();
  const fromQuery: Record<string, string> = {};
  for (const [k, v] of query) if (!(k in fromQuery)) fromQuery[k] = v;
  let records: Record<string, unknown>[] = [];
  if (text.startsWith("{") || text.startsWith("[")) {
    try {
      const body: unknown = JSON.parse(text);
      records = (Array.isArray(body) ? body.slice(0, MAX_PUSHED) : [body]).map(fieldsOfJson).filter((r): r is Record<string, unknown> => r !== null);
    } catch {
      records = [];
    }
  } else if (text.startsWith("<")) {
    const root = parseXml(text);
    records = root ? recordsOf(root).slice(0, MAX_PUSHED) : [];
  } else if (text.includes("=")) {
    const form: Record<string, string> = {};
    for (const [k, v] of new URLSearchParams(text)) if (!(k in form)) form[k] = v;
    records = [form];
  }
  if (records.length === 1) records = [{ ...fromQuery, ...records[0] }];
  if (!records.length) records = [fromQuery];
  return records.map(enquiryOf).filter((e): e is MbEnquiry => e !== null);
}
