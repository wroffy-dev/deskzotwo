"use client";

import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CONNECT_MESSAGE } from "@/lib/inbox/connect-shared";

/**
 * The deskzo.com window that runs Meta's WhatsApp sign-up for a workspace (src/app/platform-site/whatsapp/connect).
 * Meta's SDK is started with Deskzo's app here — the one domain on the app's allow list — and its pop-up opened from
 * a click. What it hands back, a one-time code (FB.login) and the number it connected (a message from facebook.com),
 * goes to the workspace's page that opened this window, at its own address only, with the nonce it waits for.
 */

type MetaApp = { appId: string; configId: string; version: string };
type FB = {
  init: (options: Record<string, unknown>) => void;
  login: (callback: (response: { authResponse?: { code?: string } | null }) => void, options: Record<string, unknown>) => void;
};
declare global {
  interface Window {
    FB?: FB;
    fbAsyncInit?: () => void;
  }
}

const SDK = "https://connect.facebook.net/en_US/sdk.js";

function loadSdk(app: MetaApp): Promise<FB> {
  return new Promise((resolve, reject) => {
    const started = () => {
      window.FB!.init({ appId: app.appId, autoLogAppEvents: true, xfbml: false, version: app.version });
      resolve(window.FB!);
    };
    if (window.FB) return started();
    window.fbAsyncInit = started;
    if (document.querySelector(`script[src="${SDK}"]`)) return;
    const script = document.createElement("script");
    script.src = SDK;
    script.async = true;
    script.defer = true;
    script.crossOrigin = "anonymous";
    script.onerror = () => reject(new Error("Meta's sign-up couldn't load. Check the connection, or that nothing in the browser blocks facebook.com."));
    document.body.appendChild(script);
  });
}

/** What Meta's pop-up says when it ends: the number and account it connected, or that it was left. */
function signupEvent(event: MessageEvent): { phoneNumberId: string; wabaId: string } | "cancelled" | null {
  let host = "";
  try {
    host = new URL(event.origin).hostname;
  } catch {
    return null;
  }
  if (host !== "facebook.com" && !host.endsWith(".facebook.com")) return null;
  let data: { type?: string; event?: string; data?: { phone_number_id?: string; waba_id?: string } };
  try {
    data = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
  } catch {
    return null;
  }
  if (data?.type !== "WA_EMBEDDED_SIGNUP") return null;
  if (data.event === "CANCEL" || data.event === "ERROR") return "cancelled";
  const phoneNumberId = String(data.data?.phone_number_id ?? "");
  const wabaId = String(data.data?.waba_id ?? "");
  return phoneNumberId && wabaId ? { phoneNumberId, wabaId } : null;
}

export function WhatsAppConnectWindow({ app, origin, nonce, workspace }: { app: MetaApp; origin: string; nonce: string; workspace: string }) {
  const [state, setState] = useState<"ready" | "waiting" | "done" | "error">("ready");
  const [error, setError] = useState<string | null>(null);
  const got = useRef<{ code: string | null; number: { phoneNumberId: string; wabaId: string } | null }>({ code: null, number: null });

  // Back to the workspace's page — its address alone — once both halves are in, or to say it was left.
  const hand = (payload: Record<string, unknown>) => {
    window.opener?.postMessage({ type: CONNECT_MESSAGE, nonce, ...payload }, origin);
  };
  const finish = () => {
    const { code, number } = got.current;
    if (!code || !number) return;
    if (!window.opener) {
      setState("error");
      setError("The workspace page that opened this window was closed. Press “Connect…” there again.");
      return;
    }
    hand({ code, ...number });
    setState("done");
    window.setTimeout(() => window.close(), 1200);
  };
  const finishRef = useRef(finish);
  useEffect(() => {
    finishRef.current = finish;
  });

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const said = signupEvent(event);
      if (!said) return;
      if (said === "cancelled") {
        hand({ cancelled: true });
        setState("error");
        setError("The sign-up was closed before it finished. Nothing was connected.");
        return;
      }
      got.current.number = said;
      finishRef.current();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function start() {
    setError(null);
    got.current = { code: null, number: null };
    let fb: FB;
    try {
      fb = await loadSdk(app);
    } catch (err) {
      setState("error");
      setError(err instanceof Error ? err.message : String(err));
      return;
    }
    setState("waiting");
    fb.login(
      (response) => {
        const code = response.authResponse?.code ?? null;
        if (!code) {
          hand({ cancelled: true });
          setState("error");
          setError("The sign-up was closed before it finished. Nothing was connected.");
          return;
        }
        got.current.code = code;
        finishRef.current();
      },
      {
        config_id: app.configId,
        response_type: "code",
        override_default_response_type: true,
        extras: { setup: {}, featureType: "whatsapp_business_app_onboarding", sessionInfoVersion: "3" },
      },
    );
  }

  return (
    <div className="space-y-4 text-center">
      <Smartphone aria-hidden="true" className="mx-auto h-8 w-8 text-success" />
      <h1 className="text-lg font-semibold text-text">Connect your WhatsApp Business app</h1>
      <p className="text-sm text-muted">
        For <span className="font-medium text-text">{workspace}</span>. Have your phone ready with WhatsApp Business. Meta&apos;s window opens: sign in to Facebook,
        choose the business, then scan the QR code from the app (Settings › Linked devices) and allow sharing your chats.
      </p>
      {state === "done" ? (
        <p className="text-sm text-success">Done — back to your workspace. This window closes by itself.</p>
      ) : (
        <Button disabled={state === "waiting"} onClick={() => void start()}>
          {state === "waiting" && <LoaderCircle aria-hidden="true" className="mr-1 h-4 w-4 animate-spin" />}
          {state === "waiting" ? "Waiting for Meta…" : "Continue with Facebook"}
        </Button>
      )}
      <div aria-live="polite">{error && <p className="text-sm text-danger">{error}</p>}</div>
    </div>
  );
}
