"use client";

import { useState } from "react";
import { KeyRound } from "lucide-react";
import { consoleMakeAdminResetLink, consoleSendAdminReset } from "@/actions/platform/console-workspace";
import { ConfirmDialog } from "@/components/console/kit/confirm-dialog";
import { ImpactList } from "@/components/console/kit/impact";
import { OnceSecret } from "@/components/console/kit/once-secret";
import { StepUpCodeField, useStepUpReady } from "@/components/console/kit/step-up-code";
import { useConsoleAction } from "@/components/console/kit/use-console-action";
import { Button } from "@/components/ui/button";

type Made = { name: string; to: string; url: string; expiresAt: string };

/**
 * A password reset link for a workspace's super admin (src/lib/platform/admin-reset.ts): to their own
 * address in the workspace, once, for 24 hours. Staff never see the link — only who it went to, the
 * address partly hidden — and the workspace's own audit log records that support sent it.
 *
 * Or, for owners and admins (`canMakeLink`), the link itself, shown once to pass on by WhatsApp or a call when the
 * email doesn't reach them (owner, 3 Dec 2026): with a fresh authenticator code, and recorded the same way.
 */
export function AdminReset({ tenantId, workspace, canMakeLink = false }: { tenantId: string; workspace: string; canMakeLink?: boolean }) {
  const [open, setOpen] = useState(false);
  const [how, setHow] = useState<"email" | "link">("email");
  const [code, setCode] = useState("");
  const [made, setMade] = useState<Made | null>(null);
  const ready = useStepUpReady();
  const send = useConsoleAction<{ name: string; to: string }>();
  const make = useConsoleAction<Made>();
  const pending = send.pending || make.pending;
  const close = () => {
    if (pending) return;
    setOpen(false);
    setMade(null);
    setCode("");
  };
  const expires = made ? new Date(made.expiresAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={() => {
          send.reset();
          make.reset();
          setHow("email");
          setCode("");
          setMade(null);
          setOpen(true);
        }}
      >
        <KeyRound aria-hidden="true" className="h-4 w-4" />
        Send a password reset…
      </Button>
      <ConfirmDialog
        open={open}
        onClose={close}
        title={made ? "The password reset link" : "Send its super admin a password reset"}
        confirmLabel={made ? "Done" : how === "link" ? "Make the link" : "Send the link"}
        pending={pending}
        error={how === "link" ? make.error : send.error}
        confirmDisabled={!made && how === "link" && !ready(code)}
        onConfirm={() => {
          if (made) return close();
          if (how === "link") {
            make.run(() => consoleMakeAdminResetLink(tenantId, code), { success: "", onDone: (r) => setMade(r) });
            return;
          }
          send.run(() => consoleSendAdminReset(tenantId), {
            success: (r) => `A reset link went to ${r.name} at ${r.to}.`,
            onDone: () => setOpen(false),
          });
        }}
      >
        {made ? (
          <OnceSecret
            label={`For ${made.name} (${made.to})`}
            value={made.url}
            copyLabel="Copy link"
            note={`Shown once. It works once, until ${expires}, and any link made before it no longer does. Send it only to ${made.name} — whoever opens it can set their password.`}
          />
        ) : (
          <>
            {canMakeLink && (
              <fieldset className="space-y-2">
                <legend className="text-xs font-medium text-text">How it reaches them</legend>
                <label className="flex items-start gap-2 text-sm text-text">
                  <input type="radio" name={`${tenantId}-reset-how`} className="mt-1" checked={how === "email"} onChange={() => setHow("email")} disabled={pending} />
                  <span>Email it to them</span>
                </label>
                <label className="flex items-start gap-2 text-sm text-text">
                  <input type="radio" name={`${tenantId}-reset-how`} className="mt-1" checked={how === "link"} onChange={() => setHow("link")} disabled={pending} />
                  <span>
                    Make a link to copy and send them yourself
                    <span className="block text-xs text-muted">WhatsApp, a call — when the email doesn&apos;t reach them.</span>
                  </span>
                </label>
              </fieldset>
            )}
            <ImpactList
              items={[
                { label: how === "link" ? "For" : "Sent to", value: `${workspace}'s super admin${how === "link" ? "" : ", at their own address in the workspace"}` },
                { label: "The link", value: "Works once, for 24 hours" },
                { label: "Their password", value: "Keeps working until they use it" },
              ]}
            />
            {how === "link" ? (
              <>
                <p>The link is shown to you once. Whoever opens it can set their password, so send it only to them. The workspace&apos;s audit log records that support made it, by your name.</p>
                <StepUpCodeField value={code} onChange={setCode} disabled={pending} />
              </>
            ) : (
              <p>Nobody here sees the link. It says it came from support, by your name, and the workspace&apos;s audit log records it.</p>
            )}
          </>
        )}
      </ConfirmDialog>
    </>
  );
}
