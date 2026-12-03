import { cn } from "@/lib/utils";
import type { TerminalStatus } from "@/lib/hr/terminal-status";

const DOT: Record<TerminalStatus["tone"], string> = {
  green: "bg-success",
  amber: "bg-warning",
  red: "bg-danger",
  off: "bg-line-strong",
};

const WORDS: Record<TerminalStatus["tone"], string> = {
  green: "text-success",
  amber: "text-warning",
  red: "text-danger",
  off: "text-subtle",
};

/** A terminal's connection: its dot, and the plain line beside it — "Offline 3 days" (owner, 30 Nov 2026). */
export function TerminalDot({ status, className }: { status: TerminalStatus; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
        {status.tone === "green" && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-40 motion-reduce:hidden" />}
        <span className={cn("relative inline-flex h-2.5 w-2.5 rounded-full", DOT[status.tone])} />
      </span>
      <span className={cn("font-medium", WORDS[status.tone])}>{status.words}</span>
    </span>
  );
}
