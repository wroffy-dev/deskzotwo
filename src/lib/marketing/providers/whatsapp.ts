import {
  asError,
  networkFailure,
  requireSecret,
  retryableStatus,
  type MessageProvider,
  type ProviderConfig,
} from "@/lib/marketing/providers/types";
import { templateLanguage } from "@/lib/inbox/templates";

/**
 * WhatsApp, through Meta's Cloud API.
 *
 * Worth being blunt about what this can and cannot do, because it is not like email:
 *
 *   · Outside a 24-hour window opened by the customer messaging *us*, only a **pre-approved
 *     template** may be sent. Free text is rejected. So `whatsappTemplateName` on the template row
 *     is not optional metadata — it is the message.
 *   · Marketing templates need recorded opt-in. That lives in `ContactConsent`, and the ordinary
 *     suppression rules already enforce it.
 *   · Getting a WABA, a verified number and approved templates is weeks of external process. Until
 *     then this provider is simply disabled, which is a configuration state rather than a fault.
 *
 * A BSP (Gupshup, Interakt, Twilio) wraps the same API with a different envelope. Each would be
 * another `MessageProvider` beside this one rather than a change to it.
 */

const GRAPH_VERSION = "v21.0";

/** WhatsApp wants digits only, with the country code and no plus. */
export function whatsappNumber(phone: string): string | null {
  const digits = phone.replace(/[^0-9]/g, "");
  if (digits.length < 10) return null;
  // A bare Indian ten-digit number is the common case in this data, so assume +91 rather than
  // sending it somewhere unpredictable.
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export const whatsappCloudProvider: MessageProvider = {
  key: "whatsapp_cloud",
  label: "WhatsApp (Meta Cloud API)",
  kind: "WHATSAPP",
  needs: [
    { key: "phoneNumberId", label: "Phone number ID", hint: "From Meta Business → WhatsApp → API setup" },
    { key: "languageCode", label: "Template language", hint: "e.g. en or en_GB" },
    { key: "accessToken", label: "Access token", hint: "A permanent system-user token", secret: true },
  ],
  setup: {
    steps: [
      "You need a Meta Business account (business.facebook.com), verified under Security Centre › Business verification, and a phone number that is not already on the WhatsApp or WhatsApp Business app. A number in use there has to be deleted from the app first.",
      "developers.facebook.com › My Apps › Create app › type Business, linked to your business account. In the app, add the WhatsApp product.",
      "WhatsApp › API Setup › Add phone number: your business number, its display name, and the code sent to it. When it is added, copy its Phone number ID (not the WhatsApp Business Account ID) into Phone number ID below.",
      "business.facebook.com › Settings › Users › System users › Add: an Admin system user. Add assets › your app, with full control, and your WhatsApp account. Then Generate new token for the app, expiry Never, with the permissions whatsapp_business_messaging and whatsapp_business_management. Copy it into Access token below — it is shown once. (The temporary token on the API Setup page stops working after a day.)",
      "WhatsApp Manager › Account tools › Message templates › Create template: category Utility for updates like order confirmations and reminders, Marketing for offers. Write the body with {{1}}, {{2}}… where values go, and submit. Approval usually takes minutes to a day.",
      "Template language below: the language code the templates were approved in — en for English, en_US, en_GB or hi exactly as WhatsApp Manager shows it. Every template sent through here uses this one language.",
      "WhatsApp Manager › Payment settings: add a payment method. Meta charges per conversation started; without one, only a few test messages go out.",
      "Save, then Test. In a workflow, Send a WhatsApp template takes the template's name exactly as approved (lower case, underscores) and its {{1}}, {{2}}… values in order.",
    ],
    note: "Only approved templates can start a conversation — that is WhatsApp's rule for a business, not Deskzo's. Free-form replies work only within 24 hours of the customer's last message, in the Customer inbox.",
  },
  async send(message, config) {
    const token = requireSecret(config);
    const phoneNumberId = String(config.config?.phoneNumberId ?? "").trim();
    const language = String(config.config?.languageCode ?? "en").trim();
    if (!token || !phoneNumberId) {
      return { ok: false, retryable: false, error: "WhatsApp is not configured." };
    }

    const to = whatsappNumber(message.to);
    if (!to) return { ok: false, retryable: false, error: "That isn't a usable phone number." };

    // The approved template's name travels in `subject`; the body carries its variables, in order.
    const templateName = message.subject?.trim();
    if (!templateName) {
      return { ok: false, retryable: false, error: "No approved template name on this message." };
    }
    // Sent in the language Meta approved it in, when the template is in Settings › Customer inbox's list.
    const approvedIn = await templateLanguage(templateName);
    const variables = message.html
      .split("\n")
      .map((v) => v.trim())
      .filter(Boolean);

    try {
      const response = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/messages`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to,
          type: "template",
          template: {
            name: templateName,
            language: { code: approvedIn ?? language },
            components:
              variables.length > 0
                ? [{ type: "body", parameters: variables.map((text) => ({ type: "text", text })) }]
                : undefined,
          },
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        messages?: { id: string }[];
        error?: { message?: string };
      };
      if (!response.ok) {
        return {
          ok: false,
          retryable: retryableStatus(response.status),
          error: body.error?.message ?? `WhatsApp returned ${response.status}.`,
        };
      }
      return { ok: true, providerMessageId: body.messages?.[0]?.id ?? null };
    } catch (err) {
      return networkFailure(err);
    }
  },
  async verify(config: ProviderConfig) {
    const token = requireSecret(config);
    const phoneNumberId = String(config.config?.phoneNumberId ?? "").trim();
    if (!token || !phoneNumberId) return { ok: false, detail: "Token and phone number ID are both needed." };
    try {
      const response = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
        return { ok: false, detail: body.error?.message ?? `WhatsApp returned ${response.status}.` };
      }
      return { ok: true, detail: "The number and token check out." };
    } catch (err) {
      return { ok: false, detail: `Could not reach WhatsApp: ${asError(err)}` };
    }
  },
};

export const WHATSAPP_PROVIDERS: MessageProvider[] = [whatsappCloudProvider];
