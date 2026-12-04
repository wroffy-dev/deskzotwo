"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  connectMagicbricksKeyAction,
  pullMagicbricksNow,
  removeMagicbricksKeyAction,
  setMagicbricksOwnerAction,
  setMagicbricksPushAction,
  type ViewMagicbricks,
} from "@/actions/magicbricks";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm";
import { Input, Label, Select } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";

const when = (d: Date | string | null) =>
  d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "never";

/**
 * Settings › MagicBricks (src/lib/magicbricks): the Pull API key — tried with MagicBricks, today's enquiries brought in
 * as it's checked — the push address for MagicBricks' account manager to point the account at, who enquiries go to,
 * and a read on demand. Either way in, or both.
 */
export function MagicbricksSettings({ view, origin }: { view: ViewMagicbricks; origin: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const hasKey = !!view.keyHint;

  const connect = () =>
    start(async () => {
      setError(null);
      const r = await connectMagicbricksKeyAction(key);
      if (!r.ok) return setError(r.error);
      setKey("");
      toast.success(r.data.brought ? `MagicBricks connected — ${r.data.brought} of today's enquiries brought into Leads.` : "MagicBricks connected. New enquiries come into Leads every fifteen minutes.");
      router.refresh();
    });
  const removeKey = async () => {
    const sure = await confirmAction({
      title: "Remove the Pull API key?",
      message: "MagicBricks isn't read any more until a key is added again. Leads already brought in stay, and the push address, if it's on, keeps working.",
      confirmLabel: "Remove key",
      danger: true,
    });
    if (!sure) return;
    start(async () => {
      const r = await removeMagicbricksKeyAction();
      if (!r.ok) return setError(r.error);
      router.refresh();
    });
  };
  const readNow = () =>
    start(async () => {
      const r = await pullMagicbricksNow();
      if (!r.ok) toast.error(r.error);
      else toast.success(r.data.message);
      router.refresh();
    });
  const setPush = async (on: boolean) => {
    if (!on) {
      const sure = await confirmAction({
        title: "Turn off the push address?",
        message: "Whatever MagicBricks pushes to it is refused until it's turned on again — the address stays the same for then. Leads already brought in stay.",
        confirmLabel: "Turn off",
        danger: true,
      });
      if (!sure) return;
    }
    start(async () => {
      const r = await setMagicbricksPushAction(on);
      if (!r.ok) toast.error(r.error);
      else if (on) toast.success("Push address ready — send it to your MagicBricks account manager.");
      router.refresh();
    });
  };
  const chooseOwner = (id: string) =>
    start(async () => {
      const r = await setMagicbricksOwnerAction(id || null);
      if (!r.ok) toast.error(r.error);
      else toast.success(id ? "New enquiries go to the person chosen." : "New enquiries go by the lead assignment rules.");
      router.refresh();
    });
  const pushAddress = view.pushOn && view.pushPath ? `${origin}${view.pushPath}` : null;
  const copy = async () => {
    if (!pushAddress) return;
    await navigator.clipboard.writeText(pushAddress).then(
      () => toast.success("Push address copied."),
      () => toast.error("Couldn't copy — show it and copy it by hand."),
    );
  };

  return (
    <div className="space-y-4">
      {!view.switchedOn && (
        <p className="rounded-md border border-line bg-surface-sunken px-3 py-2 text-sm text-muted">
          MagicBricks is switched off in Settings › Integrations: nothing is brought in until it&apos;s switched back on. Then the enquiries from the time it was off are read in
          with the Pull API key, up to a week back; what MagicBricks pushed meanwhile isn&apos;t kept.
        </p>
      )}
      {!view.connected && (
        <p className="text-sm text-muted">
          MagicBricks hands enquiries to a CRM two ways, and its team sets up either for your account: a Pull API key, which Deskzo reads every fifteen minutes, or a push
          address, to which MagicBricks sends each enquiry as it arrives. Use whichever your account manager offers — or both; an enquiry that comes both ways is brought in
          once.
        </p>
      )}

      <Card>
        <CardHeader className="flex items-center justify-between gap-2 text-sm font-medium text-text">
          <span>{hasKey ? `Pull API key ${view.keyHint}` : "Pull API key"}</span>
          {hasKey && <Badge tone={view.error ? "amber" : "green"}>{view.error ? "Needs attention" : "Reading every 15 minutes"}</Badge>}
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {hasKey ? (
            <div className="space-y-1 text-muted">
              <p>
                Read {when(view.lastPulledAt)}
                {view.pulledThrough ? `, up to ${when(view.pulledThrough)}` : ""}. {view.brought.recent} {view.brought.recent === 1 ? "enquiry" : "enquiries"} brought in in the last 30 days,{" "}
                {view.brought.total} in all.
              </p>
              {view.error && <p className="text-danger">{view.error}</p>}
            </div>
          ) : (
            <p className="text-muted">
              Ask your MagicBricks account manager for the Pull API key for your account — they often send it as a whole URL, rating.magicbricks.com/mbRating/download.xml
              with the key in it. Paste the key or the URL: every new enquiry then comes into Leads every fifteen minutes, assigned and scored as a website enquiry is.
            </p>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="magicbricks-key">{hasKey ? "Replace the key" : "Key or Pull API URL"}</Label>
            <Input id="magicbricks-key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} className="max-w-md font-mono" />
          </div>
          {error && <p className="text-xs text-danger">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={pending || !key.trim() || !view.switchedOn} onClick={connect}>
              {pending && key ? "Checking with MagicBricks…" : hasKey ? "Replace key" : "Connect"}
            </Button>
            {hasKey && (
              <>
                <Button size="sm" variant="secondary" disabled={pending || !view.switchedOn} onClick={readNow}>
                  Read now
                </Button>
                <Button size="sm" variant="ghost" disabled={pending} onClick={removeKey}>
                  Remove key
                </Button>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex items-center justify-between gap-2 text-sm font-medium text-text">
          <span>Push address</span>
          {view.pushOn && <Badge tone="green">On</Badge>}
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted">
          {pushAddress ? (
            <>
              <p>
                Send this address to your MagicBricks account manager and ask for a PUSH integration on your account, with Deskzo as the CRM; they&apos;ll want your MagicBricks
                login ID too. Each enquiry then comes in the moment it reaches MagicBricks.
                {view.lastPushAt ? ` Last pushed ${when(view.lastPushAt)}.` : " Nothing has been pushed to it yet."}
              </p>
              <p className="break-all font-mono text-xs text-subtle">{shown ? pushAddress : pushAddress.replace(/[^/]+$/, "••••••")}</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="ghost" onClick={() => setShown((s) => !s)}>
                  {shown ? "Hide" : "Show"}
                </Button>
                <Button size="sm" variant="ghost" onClick={copy}>
                  Copy
                </Button>
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => setPush(false)}>
                  Turn off
                </Button>
              </div>
            </>
          ) : (
            <>
              <p>
                For each enquiry the moment it arrives, MagicBricks can push it here instead of waiting to be read. Get the address, then send it to your MagicBricks account
                manager. Anyone with the address can send enquiries to it, so share it only with MagicBricks.
              </p>
              <Button size="sm" variant="secondary" disabled={pending || !view.switchedOn} onClick={() => setPush(true)}>
                {view.pushPath ? "Turn on the push address" : "Get the push address"}
              </Button>
            </>
          )}
        </CardContent>
      </Card>

      {view.connected && (
        <Card>
          <CardHeader className="text-sm font-medium text-text">Who enquiries go to</CardHeader>
          <CardContent className="space-y-2 text-sm text-muted">
            <p>By the lead assignment rules, as a website&apos;s enquiries are — by region and the rest — or all to one person.</p>
            <Select aria-label="Who MagicBricks enquiries go to" className="max-w-xs" value={view.ownerUserId ?? ""} disabled={pending} onChange={(e) => chooseOwner(e.target.value)}>
              <option value="">The lead assignment rules</option>
              {view.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
