"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { VisitStatus } from "@prisma/client";
import { checkInVisit, completeVisit, setVisitStatus, deleteVisit } from "@/actions/visit";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/input";
import { useWording } from "@/components/terms/wording-provider";
import { slot } from "@/lib/terms/dictionary";
import { confirmAction } from "@/components/ui/confirm";

export function VisitActions({
  id,
  status,
  distanceKm,
  canEdit,
}: {
  id: string;
  status: VisitStatus;
  distanceKm: string;
  /** False when you're only allowed to look — a manager viewing someone outside their own line. */
  canEdit: boolean;
}) {
  const router = useRouter();
  const w = useWording();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [writeUpOpen, setWriteUpOpen] = useState(false);
  const [outcome, setOutcome] = useState("");
  const [distance, setDistance] = useState(distanceKm);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelNote, setCancelNote] = useState("");
  const [cancelStatus, setCancelStatus] = useState<VisitStatus>("CANCELLED");

  if (!canEdit) return null;

  function run(fn: () => Promise<{ ok: true; data?: unknown } | { ok: false; error: string }>, after?: () => void) {
    setError(null);
    startTransition(async () => {
      const result = await fn();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      after?.();
      router.refresh();
    });
  }

  const open = status === "PLANNED" || status === "CHECKED_IN";

  return (
    <div className="space-y-3">
      {/* On a phone (owner, 29 Nov 2026): the next step and + Expense fixed above the tab bar, the rest under ⋯. */}
      <div
        className="fixed inset-x-0 z-30 flex items-center gap-2 border-t border-line bg-surface px-4 py-2 md:hidden"
        style={{ bottom: "calc(3.5rem + env(safe-area-inset-bottom))" }}
      >
        {status === "PLANNED" && (
          <Button className="flex-1" onClick={() => run(() => checkInVisit(id))} disabled={pending}>
            Check in
          </Button>
        )}
        {status === "CHECKED_IN" && (
          <Button className="flex-1" onClick={() => setWriteUpOpen(true)} disabled={pending}>
            {slot(w, "Complete visit", "visit", "Complete {one:lower}")}
          </Button>
        )}
        <Button variant="secondary" className={open ? undefined : "flex-1"} onClick={() => router.push(`/expenses/new?visitId=${id}`)} disabled={pending}>
          + Expense
        </Button>
        {open && (
          <details className="relative">
            <summary aria-label="More" className="inline-flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-lg border border-line text-muted [&::-webkit-details-marker]:hidden">
              ⋯
            </summary>
            <div className="absolute bottom-full right-0 z-20 mb-1 flex w-52 flex-col items-stretch gap-1 rounded-xl border border-line bg-surface p-1.5 shadow-lg">
              {status === "PLANNED" && (
                <Button variant="ghost" onClick={() => setWriteUpOpen(true)} disabled={pending}>
                  {slot(w, "Complete visit", "visit", "Complete {one:lower}")}
                </Button>
              )}
              <Button variant="ghost" onClick={() => router.push(`/visits/${id}/edit`)} disabled={pending}>
                Edit
              </Button>
              <Button variant="ghost" onClick={() => setCancelOpen(true)} disabled={pending}>
                Cancel / no show
              </Button>
              {status === "PLANNED" && (
                <Button
                  variant="ghost"
                  className="text-danger hover:bg-danger-bg hover:text-danger"
                  disabled={pending}
                  onClick={async () => {
                    if (await confirmAction(slot(w, "Delete this planned visit?", "visit", "Delete this planned {one:lower}?"))) run(() => deleteVisit(id), () => router.push("/visits"));
                  }}
                >
                  Delete
                </Button>
              )}
            </div>
          </details>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 max-md:hidden">
        {status === "PLANNED" && (
          <Button onClick={() => run(() => checkInVisit(id))} disabled={pending}>
            Check in
          </Button>
        )}
        {open && (
          <Button variant={status === "CHECKED_IN" ? "primary" : "secondary"} onClick={() => setWriteUpOpen(true)} disabled={pending}>
            {slot(w, "Complete visit", "visit", "Complete {one:lower}")}
          </Button>
        )}
        {open && (
          <Button variant="secondary" onClick={() => router.push(`/visits/${id}/edit`)} disabled={pending}>
            Edit
          </Button>
        )}
        <Button variant="secondary" onClick={() => router.push(`/expenses/new?visitId=${id}`)} disabled={pending}>
          Add expense
        </Button>
        {open && (
          <Button variant="ghost" onClick={() => setCancelOpen(true)} disabled={pending}>
            Cancel / no show
          </Button>
        )}
        {status === "PLANNED" && (
          <Button
            variant="ghost"
            className="text-danger hover:bg-danger-bg hover:text-danger"
            disabled={pending}
            onClick={async () => {
              if (await confirmAction(slot(w, "Delete this planned visit?", "visit", "Delete this planned {one:lower}?"))) run(() => deleteVisit(id), () => router.push("/visits"));
            }}
          >
            Delete
          </Button>
        )}
      </div>

      {error && <p className="text-sm text-danger">{error}</p>}

      <Dialog open={writeUpOpen} onClose={() => setWriteUpOpen(false)} title={slot(w, "Complete visit", "visit", "Complete {one:lower}")}>
        <div className="space-y-4">
          <p className="text-sm text-muted">
            {slot(w, "The write-up is what makes the visit worth logging — what was discussed, what was agreed, what happens next.", "visit", "The write-up is what makes the {one:lower} worth logging — what was discussed, what was agreed, what happens next.")}
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="outcome">Outcome</Label>
            <Textarea id="outcome" rows={5} value={outcome} onChange={(e) => setOutcome(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="distance">Distance travelled (km)</Label>
            <Input
              id="distance"
              type="number"
              min="0"
              step="0.1"
              value={distance}
              onChange={(e) => setDistance(e.target.value)}
            />
          </div>
          <div className="flex gap-2">
            <Button
              disabled={pending || !outcome.trim()}
              onClick={() =>
                run(
                  () => completeVisit({ id, outcome, distanceKm: distance }),
                  () => setWriteUpOpen(false),
                )
              }
            >
              {pending ? "Saving…" : "Complete"}
            </Button>
            <Button variant="secondary" onClick={() => setWriteUpOpen(false)}>
              Not yet
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={cancelOpen} onClose={() => setCancelOpen(false)} title={slot(w, "Cancel this visit", "visit", "Cancel this {one:lower}")}>
        <div className="space-y-4">
          <div className="flex gap-2">
            <Button
              size="sm"
              variant={cancelStatus === "CANCELLED" ? "primary" : "secondary"}
              onClick={() => setCancelStatus("CANCELLED")}
            >
              Cancelled
            </Button>
            <Button
              size="sm"
              variant={cancelStatus === "NO_SHOW" ? "primary" : "secondary"}
              onClick={() => setCancelStatus("NO_SHOW")}
            >
              They didn&apos;t show
            </Button>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cancelNote">Why</Label>
            <Textarea id="cancelNote" rows={3} value={cancelNote} onChange={(e) => setCancelNote(e.target.value)} />
          </div>
          <div className="flex gap-2">
            <Button
              variant="danger"
              disabled={pending || !cancelNote.trim()}
              onClick={() =>
                run(
                  () => setVisitStatus({ id, status: cancelStatus, note: cancelNote }),
                  () => setCancelOpen(false),
                )
              }
            >
              Save
            </Button>
            <Button variant="secondary" onClick={() => setCancelOpen(false)}>
              Keep it
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
