/**
 * Starting a WhatsApp chat from a lead or contact — what the settings screen and the dialog share
 * (src/lib/inbox/start-chat.ts). No server code, so client components may import it.
 */

export type StartTemplate = { name: string; label: string; body: string };
export type StartSettings = {
  enabled: boolean;
  /** From the team's shared numbers (channels nobody owns). */
  fromTeam: boolean;
  /** From a rep's own number, by that rep. */
  fromOwn: boolean;
  /** At most this many templates a person sends in 24 hours; null, no cap. */
  dailyCap: number | null;
  /** The approved templates the team may start with, as Meta has them — named, labelled, their words. */
  templates: StartTemplate[];
};

export const START_OFF: StartSettings = { enabled: false, fromTeam: true, fromOwn: true, dailyCap: 20, templates: [] };
export const START_LIMITS = { templates: 20, label: 80, body: 1024, variables: 10, cap: 500 } as const;

/** How many blanks a template's words have: {{1}} … {{n}}. */
export function blanksIn(body: string): number {
  let most = 0;
  for (const m of body.matchAll(/\{\{(\d{1,2})\}\}/g)) most = Math.max(most, Number(m[1]));
  return most;
}

/** The template's words with the blanks filled — the preview, and the conversation's own line. */
export function fillTemplate(body: string, values: readonly string[]): string {
  return body.replace(/\{\{(\d{1,2})\}\}/g, (whole, n) => values[Number(n) - 1]?.trim() || whole);
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Stored settings, read leniently: what can't be used is left out, never trusted. */
export function readStart(raw: Partial<Record<keyof StartSettings, unknown>> | null): StartSettings {
  if (!raw) return START_OFF;
  const templates = (Array.isArray(raw.templates) ? raw.templates : [])
    .filter(isObj)
    .map((t) => ({ name: str(t.name, 512), label: str(t.label, START_LIMITS.label), body: str(t.body, START_LIMITS.body) }))
    .filter((t) => /^[a-z0-9_]{1,512}$/.test(t.name) && t.body)
    .slice(0, START_LIMITS.templates);
  const cap = typeof raw.dailyCap === "number" && Number.isInteger(raw.dailyCap) && raw.dailyCap > 0 ? Math.min(raw.dailyCap, START_LIMITS.cap) : null;
  return { enabled: raw.enabled === true, fromTeam: raw.fromTeam !== false, fromOwn: raw.fromOwn !== false, dailyCap: cap, templates };
}

/** What an admin saves, checked: the settings, or what to fix. */
export function checkStart(input: unknown): { ok: true; settings: StartSettings } | { ok: false; error: string } {
  const r = isObj(input) ? input : {};
  const rawTemplates = Array.isArray(r.templates) ? r.templates : [];
  if (rawTemplates.length > START_LIMITS.templates) return { ok: false, error: `${START_LIMITS.templates} templates at most.` };
  const templates: StartTemplate[] = [];
  for (const t of rawTemplates) {
    const o = isObj(t) ? t : {};
    const name = str(o.name, 512);
    const label = str(o.label, START_LIMITS.label);
    const body = str(o.body, START_LIMITS.body);
    if (!name && !body && !label) continue;
    if (!/^[a-z0-9_]{1,512}$/.test(name)) return { ok: false, error: `"${name || label || "A template"}": give its name as Meta has it — lower case, digits and underscores.` };
    if (!body) return { ok: false, error: `"${name}": paste its words from WhatsApp Manager, with {{1}}, {{2}} where the blanks are.` };
    const blanks = blanksIn(body);
    if (blanks > START_LIMITS.variables) return { ok: false, error: `"${name}": ${START_LIMITS.variables} blanks at most.` };
    for (let i = 1; i <= blanks; i++) if (!body.includes(`{{${i}}}`)) return { ok: false, error: `"${name}": its blanks go {{1}}, {{2}}… with none missed — {{${i}}} isn't there.` };
    if (templates.some((x) => x.name === name)) return { ok: false, error: `"${name}" is listed twice.` };
    templates.push({ name, label: label || name.replace(/_/g, " "), body });
  }
  const capRaw = r.dailyCap;
  const dailyCap = capRaw === null || capRaw === "" || capRaw === undefined ? null : Number(capRaw);
  if (dailyCap !== null && (!Number.isInteger(dailyCap) || dailyCap < 1 || dailyCap > START_LIMITS.cap)) return { ok: false, error: `The daily limit is a whole number from 1 to ${START_LIMITS.cap}, or blank for none.` };
  const fromTeam = r.fromTeam !== false;
  const fromOwn = r.fromOwn !== false;
  const enabled = r.enabled === true;
  if (enabled && !fromTeam && !fromOwn) return { ok: false, error: "Allow the team's numbers, reps' own, or both." };
  if (enabled && templates.length === 0) return { ok: false, error: "List at least one approved template — WhatsApp only lets a business start a chat with one." };
  return { ok: true, settings: { enabled, fromTeam, fromOwn, dailyCap, templates } };
}
