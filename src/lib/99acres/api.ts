import type { LeadPayload } from "@/lib/lead-capture/intake";
import { attrOf, findAll, findOne, parseXml, textOf, type XmlNode } from "@/lib/99acres/xml";

/**
 * 99acres' lead "Pull API", as CRMs that read it speak it (owner, 4 Dec 2026). 99acres publishes no documentation of its
 * own; this follows its "99Acre Pull API" guide as CRM vendors quote it, and their connectors. Plain and client-safe: no
 * database, no network of its own — server.ts fetches and keeps.
 *
 * One POST, a form with a single `xml` field holding the query: the 99acres account's username and password and a
 * window, both ends "YYYY-MM-DD HH:MM:SS" (taken as IST, as every connector does). The answer is XML:
 * <Xml ActionStatus="true"> with a <Resp> per enquiry — <QryDtl TblId ResType> with the listing (CmpctLabl), what they
 * wrote (QryInfo), when (RcvdOn) and the property (ProdId Status Type), then <CntctDtl> with Name, Email and Phone; an
 * empty <Resp/> when there are none. Or ActionStatus="false" with the error's code and message:
 *   ERROR-0001 the sign-in failed · ERROR-0002 the start is too far back · ERROR-0003 the window is too wide ·
 *   ERROR-0004 more than one answer holds (5000) · ERROR-0005 the end is before the start.
 *
 * What the guide allows, and what this is built to: six requests an hour; nothing older than 30 days. The widest window
 * isn't agreed between the sources (two days, or seven), so each read asks for one day at most.
 *
 * Every enquiry carries its TblId — what tells a repeat from a new one — so that id, not the buyer, is what's kept once.
 */

export const API_URL = "https://www.99acres.com/99api/v1/getmy99Response/OeAuXClO43hwseaXEQ/uid/";
/** Read every fifteen minutes, as CRM vendors' connectors do. */
export const PULL_EVERY_MS = 15 * 60_000;
/** 99acres allows six requests an hour: never two reads closer than ten minutes, "Read now" included. */
export const MIN_GAP_MS = 10 * 60_000;
/** The widest window one read asks for: a day, inside what every source says 99acres allows. */
export const MAX_WINDOW_MS = 1 * 86_400_000;
/** 99acres refuses a start older than 30 days (ERROR-0002): a little inside that. */
export const MAX_HISTORY_MS = 30 * 86_400_000 - 60 * 60_000;
/** Each read starts this far before the last one ended, for an enquiry 99acres lists a little late. Repeats are dropped. */
export const OVERLAP_MS = 15 * 60_000;

const IST_OFFSET_MS = 330 * 60_000;
const pad = (n: number) => String(n).padStart(2, "0");

/** A moment as 99acres' start_date and end_date want it: IST, "YYYY-MM-DD HH:MM:SS". */
export function istStamp(at: Date): string {
  const t = new Date(at.getTime() + IST_OFFSET_MS);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())} ${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}`;
}

/** RcvdOn, "2026/12/04 11:17:14" or "2026-12-04 11:17:14" — 99acres' own clock, IST. A date alone is its midnight. Null when it isn't that shape. */
export function readReceivedOn(value: unknown): Date | null {
  const m = typeof value === "string" ? /^(\d{4})[-/](\d{2})[-/](\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(value.trim()) : null;
  if (!m) return null;
  const at = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4] ?? "00"}:${m[5] ?? "00"}:${m[6] ?? "00"}+05:30`);
  return Number.isNaN(at.getTime()) ? null : at;
}

const escapeXml = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c] ?? c);

/** The query, as the form's one field. The sign-in is escaped, so a password with < or & in it is sent as it is. */
export function queryXml(userName: string, password: string, from: Date, to: Date): string {
  return `<?xml version='1.0'?><query><user_name>${escapeXml(userName)}</user_name><pswd>${escapeXml(password)}</pswd><start_date>${istStamp(from)}</start_date><end_date>${istStamp(to)}</end_date></query>`;
}

export function requestBody(userName: string, password: string, from: Date, to: Date): URLSearchParams {
  return new URLSearchParams({ xml: queryXml(userName, password, from, to) });
}

