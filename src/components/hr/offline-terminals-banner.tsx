import Link from "next/link";
import { TerminalDot } from "@/components/hr/terminal-dot";

/**
 * On Attendance, for HR (owner, 30 Nov 2026): the switched-on biometric terminals not reaching Deskzo, so nobody has to
 * open Biometric terminals to notice a day of punches is missing. Nothing when they're all checking in.
 */
export function OfflineTerminalsBanner({ terminals }: { terminals: { id: string; name: string; tone: "amber" | "red"; words: string }[] }) {
  if (!terminals.length) return null;
  const red = terminals.some((t) => t.tone === "red");
  return (
    <div role="status" className={red ? "rounded-base border border-danger/30 bg-danger-bg px-3 py-2.5 text-sm" : "rounded-base border border-warning/30 bg-warning-bg px-3 py-2.5 text-sm"}>
      <p className="font-medium text-text">
        {terminals.length === 1 ? "A biometric terminal isn't reaching Deskzo" : `${terminals.length} biometric terminals aren't reaching Deskzo`} — punches made on{" "}
        {terminals.length === 1 ? "it" : "them"} won&apos;t show here until {terminals.length === 1 ? "it reconnects" : "they reconnect"}.
      </p>
      <ul className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-xs">
        {terminals.map((t) => (
          <li key={t.id} className="inline-flex items-center gap-1.5">
            <span className="font-medium text-text">{t.name}</span>
            <TerminalDot status={{ tone: t.tone, words: t.words, offline: true }} />
          </li>
        ))}
      </ul>
      <Link href="/people/devices" className="mt-1.5 inline-block text-xs font-medium text-brand hover:underline">
        Open Biometric terminals
      </Link>
    </div>
  );
}
