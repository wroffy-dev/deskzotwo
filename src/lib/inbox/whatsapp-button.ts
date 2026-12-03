import type { ChannelSettings } from "@/lib/inbox/settings";

/**
 * "Chat on WhatsApp" (owner's inbox plan, Phase 1 — "Website WhatsApp button, links and QR code"): a website bubble
 * may offer one of the workspace's own WhatsApp numbers beside its chat, and each number can be shared as a wa.me
 * link or a QR code. Pure and client-safe: the settings page, the save (src/actions/inbox-admin.ts), the bubble's
 * config (src/app/api/inbox/public/web/[key]) and scripts/check-inbox-whatsapp-button.ts all read it.
 *
 * Only a number's public digits ever leave the workspace — the number people dial, which is the point of the
 * button. Never its phone number ID, the channel's id or anything of Meta's.
 */

/** A WhatsApp channel as the button needs it. */
export type ButtonNumber = { id: string; kind: string; active: boolean; ownerUserId: string | null; displayPhone: string | null };

/** What the bubble is told, and nothing more. */
export type PublicWhatsAppButton = { digits: string; text: string };

/**
 * A number as wa.me wants it — the country code and the number, digits only: "+91 98765 43210" → "919876543210".
 * Null when it can't be told: a number without its country code ("98765 43210"), or too short or long to be one.
 * A number of 11 digits or more without a "+" (Meta's own "15550783881") is taken to start with its country code.
 */
export function waDigits(displayPhone: string | null | undefined): string | null {
  const raw = String(displayPhone ?? "").trim();
  if (!raw) return null;
  const international = raw.startsWith("+") || raw.startsWith("00");
  let digits = raw.replace(/\D/g, "");
  if (raw.startsWith("00")) digits = digits.slice(2);
  if (!international && digits.length < 11) return null;
  if (digits.length < 8 || digits.length > 15 || digits.startsWith("0")) return null;
  return digits;
}

/** https://wa.me/919876543210?text=Hi%2C%20… — the message is optional, and left off when blank. */
export function waLink(digits: string, text?: string | null): string {
  const message = String(text ?? "").trim();
  return `https://wa.me/${digits}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
}

/**
 * Why a website bubble can't offer this number, or null when it can. A number the whole team answers, switched on,
 * with its number to show: a rep's own number, another bubble or a number that's gone is refused.
 */
export function buttonNumberRefusal(number: ButtonNumber | null): string | null {
  if (!number || number.kind !== "WHATSAPP") return "That WhatsApp number isn't in the inbox any more — choose another.";
  if (!number.active) return "That WhatsApp number is switched off — switch it on, or choose another.";
  if (number.ownerUserId) return "That's a rep's own number — choose a number the whole team answers.";
  if (!waDigits(number.displayPhone)) return "That WhatsApp number has no number to show — add it with its country code (+91 98765 43210) in the number's settings.";
  return null;
}

/** What the bubble's config carries for the button: the number's digits and the message, or null while it's off. */
export function publicWhatsAppButton(settings: ChannelSettings, number: ButtonNumber | null): PublicWhatsAppButton | null {
  const button = settings.whatsappButton;
  if (!button.on || !button.channelId || !number || number.id !== button.channelId || buttonNumberRefusal(number)) return null;
  return { digits: waDigits(number.displayPhone)!, text: button.text };
}