/** The window the next read asks for: from a little before the last one ended, at most a day, never past now nor before 30 days. */
export function nextWindow(pulledThrough: Date | null, now: Date): { from: Date; to: Date } {
  const earliest = now.getTime() - MAX_HISTORY_MS + 60_000;
  const start = pulledThrough ? pulledThrough.getTime() - OVERLAP_MS : now.getTime() - 86_400_000;
  const from = Math.max(start, earliest);
  return { from: new Date(from), to: new Date(Math.min(from + MAX_WINDOW_MS, now.getTime())) };
}

/** One enquiry, read out of a <Resp>. Strings are "" where 99acres left the field out. */
export type AcresEnquiry = {
  queryId: string;
  /** ResType, as sent — S2M, LEAD, SIMPLE QUERY are the ones seen; what each means isn't published. */
  kind: string;
  receivedOn: Date | null;
  name: string;
  email: string;
  phone: string;
  /** The listing, in 99acres' few words — "2 BHK Flat for Sale in Baner, Pune". */
  propertyLabel: string;
  propertyId: string;
  /** ProdId's Status (Active, Expired, Screening) and Type (LP-B, NP, PG…), as sent. */
  propertyStatus: string;
  propertyType: string;
  projectName: string;
  projectId: string;
  message: string;
  /** Anything else in the <QryDtl>, by its element name — kept in the lead's description. */
  extra: [string, string][];
};

export type PullAnswer =
  | { kind: "leads"; enquiries: AcresEnquiry[] }
  | { kind: "none" }
  /** The username or password is wrong, or CRM access isn't on for the account. */
  | { kind: "bad-login"; message: string }
  | { kind: "error"; message: string };

const KNOWN = new Set(["cmpctlabl", "qryinfo", "rcvdon", "projid", "projname", "project", "propid", "prodid", "tblid", "queryid", "restype"]);

function enquiryOf(resp: XmlNode): AcresEnquiry | null {
  const detail = findOne(resp, "QryDtl") ?? resp;
  const contact = findOne(resp, "CntctDtl") ?? resp;
  // TblId is the enquiry's id in 99acres' guide; QueryId as some connectors name it.
  const queryId = attrOf(detail, "TblId") || attrOf(detail, "QueryId") || textOf(detail, "TblId") || textOf(detail, "QueryId");
  const product = findOne(detail, "ProdId");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(queryId)) return null;
  const extra: [string, string][] = [];
  for (const c of detail.children) {
    const v = c.text.trim();
    if (v && !c.children.length && !KNOWN.has(c.name.toLowerCase())) extra.push([c.name, v.slice(0, 300)]);
  }
  return {
    queryId,
    kind: attrOf(detail, "ResType") || textOf(detail, "ResType"),
    receivedOn: readReceivedOn(textOf(detail, "RcvdOn")),
    name: textOf(contact, "Name"),
    email: textOf(contact, "Email"),
    phone: textOf(contact, "Phone") || textOf(contact, "Mobile"),
    propertyLabel: textOf(detail, "CmpctLabl"),
    propertyId: textOf(product) || textOf(detail, "PropId"),
    propertyStatus: attrOf(product, "Status"),
    propertyType: attrOf(product, "Type"),
    projectName: textOf(detail, "ProjName") || textOf(detail, "Project"),
    projectId: textOf(detail, "ProjId"),
    message: textOf(detail, "QryInfo"),
    extra: extra.slice(0, 12),
  };
}

/** Words in 99acres' error messages that mean the sign-in, not the request — "Sorry the authentication does not succeed". */
const LOGIN_WORDS = /user\s*name|username|password|pswd|credential|authenticat|unauthori[sz]ed|not\s+authori[sz]ed|access\s+denied|invalid\s+user|login/i;
/** Words that mean nothing was there — not a failure. */
const NONE_WORDS = /no\s+(data|record|response|lead|enquir|quer)|not\s+found|zero\s+record/i;

