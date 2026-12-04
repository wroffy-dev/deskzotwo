import { apiRoute } from "@/lib/api/handler";
import { recentOccurrences } from "@/lib/api/hooks/server";

/**
 * The most recent events of a kind, newest first, each by a stable id and in exactly the shape a REST hook posts
 * (src/lib/api/hooks/payload.ts) — a Zap's sample, or a polling trigger. The scope is the event's, checked inside.
 */

export const dynamic = "force-dynamic";

export const GET = apiRoute({ scope: null }, async ({ actor, url }) => ({
  data: await recentOccurrences(actor, url.searchParams.get("event"), Number(url.searchParams.get("limit") ?? 3)),
}));
