import { apiRoute } from "@/lib/api/handler";
import { unsubscribeHook } from "@/lib/api/hooks/server";

/** One REST hook, unsubscribed — only by the key that made it (src/lib/api/hooks). */

export const dynamic = "force-dynamic";

export const DELETE = apiRoute({ scope: null }, async ({ actor, params }) => ({ data: await unsubscribeHook(actor, params.id ?? "") }));