/** What an answer says: ActionStatus first, whatever the HTTP status, since 99acres puts the meaning there. */
export function readAnswer(status: number, body: string): PullAnswer {
  const text = String(body ?? "").trim();
  if (!text) return { kind: "error", message: `99acres answered ${status} with nothing.` };
  const root = text.startsWith("<") ? parseXml(text) : null;
  if (!root) return { kind: "error", message: `99acres answered ${status} with something that isn't XML.` };
  const action = attrOf(root, "ActionStatus").toLowerCase();
  // The error as <ErrorDetail><Code/><Message/></ErrorDetail>, or a bare <ErrorCode/> and <Message/> — both are quoted.
  const said = textOf(root, "Message") || textOf(root, "ErrorMessage") || textOf(root, "Desc");
  const code = textOf(root, "Code") || textOf(root, "ErrorCode");
  const message = said ? `${said}${code ? ` (${code})` : ""}` : `99acres answered ${status}${code ? `, error ${code}` : ""}.`;
  if (action === "false") {
    if (NONE_WORDS.test(said)) return { kind: "none" };
    if (/0001$/.test(code) || status === 401 || status === 403 || LOGIN_WORDS.test(said)) return { kind: "bad-login", message };
    return { kind: "error", message };
  }
  if (status === 401 || status === 403) return { kind: "bad-login", message };
  if (status >= 400) return { kind: "error", message };
  // Anything but the lead API's own answer — a sign-in page, a maintenance page — is an error, never "none": "none" moves
  // the read on, and the enquiries in that window would be passed over.
  if (root.name.toLowerCase() !== "xml" || action !== "true") return { kind: "error", message: `99acres answered ${status} with a page that isn't its lead API's answer.` };
  const enquiries = findAll(root, "Resp")
    .map(enquiryOf)
    .filter((e): e is AcresEnquiry => e !== null);
  return enquiries.length ? { kind: "leads", enquiries } : { kind: "none" };
}

/**
 * The enquiry's kind, for the lead's source line. 99acres doesn't publish what its ResTypes mean, so none is guessed:
 * a project's enquiry says so, anything else is an enquiry, and the ResType itself is kept in the description.
 */
export function kindLabel(e: Pick<AcresEnquiry, "projectName">): string {
  return e.projectName ? "Project enquiry" : "Enquiry";
}

const clip = (v: string, max: number) => (v ?? "").trim().slice(0, max);

/** "+91-9876543210", "91 98765 43210", "09876543210" → "+919876543210"; a masked or odd number → "". */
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

/** The name 99acres' enquirers go by when they gave none. */
const NO_NAME = "99acres Enquirer";

/**
 * One enquiry as the lead capture's payload (src/lib/lead-capture/intake.ts) — the same intake a website's enquiry goes
 * through, so it's matched, assigned and scored the same way. The property or project is what it's interested in; what
 * has no field of its own goes in the message.
 */
export function leadPayloadOf(e: AcresEnquiry): LeadPayload {
  const about = clip(e.projectName, 200) || clip(e.propertyLabel, 200);
  const listingNote = [e.propertyStatus, e.propertyType].map((v) => clip(v, 20)).filter(Boolean).join(", ");
  const lines = [
    `${kindLabel(e)} on 99acres (${e.queryId}${e.kind ? `, ${clip(e.kind, 40)}` : ""}).`,
    e.propertyLabel && e.propertyLabel !== about ? `Listing: ${clip(e.propertyLabel, 300)}` : "",
    e.propertyId ? `Property ID: ${clip(e.propertyId, 40)}${listingNote ? ` (${listingNote})` : ""}` : "",
    e.projectId ? `Project ID: ${clip(e.projectId, 40)}` : "",
    ...e.extra.map(([k, v]) => `${k}: ${v}`),
  ].filter(Boolean);
  const said = clip(e.message, 4000).replace(/\r\n?/g, "\n").replace(/[\t\b]/g, " ").trim();
  return {
    name: clip(e.name, 120) || NO_NAME,
    email: emailOf(e.email),
    phone: phoneOf(e.phone).slice(0, 20),
    company: "",
    city: "",
    state: "",
    pincode: "",
    country: "India",
    product_interest: about,
    message: [said, lines.join("\n")].filter(Boolean).join("\n\n").slice(0, 5000),
    source: "NINETY_NINE_ACRES",
  } as LeadPayload;
}
