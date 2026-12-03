"use client";

import { useState, type FormEvent } from "react";
import { Check, LoaderCircle } from "lucide-react";
import { consoleLinkTestNumber, consoleSaveWhatsAppApp } from "@/actions/platform/console-whatsapp";
import { CopyField } from "@/components/console/kit/copy-field";
import { StatusPill } from "@/components/console/kit/status";
import { useConsoleAction } from "@/components/console/kit/use-console-action";
import { ActionNoticeRegion } from "@/components/ui/action-notice";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

/**
 * Settings › WhatsApp (owner, 27 Nov 2026 — src/lib/inbox/meta-app.ts): Deskzo's own Meta app, for workspaces'
 * WhatsApp Business app numbers. The app id and Embedded Signup configuration id as they are; the secret only as set
 * or not, typed into a field that starts empty every time; and what to give Meta for the app's webhook. `readOnly`:
 * everybody but an owner.
 */
export function WhatsAppAppEditor({
  appId,
  configId,
  secretSet,
  verifyToken,
  webhookUrl,
  readOnly = false,
}: {
  appId: string | null;
  configId: string | null;
  secretSet: boolean;
  verifyToken: string | null;
  webhookUrl: string;
  readOnly?: boolean;
}) {
  const save = useConsoleAction<null>();
  const link = useConsoleAction<{ displayPhone: string | null; again: boolean }>();
  const [form, setForm] = useState({ appId: appId ?? "", configId: configId ?? "", appSecret: "" });
  const [test, setTest] = useState({ workspace: "", phoneNumberId: "", wabaId: "", token: "" });
  const ready = !!appId && !!configId && secretSet && !!verifyToken;

  function submit(e: FormEvent) {
    e.preventDefault();
    save.run(() => consoleSaveWhatsAppApp({ appId: form.appId, configId: form.configId, appSecret: form.appSecret }), {
      success: "Saved.",
      onDone: () => setForm((f) => ({ ...f, appSecret: "" })),
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-medium text-text">Deskzo&apos;s Meta app</h3>
        <StatusPill tone={ready ? "success" : "neutral"} dot>
          {ready ? "Ready" : "Not set up"}
        </StatusPill>
      </div>
      <p className="text-xs text-muted">
        Meta lets only an approved Tech Provider connect a number that stays on the WhatsApp Business app. Once Meta approves Deskzo&apos;s app, put its details here: every
        workspace then sees &ldquo;Connect your WhatsApp Business app&rdquo; in Settings › Customer inbox. Until then they set numbers up by hand.
      </p>

      {readOnly ? (
        <dl className="grid gap-2 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-muted">App id</dt>
            <dd className="font-mono text-xs text-text">{appId ?? "Not set"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Configuration id</dt>
            <dd className="font-mono text-xs text-text">{configId ?? "Not set"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">App secret</dt>
            <dd className="text-xs text-text">{secretSet ? "Set" : "Not set"}</dd>
          </div>
        </dl>
      ) : (
        <form className="space-y-3" onSubmit={submit}>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="wa-app-id">App id</Label>
              <Input id="wa-app-id" className="mt-1" inputMode="numeric" value={form.appId} onChange={(e) => setForm({ ...form, appId: e.target.value })} placeholder="From the app's Basic settings" />
            </div>
            <div>
              <Label htmlFor="wa-config-id">Embedded Signup configuration id</Label>
              <Input id="wa-config-id" className="mt-1" inputMode="numeric" value={form.configId} onChange={(e) => setForm({ ...form, configId: e.target.value })} placeholder="Facebook Login for Business › Configurations" />
            </div>
            <div>
              <Label htmlFor="wa-app-secret" className="flex items-center gap-1.5">
                App secret
                {secretSet && <Check aria-label="Set" className="h-3.5 w-3.5 text-success" />}
              </Label>
              <Input
                id="wa-app-secret"
                type="password"
                autoComplete="off"
                className="mt-1"
                value={form.appSecret}
                onChange={(e) => setForm({ ...form, appSecret: e.target.value })}
                placeholder={secretSet ? "Saved — leave blank to keep" : "From the app's Basic settings"}
              />
            </div>
          </div>
          <Button type="submit" size="sm" disabled={save.pending}>
            {save.pending && <LoaderCircle aria-hidden="true" className="mr-1 h-4 w-4 animate-spin" />}
            Save
          </Button>
          <ActionNoticeRegion notice={save.error ? { tone: "error", message: save.error } : null} />
        </form>
      )}

      <div className="space-y-2 rounded-base border border-line p-3 text-xs">
        <p className="font-medium text-text">The app&apos;s webhook, in Meta: WhatsApp › Configuration. Subscribe to “messages” and “smb_message_echoes”.</p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-24 shrink-0 text-muted">Callback URL</span>
          <CopyField value={webhookUrl} label="the callback URL" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-24 shrink-0 text-muted">Verify token</span>
          {verifyToken ? <CopyField value={verifyToken} label="the verify token" /> : <span className="text-muted">Made on the first save</span>}
          {verifyToken && !readOnly && (
            <Button type="button" size="sm" variant="ghost" disabled={save.pending} onClick={() => save.run(() => consoleSaveWhatsAppApp({ newToken: true }), { success: "A new verify token is ready — give it to Meta." })}>
              New
            </Button>
          )}
        </div>
      </div>

      {ready && !readOnly && (
        <form
          className="space-y-3 rounded-base border border-line p-3"
          onSubmit={(e) => {
            e.preventDefault();
            link.run(() => consoleLinkTestNumber(test), {
              success: (d) => `${d.displayPhone ?? "The test number"} ${d.again ? "is linked again" : "is now"} in ${test.workspace.trim()}'s Customer inbox.`,
              onDone: () => setTest((t) => ({ ...t, token: "" })),
            });
          }}
        >
          <div>
            <h4 className="text-sm font-medium text-text">Meta&apos;s test number, into a workspace</h4>
            <p className="mt-0.5 text-xs text-muted">
              For App Review&apos;s recording: until Meta approves Deskzo no business&apos;s own number can connect, so put the app&apos;s test number into one
              workspace&apos;s Customer inbox. The IDs and a token come from Meta: Use cases › Connect on WhatsApp › Step 1. Try it out › Generate token. A
              generated token lasts about a day. Remove the number in that workspace&apos;s Settings › Customer inbox when done.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="wa-test-ws">Workspace</Label>
              <Input id="wa-test-ws" className="mt-1" value={test.workspace} onChange={(e) => setTest({ ...test, workspace: e.target.value })} placeholder="wroffy" />
            </div>
            <div>
              <Label htmlFor="wa-test-pnid">Phone number ID</Label>
              <Input id="wa-test-pnid" className="mt-1" inputMode="numeric" value={test.phoneNumberId} onChange={(e) => setTest({ ...test, phoneNumberId: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="wa-test-waba">WhatsApp account ID</Label>
              <Input id="wa-test-waba" className="mt-1" inputMode="numeric" value={test.wabaId} onChange={(e) => setTest({ ...test, wabaId: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="wa-test-token">Access token</Label>
              <Input id="wa-test-token" type="password" autoComplete="off" className="mt-1" value={test.token} onChange={(e) => setTest({ ...test, token: e.target.value })} />
            </div>
          </div>
          <Button type="submit" size="sm" variant="secondary" disabled={link.pending || !test.workspace.trim() || !test.phoneNumberId.trim() || !test.wabaId.trim() || !test.token.trim()}>
            {link.pending && <LoaderCircle aria-hidden="true" className="mr-1 h-4 w-4 animate-spin" />}
            Put it in the workspace
          </Button>
          <ActionNoticeRegion notice={link.error ? { tone: "error", message: link.error } : null} />
        </form>
      )}
    </div>
  );
}
