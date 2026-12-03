"use server";

import type { StaffRole } from "@deskzo/control-client";
import type { ConsoleResult } from "@/actions/platform/console";
import { OWNERS, consoleAudit, consoleRefusal, revalidateConsole } from "@/lib/platform/console-guard";
import { linkNumberWithToken, newVerifyToken } from "@/lib/inbox/meta-app";
import { defaultChannelSettings } from "@/lib/inbox/settings";
import { tenantBySlug } from "@/lib/tenancy/registry";
import { runAsTenant } from "@/lib/tenancy/resolve";
import { ConsoleRefused } from "@/lib/platform/refused";
import { getSetting, setSecret, setSetting } from "@/lib/platform/settings";
import { StaffRefused, requireStaff, type Staff } from "@/lib/platform/staff-session";

/**
 * Console › Settings › WhatsApp (owner, 27 Nov 2026 — src/lib/inbox/meta-app.ts): Deskzo's own Meta app, through
 * which workspaces connect their WhatsApp Business app numbers — its id, its Embedded Signup configuration's id, its
 * secret (sealed, never shown back), and the verify token its webhook is given. Owners only; each save is audited.
 */

async function asStaff<T>(roles: readonly StaffRole[], work: (staff: Staff) => Promise<T>): Promise<ConsoleResult<T>> {
  let staff: Staff;
  try {
    staff = await requireStaff(roles);
  } catch (err) {
    if (err instanceof StaffRefused) return { ok: false, error: err.message };
    throw err;
  }
  try {
    return { ok: true, data: await work(staff) };
  } catch (err) {
    const refusal = consoleRefusal(err);
    if (refusal !== null) return { ok: false, error: refusal };
    throw err;
  }
}

const META_ID = /^\d{6,30}$/;
const APP_SECRET = /^[0-9a-f]{16,128}$/i;

/**
 * Saves what's typed — an empty field leaves its value as it is; `clearSecret` removes the secret, which stops every
 * connected number's messages (Meta's calls can't be checked without it); `newToken` makes a fresh verify token, to be
 * given to Meta again. The first save makes one.
 */
export async function consoleSaveWhatsAppApp(input: { appId?: string; configId?: string; appSecret?: string; clearSecret?: boolean; newToken?: boolean }): Promise<ConsoleResult<null>> {
  return asStaff(OWNERS, async (staff) => {
    const appId = typeof input?.appId === "string" ? input.appId.trim() : "";
    const configId = typeof input?.configId === "string" ? input.configId.trim() : "";
    const secret = typeof input?.appSecret === "string" ? input.appSecret.trim() : "";
    if (appId && !META_ID.test(appId)) throw new ConsoleRefused("The app id is digits only — from the Meta app's Basic settings.");
    if (configId && !META_ID.test(configId)) throw new ConsoleRefused("The configuration id is digits only — from Facebook Login for Business › Configurations, the WhatsApp Embedded Signup one.");
    if (secret && !APP_SECRET.test(secret)) throw new ConsoleRefused("The app secret is letters a–f and digits, from the Meta app's Basic settings.");
    const changed: string[] = [];
    if (appId) {
      await setSetting("whatsapp.appId", appId, staff.id);
      changed.push("app id");
    }
    if (configId) {
      await setSetting("whatsapp.configId", configId, staff.id);
      changed.push("configuration id");
    }
    if (input?.clearSecret === true) {
      await setSecret("whatsapp.appSecret", null, staff.id);
      changed.push("secret removed");
    } else if (secret) {
      await setSecret("whatsapp.appSecret", secret, staff.id);
      changed.push("secret");
    }
    if (input?.newToken === true || !(await getSetting("whatsapp.verifyToken"))) {
      await setSetting("whatsapp.verifyToken", newVerifyToken(), staff.id);
      changed.push("verify token");
    }
    await consoleAudit(staff, "whatsapp.app", { changed });
    revalidateConsole();
    return null;
  });
}

/**
 * Meta's test number into a workspace's Customer inbox (owner, 27 Nov 2026 — "add a console way to send Meta's test
 * number to the Wroffy inbox, for the recording"): App Review wants a video of messages arriving and replies going out,
 * and until Meta approves Deskzo no business's own number can be connected. So an owner names the workspace and pastes
 * the test number's IDs and an access token from the app's Try it out page; the number is linked as if it had come
 * through the sign-up (src/lib/inbox/meta-app.ts linkNumberWithToken) — read with the token, Deskzo's app subscribed to
 * its account, routed to the workspace. The token is kept encrypted in the workspace and never shown back; removing the
 * number in the workspace's Settings › Customer inbox lets it go.
 */
export async function consoleLinkTestNumber(input: { workspace?: string; phoneNumberId?: string; wabaId?: string; token?: string }): Promise<ConsoleResult<{ displayPhone: string | null; again: boolean }>> {
  return asStaff(OWNERS, async (staff) => {
    const slug = typeof input?.workspace === "string" ? input.workspace.trim().toLowerCase().replace(/\..*$/, "") : "";
    if (!/^[a-z0-9-]{3,40}$/.test(slug)) throw new ConsoleRefused("Give the workspace's name as in its address — wroffy for wroffy.deskzo.com.");
    const tenant = await tenantBySlug(slug);
    if (!tenant || tenant.status !== "ACTIVE") throw new ConsoleRefused(`There's no active workspace called ${slug}.`);
    const linked = await runAsTenant(tenant, () =>
      linkNumberWithToken(
        { token: String(input?.token ?? ""), phoneNumberId: String(input?.phoneNumberId ?? ""), wabaId: String(input?.wabaId ?? ""), name: "Meta test number", userId: null },
        defaultChannelSettings("WHATSAPP") as object,
      ),
    );
    if (!linked.ok) throw new ConsoleRefused(linked.error);
    await consoleAudit(staff, "whatsapp.testNumber", { workspace: slug, phoneNumberId: String(input?.phoneNumberId ?? "").trim(), again: linked.data.again }, tenant.id);
    return { displayPhone: linked.data.displayPhone, again: linked.data.again };
  });
}
