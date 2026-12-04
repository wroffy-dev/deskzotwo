"use client";

import { useId, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BellRing, Briefcase, CircleDollarSign, Handshake, LifeBuoy, MessageCircle, ShieldCheck, Target, Users, type LucideIcon } from "lucide-react";
import { saveMyDesktopChoices } from "@/actions/notification";
import { DESKTOP_GROUPS, type DesktopChoices, type DesktopGroupKey } from "@/lib/notifications/desktop-rules";
import { turnOnDesktopAlerts, useDesktopAlerts, watchDesktopAlerts, webPushActiveHere } from "@/components/notifications/desktop-alerts";
import { testWebPushHere } from "@/components/notifications/web-push-sync";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";

const ICONS: Record<DesktopGroupKey, LucideIcon> = {
  chat: MessageCircle,
  work: Briefcase,
  sales: Target,
  support: LifeBuoy,
  money: CircleDollarSign,
  people: Users,
  customers: Handshake,
  security: ShieldCheck,
};

const STATE_WORDS = {
  unsupported: "This browser can't show desktop notifications.",
  ask: "Off in this browser. Turn them on and the browser asks you once.",
  off: "Off in this browser.",
  blocked: "Blocked for this site. Allow notifications in the browser's site settings (the icon beside the address), then come back.",
  on: "On in this browser. A pop-up says who and where, never what was written.",
} as const;

/**
 * Desktop notifications (owner, 2 Dec 2026): this browser's switch, and which kinds the person wants — saved for them,
 * so their choices follow them to another computer; the browser's permission is asked on each one.
 */
export function DesktopNotificationsCard({ choices }: { choices: DesktopChoices }) {
  const router = useRouter();
  const { state, toggle } = useDesktopAlerts();
  const [settings, setSettings] = useState<DesktopChoices>(choices);
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const on = state === "on";
  // The server pushes to this browser, so they come with Deskzo closed too (src/components/notifications/web-push-sync.tsx).
  const pushed = useSyncExternalStore(watchDesktopAlerts, webPushActiveHere, () => false);

  function save(next: DesktopChoices) {
    setSettings(next);
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await saveMyDesktopChoices(next);
      if (!result.ok) return setError(result.error);
      setNotice("Saved.");
      // Chat's pop-ups read the choice from the page around it.
      router.refresh();
    });
  }

  function group(key: DesktopGroupKey, wanted: boolean) {
    const off = new Set(settings.off);
    if (wanted) off.delete(key);
    else off.add(key);
    save({ ...settings, off: DESKTOP_GROUPS.map((g) => g.key).filter((k) => off.has(k)) });
  }

  /**
   * A test pop-up that says what became of it. Each one is new (its own tag), as a repeated tag is replaced silently by
   * the browser; and when the browser hands it over but nothing shows, the computer itself is hiding them — Windows'
   * notification settings or Do not disturb, macOS's Focus — which a page can't see, so it says where to look.
   */
  function test() {
    setNotice(null);
    setError(null);
    void turnOnDesktopAlerts().then(async (now) => {
      if (now !== "on") return setError(STATE_WORDS[now]);
      // Through the push service when this browser has it: the same way a real one comes with Deskzo closed.
      if (webPushActiveHere()) {
        setNotice("Sending a test through this browser's push service…");
        const pushedTest = await testWebPushHere();
        if (pushedTest?.ok) return setNotice("Sent. It comes the same way with Deskzo closed. If you didn't see it, your computer or phone is hiding Deskzo's notifications — check its notification settings.");
        if (pushedTest) return setError(pushedTest.error);
      }
      setNotice("Sending a test in a moment — look at the corner of your screen.");
      // A moment's wait, so there's time to look away from the tab and see it arrive like a real one.
      setTimeout(() => {
        let alert: Notification;
        try {
          alert = new Notification("Deskzo notifications are working", {
            body: "This is how a new task, lead or message will reach you.",
            tag: `deskzo-test-${Date.now()}`,
            silent: !settings.sound,
            icon: "/api/pwa/icon/192",
          });
        } catch {
          return setError("This browser only shows notifications from an installed app. Install Deskzo from the browser's menu, or use Chrome or Edge on a computer.");
        }
        alert.onclick = () => {
          window.focus();
          alert.close();
        };
        alert.onerror = () => setError("The browser couldn't show it. Allow notifications for this site in the browser's site settings.");
        alert.onshow = () =>
          setNotice(
            `Sent. If you didn't see it, your computer is hiding it: on Windows, Settings › System › Notifications — turn on your browser and turn off Do not disturb; on a Mac, System Settings › Notifications › your browser, and Focus off.`,
          );
      }, 1500);
    });
  }

  return (
    <Card>
      <CardHeader className="flex items-start justify-between gap-3">
        <div>
          <p id={titleId} className="text-sm font-medium text-text">
            Desktop notifications
          </p>
          <p className="mt-0.5 text-xs text-muted">{STATE_WORDS[state]}</p>
          {on && pushed && <p className="mt-0.5 text-xs text-muted">They come even with Deskzo closed, here.</p>}
        </div>
        {state !== "unsupported" && state !== "blocked" && <Switch checked={on} onChange={toggle} aria-labelledby={titleId} />}
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={settings.sound} disabled={pending} onChange={(e) => save({ ...settings, sound: e.target.checked })} className="h-4 w-4" />
            With a sound
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={settings.officeHoursOnly}
              disabled={pending}
              onChange={(e) => save({ ...settings, officeHoursOnly: e.target.checked })}
              className="h-4 w-4"
            />
            Only during office hours
          </label>
          <Button type="button" variant="secondary" size="sm" onClick={test} disabled={state === "unsupported" || state === "blocked"}>
            <BellRing className="h-3.5 w-3.5" aria-hidden />
            Send a test
          </Button>
        </div>

        <ul role="list" className="divide-y divide-line border-t border-line">
          {DESKTOP_GROUPS.map((g) => {
            const Icon = ICONS[g.key];
            const wanted = !settings.off.includes(g.key);
            const labelId = `${titleId}-${g.key}`;
            return (
              <li key={g.key} className="flex items-center gap-3 py-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-sunken text-muted">
                  <Icon className="h-4 w-4" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span id={labelId} className="block font-medium text-text">
                    {g.label}
                  </span>
                  <span className="block text-xs text-muted">{g.blurb}</span>
                </span>
                <Switch checked={wanted} disabled={pending} onChange={(next) => group(g.key, next)} aria-labelledby={labelId} />
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-subtle">
          They come while Deskzo is open in a tab, even one behind other windows — not once the browser is closed. Which kinds you get is saved for you; each
          computer&apos;s browser asks once whether Deskzo may show them.
        </p>
        {notice && (
          <p role="status" className="text-xs text-success">
            {notice}
          </p>
        )}
        {error && (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
