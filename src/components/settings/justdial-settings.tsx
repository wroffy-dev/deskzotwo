"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { connectJustdial, disconnectJustdial, setJustdialOwnerAction, type JustdialView } from "@/actions/justdial";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm";
import { Select } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";

const when = (d: Date | string | null) =>
  d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "never";

/** What the company sends its JustDial account manager: the address, and how JustDial is to call it. */
export function justdialEmail(address: string): string {
  return [
    "Hello,",
    "",
    "Please switch on lead delivery (the lead API) for our JustDial listing, so that each new enquiry is sent to our CRM at this address:",
    "",
    address,
    "",
    "A GET request with the enquiry's fields in the query string (leadid, prefix, name, mobile, phone, email, category, city, area, pincode, date, time) is what our CRM expects. Please send a test enquiry once it's set up.",
    "",
    "Thank you.",
  ].join("\n");
}

/**
 * Settings › JustDial (src/lib/justdial): the address the company's listing sends each enquiry to — made here, given to
 * the JustDial account manager — a new one when the old got out, and who enquiries go to.
 */
export function JustdialSettings({ view, origin }: { view: JustdialView; origin: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const address = view.pushPath ? `${origin}${view.pushPath}` : null;

  const connect = (fresh: boolean) =>
    start(async () => {
      setError(null);
      const r = await connectJustdial(fresh);
      if (!r.ok) return setError(r.error);
      toast.success(fresh ? "A new address is made — send it to JustDial. The old one no longer works." : "JustDial is on. Send the address below to your JustDial account manager.");
      setShown(true);
      router.refresh();
    });
  const renew = async () => {
    const sure = await confirmAction({
      title: "Make a new address?",
      message: "The old address stops working at once, so no enquiry comes in until JustDial is given the new one. Do this if the old address got out.",
      confirmLabel: "Make a new address",
      danger: true,
    });
    if (sure) connect(true);
  };
  const disconnect = async () => {
    const sure = await confirmAction({
      title: "Disconnect JustDial?",
      message: "Enquiries JustDial sends are no longer brought in, and JustDial can't send them again later. Leads already brought in stay, and the address stays the same for when it's connected again.",
      confirmLabel: "Disconnect",
      danger: true,
    });
    if (!sure) return;
    start(async () => {
      const r = await disconnectJustdial();
      if (!r.ok) return setError(r.error);
      router.refresh();
    });
  };
  const chooseOwner = (id: string) =>
    start(async () => {
      const r = await setJustdialOwnerAction(id || null);
      if (!r.ok) toast.error(r.error);
      else toast.success(id ? "New enquiries go to the person chosen." : "New enquiries go by the lead assignment rules.");
      router.refresh();
    });
  const copy = async (what: string, said: string) => {
    await navigator.clipboard.writeText(what).then(
      () => toast.success(said),
      () => toast.error("Couldn't copy — show it and copy it by hand."),
    );
  };

  return (
    <div className="space-y-4">
      {!view.switchedOn && (
        <p className="rounded-md border border-line bg-surface-sunken px-3 py-2 text-sm text-muted">
          JustDial is switched off in Settings › Integrations: enquiries JustDial sends are answered but not brought in, and JustDial can&apos;t send them again later.
        </p>
      )}
      <Card>
        <CardHeader className="flex items-center justify-between gap-2 text-sm font-medium text-text">
          <span>{view.connected ? "Connected" : "Connect your JustDial listing"}</span>
          {view.connected && <Badge tone={view.error ? "amber" : view.lastPushAt ? "green" : "amber"}>{view.error ? "Needs attention" : view.lastPushAt ? "Bringing in enquiries" : "Waiting for JustDial"}</Badge>}
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {view.connected ? (
            <div className="space-y-1 text-muted">
              <p>
                {view.lastPushAt ? `Last enquiry from JustDial ${when(view.lastPushAt)}. ` : "Nothing from JustDial yet — once its account manager sets the address up, each enquiry arrives here at once. "}
                {view.brought.recent} {view.brought.recent === 1 ? "enquiry" : "enquiries"} brought in in the last 30 days, {view.brought.total} in all.
              </p>
              {view.error && <p className="text-danger">{view.error}</p>}
            </div>
          ) : (
            <p className="text-muted">
              JustDial has no key to paste: it sends each enquiry on your listing to an address you give it. Make the address here, then send it to your JustDial account
              manager, who switches your listing on to send there. Each enquiry then comes into Leads the moment it&apos;s made — marked JustDial, with what they looked for and
              where — assigned and scored as a website enquiry is. JustDial&apos;s lead delivery is part of its paid listings.
            </p>
          )}
          {error && <p className="text-xs text-danger">{error}</p>}
          <div className="flex flex-wrap gap-2">
            {!view.connected && (
              <Button size="sm" disabled={pending || !view.switchedOn} onClick={() => connect(false)}>
                {pending ? "Making the address…" : "Make the address"}
              </Button>
            )}
            {view.connected && (
              <>
                <Button size="sm" variant="secondary" disabled={pending || !view.switchedOn} onClick={renew}>
                  Make a new address
                </Button>
                <Button size="sm" variant="ghost" disabled={pending} onClick={disconnect}>
                  Disconnect
                </Button>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {view.connected && address && (
        <Card>
          <CardHeader className="text-sm font-medium text-text">Send it to JustDial</CardHeader>
          <CardContent className="space-y-2 text-sm text-muted">
            <p>
              JustDial has no screen to enter it in: email it to your JustDial account manager and ask them to switch on lead delivery for your listing. Anybody with this
              address can send leads in, so give it to JustDial alone — if it gets out, make a new one.
            </p>
            <p className="break-all font-mono text-xs text-subtle">{shown ? address : address.replace(/[^/]+$/, "••••••")}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" onClick={() => setShown((s) => !s)}>
                {shown ? "Hide" : "Show"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => copy(address, "Address copied.")}>
                Copy the address
              </Button>
              <Button size="sm" variant="ghost" onClick={() => copy(justdialEmail(address), "Email copied — paste it into a mail to your account manager.")}>
                Copy an email to JustDial
              </Button>
            </div>
            <p className="text-xs text-subtle">Opening the address in a browser answers NO LEADID — that&apos;s how you can tell it&apos;s working before JustDial sends a real one.</p>
          </CardContent>
        </Card>
      )}

      {view.connected && (
        <Card>
          <CardHeader className="text-sm font-medium text-text">Who enquiries go to</CardHeader>
          <CardContent className="space-y-2 text-sm text-muted">
            <p>By the lead assignment rules, as a website&apos;s enquiries are — by product, region and the rest — or all to one person.</p>
            <Select aria-label="Who JustDial enquiries go to" className="max-w-xs" value={view.ownerUserId ?? ""} disabled={pending} onChange={(e) => chooseOwner(e.target.value)}>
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
