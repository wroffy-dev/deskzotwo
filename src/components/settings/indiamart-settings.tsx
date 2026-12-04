"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { connectIndiamart, disconnectIndiamart, pullIndiamartNow, setIndiamartOwnerAction, type IndiamartView } from "@/actions/indiamart";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm";
import { Input, Label, Select } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";

const when = (d: Date | string | null) =>
  d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "never";

/**
 * Settings › IndiaMART (src/lib/indiamart): paste the Lead Manager key — tried with IndiaMART, the last day's enquiries
 * brought in as it's checked — choose who enquiries go to, read now, and the push address for enquiries the moment
 * they arrive.
 */
export function IndiamartSettings({ view, origin }: { view: IndiamartView; origin: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(false);

  const connect = () =>
    start(async () => {
      setError(null);
      const r = await connectIndiamart(key);
      if (!r.ok) return setError(r.error);
      setKey("");
      toast.success(r.data.brought ? `IndiaMART connected — ${r.data.brought} enquiries from the last day brought into Leads.` : "IndiaMART connected. New enquiries come into Leads every ten minutes.");
      router.refresh();
    });
  const disconnect = async () => {
    const sure = await confirmAction({
      title: "Disconnect IndiaMART?",
      message: "No more enquiries are brought in until a key is added again. Leads already brought in stay, and the push address stays the same.",
      confirmLabel: "Disconnect",
      danger: true,
    });
    if (!sure) return;
    start(async () => {
      const r = await disconnectIndiamart();
      if (!r.ok) return setError(r.error);
      router.refresh();
    });
  };
  const readNow = () =>
    start(async () => {
      const r = await pullIndiamartNow();
      if (!r.ok) toast.error(r.error);
      else toast.success(r.data.message);
      router.refresh();
    });
  const chooseOwner = (id: string) =>
    start(async () => {
      const r = await setIndiamartOwnerAction(id || null);
      if (!r.ok) toast.error(r.error);
      else toast.success(id ? "New enquiries go to the person chosen." : "New enquiries go by the lead assignment rules.");
      router.refresh();
    });
  const pushAddress = view.pushPath ? `${origin}${view.pushPath}` : null;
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
          IndiaMART is switched off in Settings › Integrations: nothing is brought in until it&apos;s switched back on — and then the enquiries from the time it was off are read in.
        </p>
      )}
      <Card>
        <CardHeader className="flex items-center justify-between gap-2 text-sm font-medium text-text">
          <span>{view.connected ? "Connected" : "Connect your IndiaMART Lead Manager"}</span>
          {view.connected && <Badge tone={view.error ? "amber" : "green"}>{view.error ? "Needs attention" : "Bringing in enquiries"}</Badge>}
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {view.connected ? (
            <div className="space-y-1 text-muted">
              <p>
                Read {when(view.lastPulledAt)}
                {view.pulledThrough ? `, up to ${when(view.pulledThrough)}` : ""}. {view.brought.recent} {view.brought.recent === 1 ? "enquiry" : "enquiries"} brought in in the last 30 days,{" "}
                {view.brought.total} in all.
                {view.lastPushAt ? ` Last pushed by IndiaMART ${when(view.lastPushAt)}.` : ""}
              </p>
              {view.error && <p className="text-danger">{view.error}</p>}
            </div>
          ) : (
            <p className="text-muted">
              In IndiaMART&apos;s seller panel, open Lead Manager › Import/Export Leads › Pull API and generate the CRM key — IndiaMART emails it to your primary address. Paste
              it here: every new enquiry — direct enquiries, buy-leads you&apos;ve bought, calls and WhatsApp enquiries — then comes into Leads every ten minutes, assigned and
              scored as a website enquiry is. The Pull API is part of IndiaMART&apos;s paid plans.
            </p>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="indiamart-key">{view.connected ? "Replace the key" : "CRM key"}</Label>
            <Input id="indiamart-key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} className="max-w-md font-mono" />
          </div>
          {error && <p className="text-xs text-danger">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={pending || !key.trim() || !view.switchedOn} onClick={connect}>
              {pending && key ? "Checking with IndiaMART…" : view.connected ? "Replace key" : "Connect"}
            </Button>
            {view.connected && (
              <>
                <Button size="sm" variant="secondary" disabled={pending || !view.switchedOn} onClick={readNow}>
                  Read now
                </Button>
                <Button size="sm" variant="ghost" disabled={pending} onClick={disconnect}>
                  Disconnect
                </Button>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {view.connected && (
        <Card>
          <CardHeader className="text-sm font-medium text-text">Who enquiries go to</CardHeader>
          <CardContent className="space-y-2 text-sm text-muted">
            <p>By the lead assignment rules, as a website&apos;s enquiries are — by product, region and the rest — or all to one person.</p>
            <Select aria-label="Who IndiaMART enquiries go to" className="max-w-xs" value={view.ownerUserId ?? ""} disabled={pending} onChange={(e) => chooseOwner(e.target.value)}>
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

      {view.connected && pushAddress && (
        <Card>
          <CardHeader className="text-sm font-medium text-text">The moment they arrive (optional)</CardHeader>
          <CardContent className="space-y-2 text-sm text-muted">
            <p>
              Reading every ten minutes needs nothing more. For each enquiry the moment it arrives, open Lead Manager › Import/Export Leads › Push API, choose Other, and give
              IndiaMART this address as its Webhook Listener URL (IndiaMART confirms it with an OTP to your primary mobile). An enquiry that comes both ways is brought in once.
            </p>
            <p className="break-all font-mono text-xs text-subtle">{shown ? pushAddress : pushAddress.replace(/[^/]+$/, "••••••")}</p>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setShown((s) => !s)}>
                {shown ? "Hide" : "Show"}
              </Button>
              <Button size="sm" variant="ghost" onClick={copy}>
                Copy
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
