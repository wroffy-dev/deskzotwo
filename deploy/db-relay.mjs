/**
 * The CRM's Postgres, for the servers of ours that run workspaces' code (src/lib/platform/app-servers.ts). Run by the
 * CRM server's agent from the app's own image, published on the server's private address only:
 *
 *   RELAY_ALLOW=10.1.0.4,10.2.0.5  RELAY_TARGET=172.18.0.2:5432  RELAY_LISTEN=10.0.0.4  node deploy/db-relay.mjs
 *
 * Passes bytes between a caller on that list and Postgres, and nobody else: any other address is dropped at once.
 * Postgres itself still asks for the password.
 *
 * On the host's own network (agent 1.6.1+), listening on the private address alone (RELAY_LISTEN): behind Docker's
 * published port, its proxy hid the caller's address and everybody looked like the server itself (owner's server,
 * 3 Dec 2026: "refused 172.16.0.4"). The server's firewall then sees the callers too.
 */
import net from "node:net";
import { pathToFileURL } from "node:url";

/** "::ffff:10.1.0.4" → "10.1.0.4". */
export const plainAddress = (a) => String(a ?? "").replace(/^::ffff:/i, "");

export function relay({ allow, target, log = console.log }) {
  const allowed = new Set(allow);
  return net.createServer((caller) => {
    const from = plainAddress(caller.remoteAddress);
    caller.on("error", () => caller.destroy());
    if (!allowed.has(from)) {
      log(`[db-relay] refused ${from}`);
      caller.destroy();
      return;
    }
    const pg = net.connect(target);
    const end = () => {
      caller.destroy();
      pg.destroy();
    };
    for (const s of [caller, pg]) {
      s.setNoDelay(true);
      s.setKeepAlive(true, 30_000);
      s.on("error", end);
      s.on("close", end);
    }
    caller.pipe(pg);
    pg.pipe(caller);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const allow = (process.env.RELAY_ALLOW ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const [host, port] = (process.env.RELAY_TARGET ?? "postgres:5432").split(":");
  const listen = process.env.RELAY_LISTEN?.trim() || "0.0.0.0";
  const own = Number(process.env.RELAY_PORT || 5432);
  if (!allow.length) throw new Error("RELAY_ALLOW is empty: there is nobody to let in.");
  relay({ allow, target: { host, port: Number(port || 5432) } }).listen(own, listen, () => console.log(`[db-relay] ${host}:${port || 5432} on ${listen}:${own} for ${allow.join(", ")}`));
  const stop = () => process.exit(0);
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
