"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  connectCallerdesk,
  deleteTelephonyRoute,
  connectKnowlarity,
  disconnectTelephony,
  newWebhookAddress,
  saveMissedCallsPerson,
  saveTelephonyAgent,
  saveTelephonyRoute,
  syncTelephonyNow,
  telephonyMembers,
  type TelephonyRouteView,
  type TelephonyView,
} from "@/actions/telephony";
import type { TelephonyMember } from "@/lib/telephony/types";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { SearchSelect } from "@/components/ui/search-select";
import { useClock } from "@/components/time/clock-provider";
import { confirmAction } from "@/components/ui/confirm";

type Provider = "CALLERDESK" | "KNOWLARITY";
const NAMES: Record<Provider, string> = { CALLERDESK: "CallerDesk", KNOWLARITY: "Knowlarity" };
const CHANNELS = ["Basic", "Advance", "Premium", "Enterprise"] as const;

/**
 * Settings › Cloud calling (owner, 26 Oct 2026 — src/lib/telephony): the account — CallerDesk's or, since 4 Dec 2026,
 * Knowlarity's, one at a time — its webhook's address, whose phone is whose, and who a missed call nobody owns goes
 * to — each saved on its own.
 */
export function TelephonySettings({ view }: { view: TelephonyView }) {
  if (!view.migrated) {
    return <p className="text-sm text-muted">This workspace is still being updated for cloud calling. Come back in a few minutes.</p>;
  }
  const current = view.connection;
  return (
    <div className="space-y-6">
      {current && !current.switchedOn && (
        <p className="rounded-md border border-line bg-surface-sunken px-3 py-2 text-sm text-muted">
          {current.name} is switched off in <Link href="/settings/integrations" className="underline">Settings › Integrations</Link>: Call buttons don&apos;t ring through it and no calls
          come in until it&apos;s switched back on — then the calls from the time it was off are read in.
        </p>
      )}
      {current ? current.provider === "KNOWLARITY" ? <KnowlarityCard view={view} /> : <AccountCard view={view} /> : <ProviderChoice view={view} />}
      {current && (
        <>
          <WebhookCard url={current.webhookUrl} provider={current.provider} />
          {current.provider === "KNOWLARITY" ? <KnowlarityAgentsCard view={view} /> : <MembersCard view={view} />}
          <RoutesCard view={view} />
          <MissedCallsCard view={view} />
        </>
      )}
    </div>
  );
}

function useSave() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const run = (work: () => Promise<{ ok: true; done?: string } | { ok: false; error: string }>, done: string) => {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await work();
      if (!result.ok) return setError(result.error);
      setNotice(result.done ?? done);
      router.refresh();
    });
  };
  const messages = (
    <>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {notice && <p role="status" className="text-sm text-success">{notice}</p>}
    </>
  );
  return { pending, run, messages };
}

