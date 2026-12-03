import type { Metadata } from "next";
import { moduleAvailableForTenant } from "@/lib/modules-access";
import { visitForLink } from "@/lib/visitors/leaving";
import { LeaveByLink } from "@/components/visitors/leave-by-link";

/**
 * The sign-out link from a visitor's welcome email (owner, 30 Nov 2026 — src/lib/visitors/leaving.ts), reachable
 * without signing in. Opening it changes nothing — mail scanners open links on their own — the visitor presses the
 * button. Not indexed, no referrer: the token is the link's whole key.
 */
export const metadata: Metadata = {
  title: "Signing out",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function LeavePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = (await moduleAvailableForTenant("visitors")) ? await visitForLink(token) : ({ state: "gone" } as const);

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-10">
      {found.state === "open" ? (
        <LeaveByLink
          token={token}
          visit={{
            shortName: found.view.shortName,
            badgeNo: found.view.badgeNo,
            checkedInAt: found.view.checkedInAt.toISOString(),
            hostShort: found.view.hostShort,
            photo: found.view.photo,
          }}
        />
      ) : found.state === "done" ? (
        <div className="text-center">
          <h1 className="text-2xl font-semibold text-text">You&apos;re signed out</h1>
          <p className="mt-2 text-muted">Thank you for visiting{found.firstName ? `, ${found.firstName}` : ""}.</p>
        </div>
      ) : (
        <div className="text-center">
          <h1 className="text-2xl font-semibold text-text">This link has run out</h1>
          <p className="mt-2 text-muted">It works on the day of your visit only. Please sign out at reception.</p>
        </div>
      )}
    </div>
  );
}
