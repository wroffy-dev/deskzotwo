import type { LeadSource, LeadStatus } from "@prisma/client";
import type { LeadListParams } from "@/actions/lead";
import { parseCustomFilters } from "@/lib/custom-fields/filters";
import { LEAD_SOURCE_VALUES } from "@/lib/leads/source";
import { isQuoteFilter } from "@/lib/leads/quotes";

/**
 * The Leads list's filters as its address writes them, read once for every reader (owner, 29 Nov 2026): the page, the
 * board, More filters' "Show N leads" count and the KPI strip all narrow by exactly the same choices.
 *
 *   · `pipeline` is the one shown — the page works out which; a list without one would count every pipeline's.
 *   · `quotes`: whether this person sees quotations, without which the Quotation filter means nothing.
 */
export function leadListParamsFrom(sp: Record<string, string | undefined>, opts: { pipeline: string; quotes: boolean }): LeadListParams {
  const days = Number(sp.added);
  return {
    status: (sp.status || undefined) as LeadStatus | undefined,
    stage: sp.stage || undefined,
    pipeline: opts.pipeline,
    search: sp.q,
    ownerUserId: sp.owner,
    accountManagerId: sp.am,
    closeFrom: sp.closeFrom,
    closeTo: sp.closeTo,
    source: (LEAD_SOURCE_VALUES as readonly string[]).includes(sp.source ?? "") ? (sp.source as LeadSource) : undefined,
    // A source from the workspace's list (Settings › Lead sources) — its id, where an older address names a channel.
    sourceOptionId: !(LEAD_SOURCE_VALUES as readonly string[]).includes(sp.source ?? "") && /^[A-Za-z0-9_-]{1,60}$/.test(sp.source ?? "") ? sp.source : undefined,
    grade: (["HOT", "WARM", "COLD"] as const).find((g) => g === sp.grade),
    quote: opts.quotes && isQuoteFilter(sp.quote) ? sp.quote : undefined,
    brandId: sp.brand || undefined,
    itemId: sp.item || undefined,
    country: sp.country || undefined,
    state: sp.state || undefined,
    city: sp.city || undefined,
    addedDays: Number.isInteger(days) && days > 0 && days <= 366 ? days : undefined,
    sort: sp.sort,
    dir: sp.dir,
    customFilters: parseCustomFilters(sp),
  };
}