const keyOf = (n: string | null | undefined) => {
  const d = (n ?? "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : null;
};

// ─── Which provider ──────────────────────────────────────────────────────────────────────────

/** Nothing connected: CallerDesk or Knowlarity — whichever is switched on in Settings › Integrations. */
function ProviderChoice({ view }: { view: TelephonyView }) {
  const offered = (["CALLERDESK", "KNOWLARITY"] as const).filter((p) => view.switchedOn[p]);
  const [choice, setChoice] = useState<Provider | null>(offered[0] ?? null);
  if (!choice) {
    return (
      <p className="text-sm text-muted">
        CallerDesk and Knowlarity are both switched off in <Link href="/settings/integrations" className="underline">Settings › Integrations</Link>. Switch one on there to connect it.
      </p>
    );
  }
  return (
    <div className="space-y-4">
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium text-text">Your cloud calling provider</legend>
        <div className="flex flex-wrap gap-2">
          {(["CALLERDESK", "KNOWLARITY"] as const).map((p) => (
            <label
              key={p}
              className={`flex min-w-48 flex-1 cursor-pointer items-start gap-2 rounded-base border p-3 text-sm ${choice === p ? "border-brand bg-surface-sunken" : "border-line"} ${view.switchedOn[p] ? "" : "cursor-not-allowed opacity-60"}`}
            >
              <input type="radio" name="telephony-provider" className="mt-0.5 h-4 w-4" checked={choice === p} disabled={!view.switchedOn[p]} onChange={() => setChoice(p)} />
              <span>
                <span className="block font-medium text-text">{NAMES[p]}</span>
                <span className="block text-xs text-muted">
                  {!view.switchedOn[p] ? "Switched off in Settings › Integrations" : p === "CALLERDESK" ? "One API key from CallerDesk." : "SuperReceptionist — its SR API key and an application access key."}
                </span>
              </span>
            </label>
          ))}
        </div>
        <p className="text-xs text-subtle">One account at a time. Calls already logged stay if you move from one to the other.</p>
      </fieldset>
      {choice === "KNOWLARITY" ? <KnowlarityCard view={view} /> : <AccountCard view={view} />}
    </div>
  );
}

/** What it does here (owner, 30 Oct 2026): calls and recordings always; outgoing and incoming as chosen. */
function WhatItDoes(props: { name: string; outgoing: boolean; setOutgoing: (v: boolean) => void; incoming: boolean; setIncoming: (v: boolean) => void }) {
  const { name } = props;
  return (
    <fieldset className="space-y-2 sm:col-span-2">
      <legend className="mb-1 text-sm font-medium text-text">What {name} does here</legend>
      <label className="flex items-start gap-2 text-sm text-text">
        <input type="checkbox" checked disabled className="mt-0.5 h-4 w-4" />
        <span>
          Calls and recordings
          <span className="block text-xs text-muted">Always: every call on your {name} numbers, in and out, comes to Calls with its recording.</span>
        </span>
      </label>
      <label className="flex items-start gap-2 text-sm text-text">
        <input type="checkbox" checked={props.outgoing} onChange={(e) => props.setOutgoing(e.target.checked)} className="mt-0.5 h-4 w-4" />
        <span>
          Outgoing — Call buttons ring through {name}
          <span className="block text-xs text-muted">{name} rings your phone, then the customer, who sees the business number. Off, Call buttons stay as they are.</span>
        </span>
      </label>
      <label className="flex items-start gap-2 text-sm text-text">
        <input type="checkbox" checked={props.incoming} onChange={(e) => props.setIncoming(e.target.checked)} className="mt-0.5 h-4 w-4" />
        <span>
          Incoming — a customer&apos;s missed call becomes a callback
          <span className="block text-xs text-muted">For the company&apos;s owner, due at once. Off, missed calls are only logged.</span>
        </span>
      </label>
      <p className="text-xs text-subtle">Both off is reports only.</p>
    </fieldset>
  );
}

/** Read calls now, Change and Disconnect — for whichever provider is connected. */
function LineButtons({ name, connected, open, setOpen, pending, run }: { name: string; connected: boolean; open: boolean; setOpen: (f: (o: boolean) => boolean) => void } & Pick<ReturnType<typeof useSave>, "pending" | "run">) {
  return (
    <div className="flex flex-wrap gap-2">
      {connected && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={pending}
          onClick={() =>
            run(
              () => syncTelephonyNow().then((r) => (r.ok ? { ok: true as const, done: `${r.data.calls} calls read, ${r.data.logged} logged${r.data.done ? "." : " — the rest on the next read."}${r.data.note ? ` (${r.data.note})` : ""}` } : r)),
              "Read.",
            )
          }
        >
          Read calls now
        </Button>
      )}
      <Button type="button" variant="secondary" size="sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {connected ? "Change" : "Connect"}
      </Button>
      {connected && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={pending}
          onClick={async () => {
            if (!(await confirmAction(`Disconnect ${name}? Its key is wiped, Call buttons stop ringing through it and new calls stop coming in. The calls already logged stay.`))) return;
            run(() => disconnectTelephony().then((r) => (r.ok ? { ok: true as const } : r)), `${name} disconnected.`);
          }}
        >
          Disconnect
        </Button>
      )}
    </div>
  );
}

// ─── CallerDesk ──────────────────────────────────────────────────────────────────────────────

