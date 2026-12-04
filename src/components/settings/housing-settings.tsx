"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { connectHousingAction, pullHousingNow, removeHousingKeyAction, setHousingOwnerAction, setHousingPushAction, type ViewHousing } from "@/actions/housing";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm";
import { Input, Label, Select } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";

const when = (d: Date | string | null) =>
  d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "never";

/**
 * Settings › Housing.com (src/lib/housing). It has four parts, and the company can use either way in, or both:
 *   · the ID and API key, tried with Housing.com, the last day's enquiries brought in as they're checked;
 *   · the push address, for Housing.com's team to point the account at;
 *   · who enquiries go to;
 *   · a read on demand.
 */
export function HousingSettings({ view, origin }: { view: ViewHousing; origin: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [profileId, setProfileId] = useState("");
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const hasKey = !!view.keyHint;

  const connect = () =>
    start(async () => {
      setError(null);
      const r = await connectHousingAction(profileId, key);
      if (!r.ok) return setError(r.error);
      setProfileId("");
      setKey("");
      toast.success(r.data.brought ? `Housing.com connected. ${r.data.brought} of the last day's enquiries brought into Leads.` : "Housing.com connected. New enquiries come into Leads every fifteen minutes.");
      router.refresh();
    });
  const removeKey = async () => {
    const sure = await confirmAction({
      title: "Remove the API key?",
      message: "Housing.com isn't read any more until a key is added again. Leads already brought in stay, and the push address, if it's on, keeps working.",
      confirmLabel: "Remove key",
      danger: true,
    });
    if (!sure) return;
    start(async () => {
      const r = await removeHousingKeyAction();
      if (!r.ok) return setError(r.error);
      router.refresh();
    });
  };
  const readNow = () =>
    start(async () => {
      const r = await pullHousingNow();
      if (!r.ok) toast.error(r.error);
      else toast.success(r.data.message);
      router.refresh();
    });
  const setPush = async (on: boolean) => {
    if (!on) {
      const sure = await confirmAction({
        title: "Turn off the push address?",
        message: "Whatever Housing.com pushes to it is refused until it's turned on again. The address stays the same for then, and leads already brought in stay.",
        confirmLabel: "Turn off",
        danger: true,
      });
      if (!sure) return;
    }
    start(async () => {
      const r = await setHousingPushAction(on);
      if (!r.ok) toast.error(r.error);
      else if (on) toast.success("Push address ready. Send it to your Housing.com account manager.");
      router.refresh();
    });
  };
  const chooseOwner = (id: string) =>
    start(async () => {
      const r = await setHousingOwnerAction(id || null);
      if (!r.ok) toast.error(r.error);
      else toast.success(id ? "New enquiries go to the person chosen." : "New enquiries go by the lead assignment rules.");
      router.refresh();
    });
  const pushAddress = view.pushOn && view.pushPath ? `${origin}${view.pushPath}` : null;
  const copy = async () => {
    if (!pushAddress) return;
    await navigator.clipboard.writeText(pushAddress).then(
      () => toast.success("Push address copied."),
      () => toast.error("Couldn't copy. Show it and copy it by hand."),
    );
  };

  return (
    <div className="space-y-4">
      {!view.switchedOn && (
        <p className="rounded-md border border-line bg-surface-sunken px-3 py-2 text-sm text-muted">
          Housing.com is switched off in Settings › Integrations, so nothing is brought in until it&apos;s switched back on. Then the enquiries from the time it was off are
          read in with the API key, up to a week back. What Housing.com pushed meanwhile isn&apos;t kept.
        </p>
      )}
      {!view.connected && (
        <p className="text-sm text-muted">
          Housing.com hands enquiries to a CRM two ways, and its team sets up either for your account. One is its lead API: Housing.com gives you an ID and an API key, and
          Deskzo reads it every fifteen minutes. The other is a push address, to which Housing.com sends each enquiry as it arrives. Use whichever your account manager
          offers, or both. An enquiry that comes both ways is brought in once.
        </p>
      )}

      <Card>
        <CardHeader className="flex items-center justify-between gap-2 text-sm font-medium text-text">
          <span>{hasKey ? `Lead API · ID ${view.profileId} · key ${view.keyHint}` : "Lead API"}</span>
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
              Ask your Housing.com account manager to register Deskzo as your CRM for builder leads. They&apos;ll send an ID for your account and an API key. Enter both, and
              every new enquiry comes into Leads every fifteen minutes, assigned and scored as a website enquiry is.
            </p>
          )}
          {view.unreachable > 0 && (
            <p className="text-xs text-muted">
              {view.unreachable} {view.unreachable === 1 ? "enquiry" : "enquiries"} in the last 30 days came with nothing to reach them by, such as a masked number and no
              email, so {view.unreachable === 1 ? "it wasn't" : "they weren't"} made into leads. Ask your account manager whether your plan includes enquirers&apos; numbers.
            </p>
          )}
          <div className="grid max-w-md gap-3 sm:grid-cols-[10rem_1fr]">
            <div className="space-y-1.5">
              <Label htmlFor="housing-id">{hasKey ? "New ID" : "ID"}</Label>
              <Input id="housing-id" autoComplete="off" value={profileId} onChange={(e) => setProfileId(e.target.value)} className="font-mono" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="housing-key">{hasKey ? "New API key" : "API key"}</Label>
              <Input id="housing-key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} className="font-mono" />
            </div>
          </div>
          {error && <p className="text-xs text-danger">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={pending || !profileId.trim() || !key.trim() || !view.switchedOn} onClick={connect}>
              {pending && key ? "Checking with Housing.com…" : hasKey ? "Replace key" : "Connect"}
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
                Send this address to your Housing.com account manager and ask them to push your leads to it, with Deskzo as the CRM. Each enquiry then comes in the moment
                it reaches Housing.com.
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
                Housing.com can push each enquiry here the moment it arrives, instead of waiting to be read. Get the address, then send it to your Housing.com account
                manager. Anyone with the address can send enquiries to it, so share it only with Housing.com.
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
            <p>By the lead assignment rules, as a website&apos;s enquiries are (by region and the rest), or all to one person.</p>
            <Select aria-label="Who Housing.com enquiries go to" className="max-w-xs" value={view.ownerUserId ?? ""} disabled={pending} onChange={(e) => chooseOwner(e.target.value)}>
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
