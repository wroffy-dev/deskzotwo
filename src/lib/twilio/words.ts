import type { SmsUseDefinition } from "@/lib/msg91/uses";

/**
 * The words a use goes as through Twilio (owner, 4 Dec 2026 — src/lib/twilio). Twilio keeps no templates: an admin
 * writes each use's words in Settings › SMS messages, with `##variables##` filled by the use's values in the order they
 * first appear — as an MSG91 template's are (src/lib/msg91/uses.ts). In India they must still match a template
 * registered on DLT, word for word, or the operators drop them. Pure, client-safe.
 */

/** Twilio's own limit is 1,600 characters; a reminder is a fraction of that. */
export const TWILIO_WORDS_MAX = 1000;

const VARIABLE = /##([A-Za-z0-9_]+)##/g;

function variablesIn(words: string): string[] {
  const seen: string[] = [];
  for (const m of words.matchAll(VARIABLE)) if (!seen.includes(m[1])) seen.push(m[1]);
  return seen;
}

/** Why these words can't carry this use, in words for an admin; null when they can. */
export function twilioWordsProblem(use: SmsUseDefinition, words: string | null | undefined): string | null {
  const text = (words ?? "").trim();
  if (!text) return `Write the words ${use.label.toLowerCase()} go as on Twilio.`;
  if (text.length > TWILIO_WORDS_MAX) return `Keep the words under ${TWILIO_WORDS_MAX.toLocaleString("en-IN")} characters — these are ${text.length.toLocaleString("en-IN")}.`;
  const variables = variablesIn(text);
  if (variables.length > use.values.length) return `These words have ${variables.length} variables, and ${use.label.toLowerCase()} fill ${use.values.length} at most.`;
  return null;
}
