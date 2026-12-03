"use client";

import { useState, useTransition } from "react";
import { Check, LogOut, UserRound } from "lucide-react";
import { signOutWithLink } from "@/actions/visitor-public";

/**
 * The page the welcome email's sign-out link opens (src/app/(public)/kiosk/leave/[token]): who the visit is, and one
 * button. Shows no more than the tablet's "is this you?" does.
 */
export function LeaveByLink({ token, visit }: { token: string; visit: { shortName: string; badgeNo: number | null; checkedInAt: string; hostShort: string | null; photo: string | null } }) {
  const [done, setDone] = useState<{ firstName: string; at: string | Date } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const time = (at: string | Date) => new Date(at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

  if (done) {
    return (
      <div className="space-y-3 text-center">
        <Check aria-hidden="true" className="mx-auto h-14 w-14 text-success" />
        <h1 className="text-2xl font-semibold text-text">Goodbye, {done.firstName}</h1>
        <p className="text-muted">You&apos;re signed out at {time(done.at)}. Please leave your badge at the desk on your way out.</p>
        <p className="text-sm text-subtle">Thank you for visiting.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-text">Signing out?</h1>
      <div className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-4">
        {visit.photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={visit.photo} alt="" className="h-20 w-20 rounded-xl object-cover" />
        ) : (
          <div className="flex h-20 w-20 items-center justify-center rounded-xl bg-surface-sunken">
            <UserRound aria-hidden="true" className="h-8 w-8 text-subtle" />
          </div>
        )}
        <div className="space-y-0.5">
          <p className="text-lg font-semibold text-text">{visit.shortName}</p>
          <p className="text-sm text-muted">
            {visit.badgeNo ? `Badge #${visit.badgeNo} · ` : ""}in since {time(visit.checkedInAt)}
          </p>
          {visit.hostShort && <p className="text-sm text-muted">Came to see {visit.hostShort}</p>}
        </div>
      </div>
      {error && (
        <p role="alert" className="text-center text-sm text-danger">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const out = await signOutWithLink(token);
            if (out.ok) setDone({ firstName: out.firstName, at: out.at });
            else setError(out.error);
          })
        }
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-6 py-4 text-lg font-medium text-white disabled:opacity-50"
      >
        <LogOut aria-hidden="true" className="h-5 w-5" />
        {pending ? "Signing you out…" : "Sign me out"}
      </button>
      <p className="text-center text-xs text-subtle">Only press this as you leave the building.</p>
    </div>
  );
}
