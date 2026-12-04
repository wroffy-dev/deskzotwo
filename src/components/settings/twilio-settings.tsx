"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { connectTwilioAction, disconnectTwilioAction, sendTwilioTestAction, type TwilioSettingsView } from "@/actions/twilio";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm";
import { Input, Label, Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";

const when = (d: Date | string | null) =>
  d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "never";

const USE_NAMES: Record<string, string> = {
  test: "Test",
  "remind.renewal": "Renewal reminder",
  "remind.payment": "Payment reminder",
  "remind.appointment": "Appointment reminder",
};

/** Twilio's word for where a message is, and the colour it shows in. */
function statusBadge(status: string) {
  const tone = status === "delivered" || status === "read" ? "green" : status === "failed" || status === "undelivered" || status === "canceled" ? "red" : "default";
  return <Badge tone={tone}>{status.replace(/_/g, " ")}</Badge>;
}

/**
 * Settings › Twilio (src/lib/twilio): the account — its Account SID and Auth Token, checked with Twilio as they're saved,
 * and the number or Messaging Service SMS goes from — a test SMS, and the latest messages with what Twilio said of each.
 */
export function TwilioSettings({ view }: { view: TwilioSettingsView }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const { setup } = view;
  const [accountSid, setAccountSid] = useState(setup.accountSid ?? "");
  const [authToken, setAuthToken] = useState("");
  const [sender, setSender] = useState(setup.messagingServiceSid ?? setup.fromNumber ?? "");
  const [error, setError] = useState<string | null>(null);
  const [testTo, setTestTo] = useState("");
  const [testWords, setTestWords] = useState("");
  const [testError, setTestError] = useState<string | null>(null);

  const connect = () =>
    start(async () => {
      setError(null);
      const r = await connectTwilioAction({ accountSid, authToken, sender });
      if (!r.ok) return setError(r.error);
      setAuthToken("");
      toast.success(setup.connected ? "Saved — Twilio accepted the account and the sender." : "Twilio connected. Choose Twilio in Settings › SMS messages for reminders to go through it.");
      router.refresh();
    });
  const disconnect = async () => {
    const sure = await confirmAction({
      title: "Disconnect Twilio?",
      message: view.chosen
        ? "No SMS goes through Twilio, and SMS reminders go through MSG91 again — if it's connected. The words written for each reminder stay, and the SMS already sent stay on the mail log."
        : "The Auth Token is forgotten. The words written for each reminder stay, and the SMS already sent stay on the mail log.",
      confirmLabel: "Disconnect",
      danger: true,
    });
    if (!sure) return;
    start(async () => {
      const r = await disconnectTwilioAction();
      if (!r.ok) return setError(r.error);
      if (r.data.backToMsg91) toast.success("Twilio disconnected. SMS reminders go through MSG91 again.");
      router.refresh();
    });
  };
  const sendTest = () =>
    start(async () => {
      setTestError(null);
      const r = await sendTwilioTestAction({ to: testTo, words: testWords });
      if (!r.ok) return setTestError(r.error);
      toast.success(`Twilio took the test SMS to ${r.data.to}. Where it is shows below as Twilio tells us.`);
      router.refresh();
    });

  const from = setup.messagingServiceSid ? `Messaging Service ${setup.senderName ? `“${setup.senderName}” ` : ""}(${setup.messagingServiceSid})` : setup.fromNumber;

  return (
    <div className="space-y-4">
      {!view.switchedOn && (
        <p className="rounded-md border border-warning/40 bg-warning-bg px-3 py-2 text-sm text-warning">
          Twilio is switched off in{" "}
          <Link href="/settings/integrations" className="underline">
            Settings › Integrations
          </Link>
          : no SMS goes through it, and what Twilio says of the ones already sent isn&apos;t kept, until it&apos;s switched back on.
        </p>
      )}
      <Card>
        <CardHeader className="flex items-center justify-between gap-2 text-sm font-medium text-text">
          <span>{setup.connected ? `Connected${setup.accountName ? ` as ${setup.accountName}` : ""}` : "Connect your Twilio account"}</span>
          {setup.connected && <Badge tone={setup.error ? "amber" : view.chosen ? "green" : "default"}>{setup.error ? "Needs attention" : view.chosen ? "Sending SMS" : "Not chosen for SMS"}</Badge>}
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {setup.connected ? (
            <div className="space-y-1 text-muted">
              <p>
                SMS goes from <span className="font-medium text-text">{from}</span>. Checked with Twilio {when(setup.checkedAt)}.
              </p>
              {setup.trial && <p>This is a trial account: Twilio sends only to numbers verified on it, and adds its own words to each SMS.</p>}
              {!view.chosen && (
                <p>
                  Reminders still go through MSG91. Choose Twilio in{" "}
                  <Link href="/settings/sms-messages" className="underline">
                    Settings › SMS messages
                  </Link>{" "}
                  for them to go through this account.
                </p>
              )}
              {setup.error && <p className="text-danger">The last time Twilio was asked: {setup.error}</p>}
            </div>
          ) : (
            <p className="text-muted">
              In the Twilio Console, the Account SID and Auth Token are under Account Info on the dashboard. Paste both here with what SMS goes from — one of the account&apos;s
              numbers, or a Messaging Service SID (MG…). Deskzo checks them with Twilio and keeps the token encrypted. In India, each reminder&apos;s words must match a template
              registered on DLT under your sender, as they must with MSG91.
            </p>
          )}
          <div className="grid max-w-2xl gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="twilio-sid">Account SID</Label>
              <Input id="twilio-sid" autoComplete="off" placeholder="AC…" value={accountSid} onChange={(e) => setAccountSid(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="twilio-token">{setup.connected ? "Auth Token (blank keeps it)" : "Auth Token"}</Label>
              <Input id="twilio-token" type="password" autoComplete="new-password" value={authToken} onChange={(e) => setAuthToken(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="twilio-sender">From — number or MG…</Label>
              <Input id="twilio-sender" autoComplete="off" placeholder="+1 415 555 0100" value={sender} onChange={(e) => setSender(e.target.value)} />
            </div>
          </div>
          {error && <p className="text-xs text-danger">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={pending || !accountSid.trim() || !sender.trim() || (!setup.connected && !authToken) || !view.switchedOn} onClick={connect}>
              {pending && (authToken || !setup.connected) ? "Checking with Twilio…" : setup.connected ? "Save and check" : "Connect"}
            </Button>
            {setup.connected && (
              <Button size="sm" variant="ghost" disabled={pending} onClick={disconnect}>
                Disconnect
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {setup.connected && (
        <Card>
          <CardHeader className="text-sm font-medium text-text">Send a test SMS</CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted">To any number, from {from}. In India, paste the words of a DLT-registered template, or the operators may drop it — Twilio then says so below.</p>
            <div className="grid max-w-2xl gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="twilio-test-to">To</Label>
                <Input id="twilio-test-to" type="tel" autoComplete="off" placeholder="+91 98765 43210" value={testTo} onChange={(e) => setTestTo(e.target.value)} />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="twilio-test-words">Words</Label>
                <Textarea id="twilio-test-words" rows={2} placeholder="A test SMS from Deskzo, through your Twilio account." value={testWords} onChange={(e) => setTestWords(e.target.value)} />
              </div>
            </div>
            {testError && <p className="text-xs text-danger">{testError}</p>}
            <Button size="sm" variant="secondary" disabled={pending || !testTo.trim() || !view.switchedOn} onClick={sendTest}>
              Send test
            </Button>
          </CardContent>
        </Card>
      )}

      {setup.connected && (
        <Card>
          <CardHeader className="text-sm font-medium text-text">Latest SMS through Twilio</CardHeader>
          <CardContent className="space-y-2 text-sm">
            {view.recent.length === 0 ? (
              <p className="text-muted">None yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {view.recent.map((m) => (
                  <li key={m.sid} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="text-text">
                      {USE_NAMES[m.useKey] ?? m.useKey} to {m.toPhone}
                      <span className="ml-2 text-xs text-subtle">{when(m.createdAt)}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      {m.error && <span className="text-xs text-danger">{m.error}</span>}
                      {statusBadge(m.status)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-subtle">
              Twilio posts where each SMS is to <code className="break-all">{view.callbackUrl}</code>, signed with your Auth Token — Deskzo keeps only what carries
              that signature.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
