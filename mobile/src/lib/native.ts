import { Platform } from "react-native";
import { File, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import type DeskzoCallsModule from "../../modules/deskzo-calls/src/DeskzoCallsModule";

/**
 * The native calling module — Android only. Elsewhere (the iPhone) the app pairs and shows its lists, but
 * there is no call log to read: these answer as if call sync were off.
 */
type Native = typeof DeskzoCallsModule;
type Session = { baseUrl: string; token: string; host: string | null };

// eslint-disable-next-line @typescript-eslint/no-require-imports
const native: Native | null = Platform.OS === "android" ? (require("../../modules/deskzo-calls/src/DeskzoCallsModule").default as Native) : null;

/**
 * On the iPhone (owner, 23 Nov 2026) the session is kept in the Keychain, for this phone only — never restored onto
 * another from a backup. The Keychain outlives the app, so the first start after an install forgets whatever an
 * earlier install left there: deleting the app signs it out, as on Android.
 */
const KEY = "deskzo.session";
const KEYCHAIN = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
let memory: Session | null | undefined;

function kept(): Session | null {
  if (memory !== undefined) return memory;
  memory = null;
  try {
    const installed = new File(Paths.document, "installed");
    if (!installed.exists) {
      SecureStore.setItem(KEY, "", KEYCHAIN);
      installed.create();
      return memory;
    }
    const raw = SecureStore.getItem(KEY, KEYCHAIN);
    const session = raw ? (JSON.parse(raw) as Partial<Session>) : null;
    if (session?.baseUrl && session.token) memory = { baseUrl: session.baseUrl, token: session.token, host: session.host ?? null };
  } catch {
    // An unreadable Keychain: signed out, and the person pairs again.
  }
  return memory;
}

/** Written, and emptied, at once — never a deletion still on its way when the person pairs again. */
function keep(session: Session | null): void {
  memory = session;
  try {
    SecureStore.setItem(KEY, session ? JSON.stringify(session) : "", KEYCHAIN);
  } catch {
    // Kept for as long as the app is open, then the person pairs again.
  }
}

export const calls = {
  available: native !== null,
  getSession: () => (native ? native.getSession() : kept()),
  signedOut: () => native?.signedOut() ?? false,
  setSession: (baseUrl: string, token: string, host: string | null) => (native ? native.setSession(baseUrl, token, host) : keep({ baseUrl, token, host })),
  clearSession: () => (native ? native.clearSession() : keep(null)),
  getCallSync: () => native?.getCallSync() ?? { on: false, from: 0, lastSyncAt: 0 },
  setCallSync: (on: boolean) => native?.setCallSync(on),
  getRecordings: () => native?.getRecordings() ?? false,
  recordingsPermitted: () => native?.recordingsPermitted() ?? false,
  setRecordings: (on: boolean) => native?.setRecordings(on),
  syncNow: async () => (native ? native.syncNow() : { sent: 0, logged: 0, error: null }),
  ignoresBatteryOptimizations: () => native?.ignoresBatteryOptimizations() ?? true,
  openBatterySettings: () => native?.openBatterySettings(),
};

/** The workspace's screen rules on this phone (src/lib/screen-rules.tsx): told of screenshots, and blocking them. */
export const screen = {
  /** Android 14 and later tell the app when a screenshot is taken; elsewhere nothing can. */
  detectable: () => native?.screenshotsDetectable() ?? false,
  setBlocked: (blocked: boolean) => native?.setScreenshotsBlocked(blocked),
  onScreenshot: (listener: () => void): (() => void) => {
    const sub = native?.addListener("onScreenshot", listener);
    return () => sub?.remove();
  },
};
