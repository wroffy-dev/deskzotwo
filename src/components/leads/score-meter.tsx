import { GRADE_LABELS, gradeFor } from "@/lib/leads/score";
import { cn } from "@/lib/utils";

/**
 * A lead's score as ten steps (owner, 29 Nov 2026 — "9/10" reads faster than "72 · Hot"): the steps it has filled,
 * pale amber for a cold lead, amber for a warm one, and green at the top for a hot one; the score out of ten beside it,
 * and the exact score and grade on hover. The score itself is the same 0–100 (src/lib/leads/score.ts).
 */
export function LeadScoreMeter({ score, className }: { score: number | null | undefined; className?: string }) {
  if (score === null || score === undefined) return null;
  const grade = gradeFor(score);
  const steps = Math.max(0, Math.min(10, Math.round(score / 10)));
  const fill = (i: number) => {
    if (i > steps) return "bg-line-strong/60";
    if (grade === "HOT") return i > 6 ? "bg-success" : "bg-warning";
    if (grade === "WARM") return "bg-warning";
    return "bg-warning/45";
  };
  return (
    <span className={cn("inline-flex items-center gap-2", className)} title={`Lead score ${score} of 100 — ${GRADE_LABELS[grade]}`}>
      <span className="inline-flex items-center gap-[2px]" aria-hidden="true">
        {Array.from({ length: 10 }, (_, k) => (
          <span key={k} className={cn("h-3.5 w-[5px] rounded-[2px]", fill(k + 1))} />
        ))}
      </span>
      <span className="rounded-md border border-line-strong px-1.5 text-[11px] font-medium tabular-nums text-muted">{steps}/10</span>
      <span className="sr-only">
        Lead score {score} of 100, {GRADE_LABELS[grade]}
      </span>
    </span>
  );
}
