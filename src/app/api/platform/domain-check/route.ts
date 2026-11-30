import { NextResponse } from "next/server";
import { platformKeyFingerprint } from "@/lib/platform/kek";

/**
 * Which installation answers on this address — for Settings › Domains' check of a new domain
 * (src/lib/platform/platform-domains-console.ts). The platform key's fingerprint: it identifies this
 * installation and leads to nothing (src/lib/platform/kek.ts). On the platform's own addresses only.
 */
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ fingerprint: platformKeyFingerprint() }, { headers: { "cache-control": "no-store" } });
}
