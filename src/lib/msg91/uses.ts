import { whatsappUseDefinition, type UseKey } from "@/lib/whatsapp-uses/catalogue";

/**
 * What a workspace can send by SMS through MSG91 (owner, 4 Dec 2026: "MSG91") — the reminders that go by themselves,
 * beside their email and WhatsApp: renewals, payments and appointments. Each off until an admin switches it on in
 * Settings › SMS messages, with a DLT-approved template from the company's MSG91 account.
 *
 * Each use has the values its WhatsApp twin has (src/lib/whatsapp-uses/catalogue.ts), in the same order. A template's
 * `##variables##` are filled with them in the order the variables first appear in its words — so a template may use the
 * first few values, never more than there are. Pure.
 */

export const SMS_USE_KEYS = ["remind.renewal", "remind.payment", "remind.appointment"] as const satisfies readonly UseKey[];
export type SmsUseKey = (typeof SMS_USE_KEYS)[number];
export const isSmsUseKey = (v: unknown): v is SmsUseKey => typeof v === "string" && (SMS_USE_KEYS as readonly string[]).includes(v);

export type SmsUseDefinition = { key: SmsUseKey; label: string; description: string; values: readonly string[]; sample: string };

const SAMPLES: Record<SmsUseKey, { description: string; sample: string }> = {
  "remind.renewal": {
    description: "With each renewal reminder email the customer gets by itself (Settings › Renewals' customer days), to the first of its contacts with a phone number.",
    sample: "Dear ##name##, your ##item## renews on ##date##, in ##days## days. ##manager## will call to arrange it. - YOURCO",
  },
  "remind.payment": {
    description: "With each email of the payment reminder schedule (Settings › Payment collection), to the customer's first contact with a phone number.",
    sample: "Dear ##name##, invoice ##invoice## has ##amount## left to pay, due ##date##. Pay online: ##link## - YOURCO",
  },
  "remind.appointment": {
    description: "Before a meeting booked from a booking page, to the phone number the guest gave, at the hours you choose.",
    sample: "Dear ##name##, a reminder of your ##meeting## on ##when## with ##host##. - YOURCO",
  },
};

export const SMS_USES: readonly SmsUseDefinition[] = SMS_USE_KEYS.map((key) => {
  const twin = whatsappUseDefinition(key);
  return { key, label: twin.label, values: twin.values, ...SAMPLES[key] };
});

export const smsUseDefinition = (key: SmsUseKey): SmsUseDefinition => SMS_USES.find((u) => u.key === key)!;

/** The use's name inside a sentence. */
export const smsInSentence = (use: SmsUseDefinition): string => use.label.toLowerCase();

/** Why this template can't carry this use, in words for an admin; null when it can. */
export function smsTemplateProblem(use: SmsUseDefinition, template: { name: string; variables: readonly string[]; approved: boolean } | null): string | null {
  if (!template) return "MSG91 has no such template — choose one from your MSG91 account.";
  if (!template.approved) return `"${template.name}" isn't approved and active on MSG91 yet. Choose one that is.`;
  if (template.variables.length > use.values.length) {
    return `"${template.name}" has ${template.variables.length} variables, and ${smsInSentence(use)} fill ${use.values.length} at most.`;
  }
  return null;
}

/**
 * The values for a template's variables: the first ones, in order, by the variable's name. Each on one line and never
 * empty — DLT matches the words exactly, and a blank where a value should be fails the match.
 */
export function smsValues(variables: readonly string[], values: readonly (string | null | undefined)[]): Record<string, string> {
  return Object.fromEntries(variables.map((name, i) => [name, (values[i] ?? "").replace(/\s+/g, " ").trim().slice(0, 200) || "-"]));
}
