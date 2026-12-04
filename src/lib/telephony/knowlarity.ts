import type { ReportedCall } from "@/lib/telephony/types";
import { TelephonyError } from "@/lib/telephony/types";

/**
 * Knowlarity's API (owner, 4 Dec 2026 — "Knowlarity", the next calling connector beside CallerDesk), from its public
 * reference at developer.knowlarity.com. SuperReceptionist ("SR") is the account.
 *
 *   · Every request goes to kpi.knowlarity.com/{channel}/v1/account/…, where the channel is the plan's — Basic, Advance,
 *     Premium or Enterprise — and carries two keys: the application access key as `x-api-key`, and the SR API key as
 *     `Authorization`. A wrong SR key is answered `{"error": "The SR API Key used to authenticate is incorrect."}`, a
 *     wrong access key `{"message": "Forbidden"}`.
 *   · The account's numbers (`/numbers/`) are how a pair of keys is tried — nothing else on the account is touched.
 *   · Click-to-call (`/call/makecall`) rings the agent's own phone first and, once they pick up, the customer, from the
 *     business's Knowlarity number ("k_number"). It needs the number registered for notifications (`/notifications`),
 *     and the agent's phone added as an agent on the SR account. It answers with no id: its report is found by the
 *     customer's number, as a CallerDesk click-to-call without a campaign is.
 *   · The call log (`/sr/calllog`, the "new UI" one) is a POST with filters in JSON — a start-time window of three months
 *     at most, 200 rows a page, an offset. Its rows' fields aren't documented beyond a sample's first two, so they're
 *     read under every name Knowlarity is known to use (the streaming CDR's, the detailed log's, the filters' own) —
 *     and when a page has rows none of which reads as a call, the field names it sent are said, never its values.
 *   · Its pushes — the streaming API's CDR and live events, which Knowlarity can also post to an address — use the same
 *     names (src/app/api/telephony/knowlarity/[token]). Nothing is signed, so a pushed call is believed only once the
 *     call log has it, as CallerDesk's webhook is.
 *   · Times are India's: "2015-11-20 11:50:18+05:30", sometimes with fractions or without the offset.
 *
 * Numbers go to Knowlarity as "+91" and ten digits; what's matched is their last ten digits (phoneKey).
 */

const BASE = "https://kpi.knowlarity.com";
export const KNOWLARITY_CHANNELS = ["Basic", "Advance", "Premium", "Enterprise"] as const;
export type KnowlarityChannel = (typeof KNOWLARITY_CHANNELS)[number];
export type KnowlarityKeys = { srKey: string; appKey: string; channel: KnowlarityChannel };
/** The most the call log gives a page, and what's asked for. */
export const CALL_PAGE = 200;
const TIMEOUT_MS = 20_000;
const IST_MS = 330 * 60_000;

type Json = Record<string, unknown>;

export const isKnowlarityChannel = (v: unknown): v is KnowlarityChannel => KNOWLARITY_CHANNELS.includes(v as KnowlarityChannel);

