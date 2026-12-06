import type { LeadSource } from "@prisma/client";

/** Where a lead came from, as the forms and the list say it. */
export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  WEBSITE: "Website",
  REFERRAL: "Referral",
  LINKEDIN: "LinkedIn",
  CALLING: "Outbound call",
  EMAIL: "Email",
  EVENT: "Event",
  PARTNER: "Partner",
  ADVERTISEMENT: "Advertisement",
  EXISTING_CUSTOMER: "Existing customer",
  WALK_IN: "Walk-in",
  DIGITAL_CARD: "Digital card",
  WHATSAPP: "WhatsApp",
  LIVE_CHAT: "Website chat",
  INDIAMART: "IndiaMART",
  JUSTDIAL: "JustDial",
  NINETY_NINE_ACRES: "99acres",
  MAGICBRICKS: "MagicBricks",
  HOUSING: "Housing.com",
  OTHER: "Other",
  SUPPORT: "Support team",
};

export const LEAD_SOURCE_VALUES = Object.keys(LEAD_SOURCE_LABELS) as [LeadSource, ...LeadSource[]];

/**
 * A source from the workspace's own list (Settings › Lead sources, owner 6 Dec 2026 — src/lib/leads/source-options.ts), as
 * a form offers it: `kind` is the channel it counts as.
 */
export type LeadSourcePick = { id: string; name: string; kind: LeadSource };

/** The fixed id of Deskzo's own source for a channel — `lsrc_calling` — which the migration gave it and forms fall back on. */
export const builtInSourceId = (kind: LeadSource) => `lsrc_${kind.toLowerCase()}`;

/** Deskzo's own sources, in order: the list before a workspace has its own, and what a form shows until it has loaded it. */
export const BUILT_IN_SOURCE_PICKS: LeadSourcePick[] = LEAD_SOURCE_VALUES.map((kind) => ({ id: builtInSourceId(kind), name: LEAD_SOURCE_LABELS[kind], kind }));

/** The channel a built-in source's id names, or null for anything else. */
export function kindOfBuiltInId(id: string): LeadSource | null {
  return BUILT_IN_SOURCE_PICKS.find((p) => p.id === id)?.kind ?? null;
}

/** What a form starts on: the channel's own source when the list offers it, else the list's first. */
export function startingSourceId(picks: LeadSourcePick[], kind: LeadSource): string {
  return picks.find((p) => p.id === builtInSourceId(kind))?.id ?? picks.find((p) => p.kind === kind)?.id ?? picks[0]?.id ?? builtInSourceId(kind);
}

/**
 * A lead's source in words — or, where field access masks or restricts it (src/lib/leads/masking.ts),
 * the masked text the server sent in its place, as it is.
 */
export function leadSourceLabel(source: string | null | undefined): string {
  if (!source) return "—";
  return (LEAD_SOURCE_LABELS as Record<string, string>)[source] ?? source;
}
