import { integrationSwitchedOn } from "@/lib/integrations/switches";

/**
 * SMS's code — src/lib/msg91/server.ts, and Twilio's through it — loaded only when MSG91 or Twilio is on for this workspace
 * (owner, 4 Dec 2026 — "no load effect on main code if these plugins are off"). The reminders that may text ask here
 * first: with both off, nothing of either is loaded and no SMS table is read. Null: both off.
 */
export async function smsCode(): Promise<typeof import("@/lib/msg91/server") | null> {
  if (!(await integrationSwitchedOn("msg91")) && !(await integrationSwitchedOn("twilio"))) return null;
  return import("@/lib/msg91/server");
}