const text = (v: unknown): string | null => {
  if (v === null || v === undefined || typeof v === "object") return null;
  const s = String(v).trim();
  return s === "" || s === "-" || s === "--" || /^(null|none|undefined|n\/a)$/i.test(s) ? null : s;
};
/** The first of a row's fields that has something in it. */
const first = (row: Json, ...names: string[]): string | null => {
  for (const name of names) {
    const v = text(row[name]);
    if (v) return v;
  }
  return null;
};
/** Seconds, written as a number or as "h:mm:ss". */
const seconds = (v: unknown): number => {
  const s = text(v);
  if (!s) return 0;
  const clock = /^(\d+):(\d{1,2}):(\d{1,2})$/.exec(s) ?? /^()(\d+):(\d{1,2})$/.exec(s);
  if (clock) return Number(clock[1] || 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
  const n = Math.round(Number.parseFloat(s));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
/** A field that holds a phone number — Knowlarity puts words ("Abandoned") where a number might be. */
const phoneLike = (v: string | null) => (v && v.replace(/\D/g, "").length >= 8 && !/[a-z]{3,}/i.test(v) ? v : null);

/** "2015-11-20 11:50:18+05:30", "2023-11-30 15:20:00.365000", ISO — India's time where no offset is written. */
export function knowlarityTime(v: unknown): Date | null {
  const s = text(v);
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(s);
  if (!m || m[1] === "0000") return null;
  const zone = m[7] ? (m[7].toUpperCase() === "Z" ? "Z" : m[7].length === 5 ? `${m[7].slice(0, 3)}:${m[7].slice(3)}` : m[7]) : "+05:30";
  const at = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? "00"}${zone}`);
  return Number.isNaN(at.getTime()) ? null : at;
}

/** A moment as the call log's filters take it: India's wall clock, "yyyy-mm-dd hh:mm:ss". */
export function knowlarityStamp(at: Date): string {
  return new Date(at.getTime() + IST_MS).toISOString().replace("T", " ").slice(0, 19);
}

/**
 * A number as Knowlarity takes it: "+91" and ten digits for an Indian one — numbers are kept with their country code
 * ("+91 98765 43210", src/lib/phone.ts) or as ten digits — and any other with its "+" and digits.
 */
export function knowlarityNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `+91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  return digits ? `+${digits}` : phone.trim();
}

const INBOUND = /^(incoming|inbound|ibd|ibd_cc|in|missed call)$/i;
const OUTBOUND = /^(outgoing|outbound|obd|c2c|click.?to.?call|out|outgoing calls|sequential|predictive)$/i;

/** Which way a call went, from whichever of its fields says. A receptionist's account is calls in, where none does. */
function directionOf(row: Json): "INBOUND" | "OUTBOUND" {
  for (const name of ["Call_Type", "call_type", "call_direction", "direction", "solution_type", "business_call_type"]) {
    const v = text(row[name]);
    if (!v) continue;
    if (OUTBOUND.test(v) || /^outgoing/i.test(v)) return "OUTBOUND";
    if (INBOUND.test(v)) return "INBOUND";
  }
  return "INBOUND";
}

const MISSED = /miss|abandon|no.?answer|not.?answer|unanswer|not.?connect|busy|fail|voicemail|reject|cancel|blacklist|noanswer/i;
const TALKED = /answer|connect|complete|^phone$|success|bridge|conference/i;

/** Answered: somebody talked, or Knowlarity says so in words that aren't a miss ("Phone" is a call an agent's phone took). */
function answeredBy(status: string | null, talk: number) {
  if (talk > 0) return true;
  const s = status ?? "";
  return !MISSED.test(s) && TALKED.test(s);
}

/** A recording's address: https, and http from Knowlarity's own hosts made https. */
function recording(v: string | null): string | null {
  if (!v) return null;
  if (/^https:\/\//i.test(v)) return v;
  const plain = /^http:\/\/([^/?#]+)/i.exec(v);
  return plain && /(^|\.)knowlarity\.com$/i.test(plain[1]) ? `https://${v.slice("http://".length)}` : null;
}

/**
 * A call from Knowlarity's call log or its CDR — over, with how it went. Null for a row without its id, the customer's
 * number or its start.
 */
export function parseKnowlarityCall(row: Json): ReportedCall | null {
  const direction = directionOf(row);
  const inbound = direction === "INBOUND";
  // The CDR names the two ends by who rang whom: caller_id is the customer on a call in, the agent on a call out.
  const id = first(row, "uuid", "call_uuid", "callid", "call_id", "unique_id", "id", "ref_call_uuid");
  const customer =
    phoneLike(first(row, "customer_number", "customer", "customer_no", "caller_number", "client_number")) ??
    phoneLike(text(row[inbound ? "caller_id" : "destination"])) ??
    phoneLike(text(row[inbound ? "caller" : "called"]));
  const startedAt = knowlarityTime(first(row, "start_time", "call_start_time", "start", "date_time", "created"));
  if (!id || !customer || !startedAt) return null;
  const agent = phoneLike(first(row, "agent_number", "agent_no", "agent")) ?? phoneLike(text(row[inbound ? "destination" : "caller_id"]));
  const status = first(row, "call_status", "business_call_type", "customer_status", "status", "agent_status", "disposition", "hangup_cause");
  const duration = seconds(row.call_duration ?? row.duration ?? row.total_duration);
  const explicitTalk = seconds(row.talk_duration ?? row.conversation_duration ?? row.billsec ?? row.bill_sec);
  const answered = answeredBy(status, explicitTalk);
  const endedAt = knowlarityTime(first(row, "end_time", "hangup_time", "call_end_time"));
  const answeredAt = knowlarityTime(first(row, "pickup_time", "answer_time", "answered_time"));
  const firstName = text(row.agent_first_name);
  return {
    providerCallId: id,
    campaignId: null,
    live: false,
    direction,
    customerNumber: customer,
    virtualNumber: phoneLike(first(row, "knowlarity_number", "dispnumber", "sr_number", "did", "k_number", "virtual_number")),
    agentNumber: agent,
    agentName: first(row, "agent_name") ?? (firstName ? [firstName, text(row.agent_last_name)].filter(Boolean).join(" ") : null),
    status,
    answered,
    startedAt,
    answeredAt,
    endedAt: endedAt ?? (duration ? new Date(startedAt.getTime() + duration * 1000) : null),
    durationSeconds: duration,
    // No talk time written: an answered call's length is its talk.
    talkSeconds: explicitTalk || (answered ? duration : 0),
    ringSeconds: null,
    recordingUrl: recording(first(row, "call_recording", "resource_url", "recording_url", "recording", "recording_link")),
    callGroup: first(row, "call_group", "group_name", "department"),
    keyPressed: first(row, "dtmf", "key_pressed", "ivr_key"),
  };
}

/** The live events Knowlarity streams, and what each means for the call. */
const LIVE_EVENTS = new Set(["ORIGINATE", "AGENT_CALL", "AGENT_ANSWER", "CUSTOMER_CALL", "CUSTOMER_ANSWER", "BRIDGE"]);

/**
 * A pushed call — the CDR once it's over, or a live event as it rings (ORIGINATE … BRIDGE), or its HANGUP. Null for
 * anything else, or a call without its id or customer's number. A live event carries no start: it's the moment it came.
 */
export function parsePushedCall(body: Json, now = new Date()): ReportedCall | null {
  const event = (text(body.event_type) ?? "").toUpperCase();
  if (!event) {
    const cdr = (text(body.type) ?? "").toUpperCase() === "CDR" || body.call_duration !== undefined || body.Call_Type !== undefined;
    return cdr ? parseKnowlarityCall(body) : null;
  }
  if (!LIVE_EVENTS.has(event) && event !== "HANGUP") return null;
  const id = first(body, "uuid", "call_uuid", "callid");
  const customer = phoneLike(first(body, "customer_number", "caller_id"));
  if (!id || !customer) return null;
  const direction = /out/i.test(text(body.call_direction) ?? "") || /outbound/i.test(text(body.business_call_type) ?? "") ? "OUTBOUND" : "INBOUND";
  const live = event !== "HANGUP";
  const kind = text(body.business_call_type);
  const answered = !live && !!kind && !MISSED.test(kind) && !/unanswer/i.test(kind);
  return {
    providerCallId: id,
    campaignId: null,
    live,
    direction,
    customerNumber: customer,
    virtualNumber: phoneLike(first(body, "knowlarity_number", "dispnumber")),
    agentNumber: phoneLike(first(body, "agent_number")),
    agentName: null,
    status: live ? "Ringing" : kind,
    answered,
    startedAt: knowlarityTime(first(body, "start_time", "timestamp", "event_time")) ?? now,
    answeredAt: null,
    endedAt: live ? null : now,
    durationSeconds: 0,
    talkSeconds: 0,
    ringSeconds: null,
    recordingUrl: live ? null : recording(first(body, "call_recording", "resource_url")),
    callGroup: null,
    keyPressed: null,
  };
}

/** What Knowlarity said went wrong, in its own words where it gave any. */
function refusal(body: unknown, status: number): string {
  if (body && typeof body === "object") {
    const b = body as Json;
    const err = b.error;
    if (typeof err === "string" && err.trim()) return err.trim();
    if (err && typeof err === "object") {
      const e = err as Json;
      const said = text(e.message) ?? Object.values(e).map(text).find((v): v is string => !!v);
      if (said) return said;
    }
    const message = text(b.message) ?? text(b.detail);
    if (message) return message === "Forbidden" ? "Forbidden — the application access key (x-api-key) isn't one Knowlarity knows" : message;
  }
  return `Knowlarity answered ${status}.`;
}

async function ask(keys: KnowlarityKeys, method: "GET" | "POST", path: string, body?: Json): Promise<Json> {
  if (!isKnowlarityChannel(keys.channel)) throw new TelephonyError("That isn't one of Knowlarity's plan channels.", 400, true);
  let response: Response;
  try {
    response = await fetch(`${BASE}/${keys.channel}/v1/account/${path}`, {
      method,
      headers: { "x-api-key": keys.appKey, Authorization: keys.srKey, "Content-Type": "application/json", Accept: "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (err) {
    throw new TelephonyError(`Knowlarity didn't answer (${err instanceof Error ? err.message : "no reason given"}).`);
  }
  const raw = await response.text();
  let parsed: unknown = null;
  try {
    parsed = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    throw new TelephonyError(`Knowlarity answered ${response.status} with something that isn't JSON.`, response.status, response.status >= 400 && response.status < 500);
  }
  if (!response.ok) throw new TelephonyError(refusal(parsed, response.status), response.status, response.status >= 400 && response.status < 500);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && (parsed as Json).error) throw new TelephonyError(refusal(parsed, response.status), 400, true);
  return (Array.isArray(parsed) ? { objects: parsed } : parsed) as Json;
}

const rowsOf = (body: Json): Json[] => {
  for (const name of ["objects", "results", "data", "call_logs"]) if (Array.isArray(body[name])) return (body[name] as unknown[]).filter((r): r is Json => !!r && typeof r === "object");
  return [];
};

/** India's midnight starting a day ("yyyy-mm-dd"), and the next. */
function dayWindow(day: string): { from: string; to: string } {
  const start = new Date(Date.parse(`${day}T00:00:00Z`) - IST_MS);
  return { from: knowlarityStamp(new Date(start.getTime() - 1000)), to: knowlarityStamp(new Date(start.getTime() + 86_400_000)) };
}

export const knowlarity = {
  /** The account's numbers — how a pair of keys and a channel are tried. */
  async numbers(keys: KnowlarityKeys): Promise<string[]> {
    const body = await ask(keys, "GET", "numbers/");
    const numbers = rowsOf(body)
      .filter((r) => r.is_expired !== true && String(r.is_expired ?? "").toLowerCase() !== "true")
      .map((r) => phoneLike(first(r, "phone_number", "number", "knowlarity_number")))
      .filter((n): n is string => !!n);
    return [...new Set(numbers)];
  },

  /**
   * Has Knowlarity tell this account about calls on a number — what click-to-call needs before it places one. Asked
   * again for a number already registered, Knowlarity says so; that's no failure.
   */
  async registerNumber(keys: KnowlarityKeys, number: string): Promise<void> {
    await ask(keys, "POST", "notifications", { knowlarity_number: [knowlarityNumber(number)] }).catch((err) => {
      if (err instanceof TelephonyError && /already/i.test(err.message)) return {};
      throw err;
    });
  },

  /** Rings the agent's phone, then the customer, from the business's number. */
  async makeCall(keys: KnowlarityKeys, input: { kNumber: string; agentNumber: string; customerNumber: string }): Promise<void> {
    const body = await ask(keys, "POST", "call/makecall", {
      k_number: knowlarityNumber(input.kNumber),
      agent_number: knowlarityNumber(input.agentNumber),
      customer_number: knowlarityNumber(input.customerNumber),
    });
    const success = body.success && typeof body.success === "object" ? (body.success as Json) : null;
    if (success && /fail|error/i.test(text(success.status) ?? "")) throw new TelephonyError(text(success.message) ?? "Knowlarity didn't place the call.", 400, true);
  },

  /**
   * One page of a day's calls (India's day, "yyyy-mm-dd"), and how many the day holds where Knowlarity counts them (0
   * where it doesn't). `fields`: the first row's field names, never its values, when no row read as a call.
   */
  async callsOn(keys: KnowlarityKeys, day: string, page: number, filter: { customerNumber?: string } = {}): Promise<{ calls: ReportedCall[]; total: number; rows: number; said: string | null; fields: string[] }> {
    const { from, to } = dayWindow(day);
    const body = await ask(keys, "POST", "sr/calllog", {
      start_time__gt: from,
      start_time__lt: to,
      limit: CALL_PAGE,
      offset: (page - 1) * CALL_PAGE,
      get_total: true,
      ...(filter.customerNumber ? { customer__contains: knowlarityNumber(filter.customerNumber) } : {}),
    });
    const rows = rowsOf(body);
    const calls = rows.map(parseKnowlarityCall).filter((c): c is ReportedCall => !!c);
    const meta = body.meta && typeof body.meta === "object" ? (body.meta as Json) : {};
    const total = Number.parseInt(String(meta.total_count ?? ""), 10);
    return { calls, total: Number.isFinite(total) && total > 0 ? total : 0, rows: rows.length, said: null, fields: rows.length && !calls.length ? Object.keys(rows[0]).slice(0, 40) : [] };
  },
};
