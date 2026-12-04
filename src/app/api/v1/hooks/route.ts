import { apiRoute } from "@/lib/api/handler";
import { listHooks, subscribeHook } from "@/lib/api/hooks/server";

/**
 * REST hooks — Zapier's instant triggers, and any app that takes a webhook (src/lib/api/hooks): this key's own, listed,
 * and a new one subscribed. Any live key may call; subscribing to an event needs the scope that reads its records,
 * checked in `subscribeHook`. Subscribing again to the same event and address answers the hook it already has.
 */

export const dynamic = "force-dynamic";

export const GET = apiRoute({ scope: null }, async ({ actor }) => ({ data: await listHooks(actor) }));

export const POST = apiRoute({ scope: null }, async ({ actor, body }) => {
  const { created, hook } = await subscribeHook(actor, await body());
  return { status: created ? 201 : 200, data: hook };
});
