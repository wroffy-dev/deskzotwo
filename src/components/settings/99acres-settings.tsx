"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { connect99acresAction, disconnect99acresAction, pull99acresNow, set99acresOwnerAction, type View99acres } from "@/actions/99acres";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm";
import { Input, Label, Select } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";

const when = (d: Date | string | null) =>
  d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "never";

/**
 * Settings › 99acres (src/lib/99acres): the 99acres sign-in — tried with 99acres, the last day's enquiries brought in as
 * it's checked — who enquiries go to, and a read on demand.
 */
export function NinetyNineAcresSettings({ view }: { view: View99acres }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [userName, setUserName] = useState(view.userName ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const connect = () =>
    start(async () => {
      setError(null);
      const r = await connect99acresAction(userName, password);
      if (!r.ok) return setError(r.error);
      setPassword("");
      toast.success(r.data.brought ? `99acres connected — ${r.data.brought} enquiries from the last day brought into Leads.` : "99acres connected. New enquiries come into Leads every fifteen minutes.");
      router.refresh();
    });
  const disconnect = async () => {
    const sure = await confirmAction({
      title: "Disconnect 99acres?",
      message: "No more enquiries are brought in until it's connected again. Leads already brought in stay.",
      confirmLabel: "Disconnect",
      danger: true,
    });
    if (!sure) return;
    start(async () => {
      const r = await disconnect99acresAction();
      if (!r.ok) return setError(r.error);
      router.refresh();
    });
  };
  const readNow = () =>
    start(async () => {
      const r = await pull99acresNow();
      if (!r.ok) toast.error(r.error);
      else toast.success(r.data.message);
      router.refresh();
    });
  const chooseOwner = (id: string) =>
    start(async () => {
      const r = await set99acresOwnerAction(id || null);
      if (!r.ok) toast.error(r.error);
      else toast.success(id ? "New enquiries go to the person chosen." : "New enquiries go by the lead assignment rules.");
      router.refresh();
    });

  return (
    <div className="space-y-4">
      {!view.switchedOn && (
        <p className="rounded-md border border-line bg-surface-sunken px-3 py-2 text-sm text-muted">
          99acres is switched off in Settings › Integrations: nothing is brought in until it&apos;s switched back on — and then the enquiries from the time it was off are read in, up to 30 days back.
        </p>
      )}
      <Card>
        <CardHeader className="flex items-center justify-between gap-2 text-sm font-medium text-text">
          <span>{view.connected ? `Connected as ${view.userName}` : "Connect your 99acres account"}</span>
          {view.connected && <Badge tone={view.error ? "amber" : "green"}>{view.error ? "Needs attention" : "Bringing in enquiries"}</Badge>}
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {view.connected ? (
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
              Sign in with the username and password of the 99acres account your listings and projects are under. Every new enquiry on them then comes into Leads every
              fifteen minutes, with the property it was about — assigned and scored as a website enquiry is. 99acres gives CRM access (its lead API) with its larger agency
              and builder packages: if it refuses the sign-in, ask your 99acres account manager to switch it on for your account.
            </p>
          )}
          <div className="grid max-w-md gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="acres-user">99acres username</Label>
              <Input id="acres-user" autoComplete="off" value={userName} onChange={(e) => setUserName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="acres-password">{view.connected ? "New password" : "Password"}</Label>
              <Input id="acres-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
          </div>
          {error && <p className="text-xs text-danger">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={pending || !userName.trim() || !password || !view.switchedOn} onClick={connect}>
              {pending && password ? "Checking with 99acres…" : view.connected ? "Save and check" : "Connect"}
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
            <p>By the lead assignment rules, as a website&apos;s enquiries are — by region and the rest — or all to one person.</p>
            <Select aria-label="Who 99acres enquiries go to" className="max-w-xs" value={view.ownerUserId ?? ""} disabled={pending} onChange={(e) => chooseOwner(e.target.value)}>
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