function AccountCard({ view }: { view: TelephonyView }) {
  const clock = useClock();
  const { pending, run, messages } = useSave();
  const current = view.connection?.provider === "CALLERDESK" ? view.connection : null;
  const [open, setOpen] = useState(!current);
  const [authCode, setAuthCode] = useState("");
  const [deskphone, setDeskphone] = useState(current?.deskphone ?? "");
  const [outgoing, setOutgoing] = useState(!current || !!current.deskphone);
  const [incoming, setIncoming] = useState(current?.incomingCallbacks ?? true);

  const save = () =>
    run(
      () =>
        connectCallerdesk({ authCode: authCode.trim(), deskphone: outgoing ? deskphone.trim() : "", outgoing, incomingCallbacks: incoming }).then((r) => {
          if (!r.ok) return r;
          setAuthCode("");
          setOpen(false);
          return { ok: true as const };
        }),
      current ? "CallerDesk saved." : "CallerDesk connected. Its last 30 days of calls are read in over the next few minutes.",
    );

  return (
    <Card>
      <CardHeader className="text-sm font-medium text-text">CallerDesk</CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted">
          Connect your CallerDesk account and a Call button can ring through your business number: CallerDesk rings your phone first, then the customer, who sees the business number. Every
          call on your CallerDesk numbers — made here, made in CallerDesk, or a customer ringing in — comes back: calls to people on file are logged on Calls as whoever took them, and a
          missed one becomes a callback.
        </p>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-base border border-line p-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-text">{current?.accountName ?? "CallerDesk"}</span>
              {current ? <Badge tone="green">Connected</Badge> : <Badge>Not connected</Badge>}
            </div>
            {current && (
              <p className="text-xs text-muted">
                {current.deskphone ? (
                  <>
                    Outgoing from <span className="font-mono">{current.deskphone}</span>
                  </>
                ) : (
                  "No outgoing"
                )}
                {current.incomingCallbacks ? " · missed calls become callbacks" : " · no callbacks"} · calls and recordings · connected {clock.date(current.connectedAt)} · {current.callsKept} calls kept
                {current.lastSyncAt ? ` · calls last read ${clock.dateTime(current.lastSyncAt)}` : " · calls not read yet"}
                {current.lastError ? <span className="text-danger"> · {current.lastError}</span> : null}
              </p>
            )}
            {current?.balance && (
              <p className="text-xs text-muted">
                {[
                  current.balance.calls && `${current.balance.calls.left} call credits left${current.balance.calls.total ? ` of ${current.balance.calls.total}` : ""}`,
                  current.balance.clickToCall && `${current.balance.clickToCall.left} click-to-call${current.balance.clickToCall.total ? ` of ${current.balance.clickToCall.total}` : ""}`,
                  current.balance.endsAt && `plan ends ${clock.date(current.balance.endsAt)}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
            {current?.balance?.warning && (
              <p role="alert" className="text-sm text-warning">
                {current.balance.warning}
              </p>
            )}
          </div>
          <LineButtons name="CallerDesk" connected={!!current} open={open} setOpen={setOpen} pending={pending} run={run} />
        </div>
        {open && (
          <div className="grid gap-4 sm:grid-cols-2">
            <WhatItDoes name="CallerDesk" outgoing={outgoing} setOutgoing={setOutgoing} incoming={incoming} setIncoming={setIncoming} />
            <div className="space-y-1.5">
              <Label htmlFor="cd-key">API key</Label>
              <Input id="cd-key" type="password" value={authCode} onChange={(e) => setAuthCode(e.target.value)} placeholder={current ? "Unchanged" : ""} autoComplete="new-password" />
              <p className="text-xs text-muted">In CallerDesk: API &amp; Integration › API key. It&apos;s kept encrypted and never shown again.</p>
            </div>
            <div className={outgoing ? "space-y-1.5" : "hidden"}>
              <Label htmlFor="cd-number">Business number to call from</Label>
              <Input id="cd-number" value={deskphone} onChange={(e) => setDeskphone(e.target.value)} placeholder="The account's first number" className="font-mono" autoComplete="off" />
              <p className="text-xs text-muted">One of your CallerDesk virtual numbers (its &quot;deskphone&quot;). Left empty, the first one on the account.</p>
            </div>
            <div className="sm:col-span-2">
              <Button type="button" disabled={pending} onClick={save}>
                {pending ? "Trying the key…" : current ? "Save" : "Connect CallerDesk"}
              </Button>
            </div>
          </div>
        )}
        {messages}
      </CardContent>
    </Card>
  );
}

// ─── Knowlarity ──────────────────────────────────────────────────────────────────────────────

function KnowlarityCard({ view }: { view: TelephonyView }) {
  const clock = useClock();
  const { pending, run, messages } = useSave();
  const current = view.connection?.provider === "KNOWLARITY" ? view.connection : null;
  const [open, setOpen] = useState(!current);
  const [srKey, setSrKey] = useState("");
  const [appKey, setAppKey] = useState("");
  const [channel, setChannel] = useState<string>(current?.channel ?? "Basic");
  const [number, setNumber] = useState(current?.deskphone ?? "");
  const [outgoing, setOutgoing] = useState(!current || !!current.deskphone);
  const [incoming, setIncoming] = useState(current?.incomingCallbacks ?? true);

  const save = () =>
    run(
      () =>
        connectKnowlarity({ srKey: srKey.trim(), appKey: appKey.trim(), channel, number: outgoing ? number.trim() : "", outgoing, incomingCallbacks: incoming }).then((r) => {
          if (!r.ok) return r;
          setSrKey("");
          setAppKey("");
          setOpen(false);
          const said = current ? "Knowlarity saved." : "Knowlarity connected. Its last 30 days of calls are read in over the next few minutes.";
          return { ok: true as const, done: r.data.warning ? `${said} ${r.data.warning}` : said };
        }),
      "Knowlarity saved.",
    );

  return (
    <Card>
      <CardHeader className="text-sm font-medium text-text">Knowlarity</CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted">
          Connect your Knowlarity SuperReceptionist account and a Call button can ring through your business number: Knowlarity rings your phone first, then the customer, who sees the
          business number. Every call on the account — made here, made in Knowlarity, or a customer ringing in — comes back from Knowlarity&apos;s call log: calls to people on file are
          logged on Calls as whoever took them, and a missed one becomes a callback.
        </p>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-base border border-line p-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-text">Knowlarity{current?.channel ? ` · ${current.channel}` : ""}</span>
              {current ? <Badge tone={current.lastError ? "amber" : "green"}>{current.lastError ? "Needs attention" : "Connected"}</Badge> : <Badge>Not connected</Badge>}
            </div>
            {current && (
              <p className="text-xs text-muted">
                {current.deskphone ? (
                  <>
                    Outgoing from <span className="font-mono">{current.deskphone}</span>
                  </>
                ) : (
                  "No outgoing"
                )}
                {current.incomingCallbacks ? " · missed calls become callbacks" : " · no callbacks"} · calls and recordings · connected {clock.date(current.connectedAt)} · {current.callsKept} calls kept
                {current.lastSyncAt ? ` · calls last read ${clock.dateTime(current.lastSyncAt)}` : " · calls not read yet"}
                {current.lastError ? <span className="text-danger"> · {current.lastError}</span> : null}
              </p>
            )}
          </div>
          <LineButtons name="Knowlarity" connected={!!current} open={open} setOpen={setOpen} pending={pending} run={run} />
        </div>
        {open && (
          <div className="grid gap-4 sm:grid-cols-2">
            <WhatItDoes name="Knowlarity" outgoing={outgoing} setOutgoing={setOutgoing} incoming={incoming} setIncoming={setIncoming} />
            <div className="space-y-1.5">
              <Label htmlFor="kn-sr-key">SR API key</Label>
              <Input id="kn-sr-key" type="password" value={srKey} onChange={(e) => setSrKey(e.target.value)} placeholder={current ? "Unchanged" : ""} autoComplete="new-password" />
              <p className="text-xs text-muted">Your SuperReceptionist account&apos;s API key, from its settings. Kept encrypted and never shown again.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kn-app-key">Application access key</Label>
              <Input id="kn-app-key" type="password" value={appKey} onChange={(e) => setAppKey(e.target.value)} placeholder={current ? "Unchanged" : ""} autoComplete="new-password" />
              <p className="text-xs text-muted">From Knowlarity&apos;s developer portal (developer.knowlarity.com) — the key it calls x-api-key. Kept encrypted too.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kn-channel">Plan channel</Label>
              <Select id="kn-channel" value={channel} onChange={(e) => setChannel(e.target.value)}>
                {CHANNELS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
              <p className="text-xs text-muted">The plan your Knowlarity account is on — its API addresses are under it. Most accounts are Basic.</p>
            </div>
            <div className={outgoing ? "space-y-1.5" : "hidden"}>
              <Label htmlFor="kn-number">Business number to call from</Label>
              <Input id="kn-number" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="The account's first number" className="font-mono" autoComplete="off" />
              <p className="text-xs text-muted">One of your Knowlarity numbers (its &quot;k_number&quot;). Left empty, the first one on the account.</p>
            </div>
            <div className="sm:col-span-2">
              <Button type="button" disabled={pending} onClick={save}>
                {pending ? "Trying the keys…" : current ? "Save" : "Connect Knowlarity"}
              </Button>
            </div>
          </div>
        )}
        {messages}
      </CardContent>
    </Card>
  );
}

/** Whose phone is whose on Knowlarity: it rings an agent's own phone, and doesn't say an agent's number — so it's typed here. */
function KnowlarityAgentsCard({ view }: { view: TelephonyView }) {
  const byUser = new Map(view.agents.map((a) => [a.userId, a]));
  // People with a number first, then the rest by name.
  const people = [...view.people].sort((a, b) => Number(byUser.has(b.id)) - Number(byUser.has(a.id)) || a.name.localeCompare(b.name));
  return (
    <Card>
      <CardHeader className="text-sm font-medium text-text">Whose phone is whose</CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted">
          Knowlarity rings an agent&apos;s own phone. Give each person who takes or makes calls the number they&apos;re added with as an agent on your Knowlarity account: calls their phone
          took are logged as theirs, and only people with a number here get &quot;Call through Knowlarity&quot; in a call dialog.
        </p>
        {view.seenAgents.length > 0 && (
          <p className="text-xs text-muted">
            Agents&apos; numbers on Knowlarity&apos;s calls lately:{" "}
            {view.seenAgents.map((s, i) => (
              <span key={s.number}>
                {i > 0 && ", "}
                <span className="font-mono">{s.number}</span>
                {s.name ? ` (${s.name})` : ""}
              </span>
            ))}
            .
          </p>
        )}
        <datalist id="kn-seen-agents">
          {view.seenAgents.map((s) => (
            <option key={s.number} value={s.number}>
              {s.name ?? ""}
            </option>
          ))}
        </datalist>
        {people.length === 0 ? (
          <p className="text-sm text-muted">Nobody is on the team yet.</p>
        ) : (
          <div className="divide-y divide-line rounded-base border border-line">
            {people.map((p) => (
              <AgentRow key={p.id} person={p} current={byUser.get(p.id)?.memberNumber ?? ""} />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function AgentRow({ person, current }: { person: TelephonyView["people"][number]; current: string }) {
  const { pending, run, messages } = useSave();
  const [value, setValue] = useState(current);
  const save = (number: string) => run(() => saveTelephonyAgent({ userId: person.id, memberId: "", number }).then((r) => (r.ok ? { ok: true as const } : r)), number ? "Saved." : "Removed.");
  const suggestion = !current && person.phone && keyOf(person.phone) ? person.phone : null;
  return (
    <div className="space-y-1 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-text">{person.name}</p>
          <p className="text-xs text-muted">{current ? <span className="font-mono">{current}</span> : "No number — not an agent here"}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {suggestion && (
            <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => {
                setValue(suggestion);
                save(suggestion);
              }}>
              Use {suggestion}
            </Button>
          )}
          <Input
            aria-label={`${person.name}'s agent number`}
            list="kn-seen-agents"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="+91…"
            className="w-44 font-mono"
            autoComplete="off"
          />
          <Button type="button" size="sm" variant="secondary" disabled={pending || value.trim() === current} onClick={() => save(value.trim())}>
            {value.trim() || !current ? "Save" : "Remove"}
          </Button>
        </div>
      </div>
      {messages}
    </div>
  );
}

// ─── The webhook ─────────────────────────────────────────────────────────────────────────────

function WebhookCard({ url, provider }: { url: string; provider: Provider }) {
  const { pending, run, messages } = useSave();
  const [copied, setCopied] = useState(false);
  const name = NAMES[provider];
  return (
    <Card>
      <CardHeader className="text-sm font-medium text-text">Calls as they happen</CardHeader>
      <CardContent className="space-y-3">
        {provider === "KNOWLARITY" ? (
          <p className="text-sm text-muted">
            Without anything more, calls are read from Knowlarity&apos;s call log every five minutes. To have each one here the moment it ends — and a customer&apos;s call shown to whoever
            it rings while it rings — Knowlarity can post each call&apos;s details (its CDR and live call events) to this address. Ask your Knowlarity account manager to set it as your
            account&apos;s webhook.
          </p>
        ) : (
          <p className="text-sm text-muted">
            Without anything more, calls are read from CallerDesk every five minutes. To have each one here the moment it ends, add this address in CallerDesk: API &amp; Integration ›
            Webhooks › Create Webhook, and tick <strong>Call Report</strong> and <strong>Live Call</strong>. CallerDesk&apos;s webhooks are a paid add-on — ask your CallerDesk account
            manager if you don&apos;t see them.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Input readOnly value={url} className="min-w-0 flex-1 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} aria-label="Webhook address" />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              void navigator.clipboard.writeText(url).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              });
            }}
          >
            {copied ? "Copied" : "Copy"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={pending}
            onClick={async () => {
              if (!(await confirmAction(`Make a new address? The old one stops working at once — put the new one in ${name} straight after.`))) return;
              run(() => newWebhookAddress().then((r) => (r.ok ? { ok: true as const } : r)), `New address made. Put it in ${name} in place of the old one.`);
            }}
          >
            New address
          </Button>
        </div>
        <p className="text-xs text-muted">
          The address is a secret: anybody holding it could send call notices. They&apos;d log nothing — every call is checked against {name}&apos;s own call {provider === "KNOWLARITY" ? "log" : "list"}{" "}
          before it&apos;s believed — but make a new one if it gets out.
        </p>
        {messages}
      </CardContent>
    </Card>
  );
}

// ─── Who is who (CallerDesk) ─────────────────────────────────────────────────────────────────

function MembersCard({ view }: { view: TelephonyView }) {
  const { pending, run, messages } = useSave();
  const [members, setMembers] = useState<TelephonyMember[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();
  const personOf = new Map(view.agents.map((a) => [a.memberId, a]));
  const byPhone = new Map(view.people.map((p) => [keyOf(p.phone), p]).filter(([k]) => !!k) as [string, (typeof view.people)[number]][]);

  const load = () =>
    startLoading(async () => {
      setLoadError(null);
      const r = await telephonyMembers();
      if (!r.ok) return setLoadError(r.error);
      setMembers(r.data);
    });

  const assign = (memberId: string, userId: string) => {
    const before = personOf.get(memberId);
    run(async () => {
      if (before && before.userId !== userId) {
        const cleared = await saveTelephonyAgent({ userId: before.userId, memberId: "" });
        if (!cleared.ok) return cleared;
      }
      if (!userId) return { ok: true as const };
      const r = await saveTelephonyAgent({ userId, memberId });
      return r.ok ? { ok: true as const } : r;
    }, "Saved.");
  };

  // Members known here already, until CallerDesk's list is loaded.
  const rows: TelephonyMember[] = members ?? view.agents.map((a) => ({ memberId: a.memberId, name: a.memberName, number: a.memberNumber, active: true }));

  return (
    <Card>
      <CardHeader className="text-sm font-medium text-text">Who is who</CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted">
          Match each CallerDesk member to the person here. A member&apos;s calls are logged as that person&apos;s, and only people matched get &quot;Call through CallerDesk&quot; in a call dialog.
        </p>
        <Button type="button" variant="secondary" size="sm" disabled={loading} onClick={load}>
          {loading ? "Asking CallerDesk…" : members ? "Load again" : "Load CallerDesk members"}
        </Button>
        {loadError && <p role="alert" className="text-sm text-danger">{loadError}</p>}
        {rows.length === 0 ? (
          <p className="text-sm text-muted">{members ? "This CallerDesk account has no members yet." : "Nobody is matched yet."}</p>
        ) : (
          <div className="divide-y divide-line rounded-base border border-line">
            {rows.map((m) => {
              const current = personOf.get(m.memberId);
              const suggestion = !current ? byPhone.get(keyOf(m.number) ?? "") : undefined;
              return (
                <div key={m.memberId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-text">
                      {m.name} {!m.active && <Badge>Inactive</Badge>}
                    </p>
                    <p className="font-mono text-xs text-muted">{m.number}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {suggestion && (
                      <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => assign(m.memberId, suggestion.id)}>
                        Is {suggestion.name}?
                      </Button>
                    )}
                    <SearchSelect aria-label={`Who ${m.name} is`} searchPlaceholder="Search people…" value={current?.userId ?? ""} disabled={pending} onChange={(e) => assign(m.memberId, e.target.value)} className="w-56">
                      <option value="">Nobody here</option>
                      {view.people.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </SearchSelect>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {messages}
      </CardContent>
    </Card>
  );
}

// ─── Missed calls ────────────────────────────────────────────────────────────────────────────

function MissedCallsCard({ view }: { view: TelephonyView }) {
  const { pending, run, messages } = useSave();
  return (
    <Card>
      <CardHeader className="text-sm font-medium text-text">Missed calls</CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted">
          A customer on file who rings and gets nobody is a callback for the company&apos;s owner. Where the company has no owner, it goes to the person picked here. Calls from numbers
          that aren&apos;t on file wait on Calls › Business line, to become leads.
        </p>
        <div className="max-w-sm space-y-1.5">
          <Label htmlFor="cd-missed">When nobody owns the company</Label>
          <SearchSelect
            id="cd-missed"
            searchPlaceholder="Search people…"
            value={view.connection?.missedCallsUserId ?? ""}
            disabled={pending}
            onChange={(e) => run(() => saveMissedCallsPerson(e.target.value || null).then((r) => (r.ok ? { ok: true as const } : r)), "Saved.")}
          >
            <option value="">Leave it on the business line&apos;s list</option>
            {view.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </SearchSelect>
        </div>
        {messages}
      </CardContent>
    </Card>
  );
}

// ─── Who sees which calls ────────────────────────────────────────────────────────────────────

type RouteDraft = {
  id?: string;
  label: string;
  number: string;
  keyPressed: string;
  callGroup: string;
  departmentId: string;
  userIds: string[];
  accountManager: boolean;
  missedCallsUserId: string;
};

const blankRoute: RouteDraft = { label: "", number: "", keyPressed: "", callGroup: "", departmentId: "", userIds: [], accountManager: true, missedCallsUserId: "" };

const draftOf = (r: TelephonyRouteView): RouteDraft => ({
  id: r.id,
  label: r.label,
  number: r.number ?? "",
  keyPressed: r.keyPressed ?? "",
  callGroup: r.callGroup ?? "",
  departmentId: r.departmentId ?? "",
  userIds: r.userIds,
  accountManager: r.accountManager,
  missedCallsUserId: r.missedCallsUserId ?? "",
});

/**
 * Who sees which calls (owner, 4 Dec 2026: the tech number's callers to the tech people, the sales number's to sales —
 * src/lib/telephony/routes.ts). Each rule: the number dialled, the IVR key, the call group — any of them — and who its
 * calls' cards go to while they ring when CallerDesk hasn't said which member it's ringing.
 */
function RoutesCard({ view }: { view: TelephonyView }) {
  const { pending, run, messages } = useSave();
  const [draft, setDraft] = useState<RouteDraft | null>(null);
  const [filter, setFilter] = useState("");
  const nameOf = (id: string | null) => view.people.find((p) => p.id === id)?.name ?? "somebody who has left";
  const departmentOf = (id: string | null) => view.departments.find((d) => d.id === id)?.name ?? "a department";
  const set = (patch: Partial<RouteDraft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const shownPeople = view.people.filter((p) => !filter || p.name.toLowerCase().includes(filter.toLowerCase()));

  return (
    <Card>
      <CardHeader className="text-sm font-medium text-text">Who sees which calls</CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted">
          When CallerDesk rings a member linked above, only they see the call. When it doesn&apos;t say who it&apos;s ringing (a group ringing everyone, or an IVR), these rules decide who
          sees the call&apos;s card: by the number the customer dialled, the IVR key they pressed, or CallerDesk&apos;s call group. With no rule, it goes to the caller&apos;s account
          manager.
        </p>

        {view.routes.length > 0 && (
          <ul className="divide-y divide-line rounded-base border border-line">
            {view.routes.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 p-3 text-sm">
                <div className="min-w-0 space-y-1">
                  <p className="font-medium text-text">{r.label}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {r.number && <Badge>Dialled {r.number}</Badge>}
                    {r.keyPressed && <Badge>IVR key {r.keyPressed}</Badge>}
                    {r.callGroup && <Badge>Group {r.callGroup}</Badge>}
                  </div>
                  <p className="text-xs text-muted">
                    {r.accountManager ? "The caller's account manager first, then " : "Never the account manager; "}
                    {[r.departmentId ? `the ${departmentOf(r.departmentId)} department` : null, r.userIds.length ? r.userIds.map(nameOf).join(", ") : null].filter(Boolean).join(" and ") ||
                      "nobody else"}
                    {r.missedCallsUserId ? ` · missed calls to ${nameOf(r.missedCallsUserId)}` : ""}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={() => setDraft(draftOf(r))}>
                    Edit
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={pending}
                    onClick={async () => {
                      if (!(await confirmAction(`Remove the rule "${r.label}"? Its calls go to the caller's account manager again.`))) return;
                      run(() => deleteTelephonyRoute(r.id).then((x) => (x.ok ? { ok: true as const } : x)), "Rule removed.");
                    }}
                  >
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {draft ? (
          <form
            className="space-y-4 rounded-base border border-line p-4"
            onSubmit={(e) => {
              e.preventDefault();
              const sent = draft;
              run(
                () =>
                  saveTelephonyRoute(sent).then((x) => {
                    if (!x.ok) return x;
                    setDraft(null);
                    return { ok: true as const };
                  }),
                sent.id ? "Rule saved." : "Rule added.",
              );
            }}
          >
            <div className="max-w-sm space-y-1.5">
              <Label htmlFor="rt-label">Name</Label>
              <Input id="rt-label" value={draft.label} maxLength={60} placeholder="e.g. Tech support" onChange={(e) => set({ label: e.target.value })} />
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-text">Which calls — any of these; a call must match all you fill in</legend>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="rt-number">Number dialled</Label>
                  <Input id="rt-number" value={draft.number} inputMode="tel" placeholder="Your tech or sales number" onChange={(e) => set({ number: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rt-key">IVR key pressed</Label>
                  <Input id="rt-key" value={draft.keyPressed} maxLength={10} placeholder="e.g. 2" onChange={(e) => set({ keyPressed: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rt-group">CallerDesk call group</Label>
                  <Input id="rt-group" value={draft.callGroup} maxLength={80} placeholder="As named in CallerDesk" onChange={(e) => set({ callGroup: e.target.value })} />
                </div>
              </div>
            </fieldset>
            <fieldset className="space-y-3">
              <legend className="text-sm font-medium text-text">Who sees them</legend>
              <label className="flex items-start gap-2.5 text-sm">
                <input type="checkbox" className="mt-0.5 h-4 w-4" checked={draft.accountManager} onChange={(e) => set({ accountManager: e.target.checked })} />
                <span>
                  The caller&apos;s account manager first
                  <span className="block text-xs text-muted">Good for sales. Off for a support line: the team below always sees its calls.</span>
                </span>
              </label>
              <div className="max-w-sm space-y-1.5">
                <Label htmlFor="rt-dept">Department</Label>
                <select
                  id="rt-dept"
                  className="h-9 w-full rounded-base border border-line bg-surface px-2 text-sm"
                  value={draft.departmentId}
                  onChange={(e) => set({ departmentId: e.target.value })}
                >
                  <option value="">None</option>
                  {view.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="max-w-sm space-y-1.5">
                <Label htmlFor="rt-filter">People {draft.userIds.length > 0 && <span className="text-muted">({draft.userIds.length} picked)</span>}</Label>
                <Input id="rt-filter" value={filter} placeholder="Search people…" onChange={(e) => setFilter(e.target.value)} />
                <div className="max-h-44 space-y-1 overflow-y-auto rounded-base border border-line p-2">
                  {shownPeople.map((p) => (
                    <label key={p.id} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="h-4 w-4"
                        checked={draft.userIds.includes(p.id)}
                        onChange={(e) => set({ userIds: e.target.checked ? [...draft.userIds, p.id] : draft.userIds.filter((x) => x !== p.id) })}
                      />
                      {p.name}
                    </label>
                  ))}
                  {shownPeople.length === 0 && <p className="text-xs text-muted">Nobody by that name.</p>}
                </div>
              </div>
              <div className="max-w-sm space-y-1.5">
                <Label htmlFor="rt-missed">Missed calls go to</Label>
                <SearchSelect id="rt-missed" searchPlaceholder="Search people…" value={draft.missedCallsUserId} onChange={(e) => set({ missedCallsUserId: e.target.value })}>
                  <option value="">As for every other call (below)</option>
                  {view.people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </SearchSelect>
              </div>
            </fieldset>
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={pending}>
                {draft.id ? "Save rule" : "Add rule"}
              </Button>
              <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={() => setDraft(null)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={() => setDraft({ ...blankRoute })}>
            Add a rule
          </Button>
        )}
        {messages}
      </CardContent>
    </Card>
  );
}
