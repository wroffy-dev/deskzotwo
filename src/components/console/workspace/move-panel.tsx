"use client";

import { useState } from "react";
import { ArrowRight, ArrowRightLeft, Trash2 } from "lucide-react";
import { consoleCancelWorkspaceMove, consoleMoveWorkspace, consoleRemoveOldWorkspaceCopy } from "@/actions/platform/console-workspace-move";
import { ActionButton } from "@/components/console/kit/action-button";
import { ConfirmBody } from "@/components/console/kit/confirm-dialog";
import { ImpactList } from "@/components/console/kit/impact";
import { AutoRefresh } from "@/components/console/kit/refresh";
import { RelativeTime } from "@/components/console/kit/relative-time";
import { StatusPill } from "@/components/console/kit/status";
import { StepUpCodeField } from "@/components/console/kit/step-up-code";
import { useConsoleAction } from "@/components/console/kit/use-console-action";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Label, Select } from "@/components/ui/input";
import type { Tone } from "@/lib/console-shared/types";
import type { MoveRow, MoveStatus, MoveView } from "@/lib/platform/workspace-move";

/**
 * Workspace 360 › Operations › Move to another server (src/lib/platform/workspace-move.ts): where its database can
 * go, the move under way with a way to stop it, and the last few, with the old copy each left behind.
 */

const STATUS: Record<MoveStatus, { label: string; tone: Tone }> = {
  WAITING: { label: "Waiting", tone: "info" },
  RUNNING: { label: "Moving", tone: "info" },
  DONE: { label: "Moved", tone: "success" },
  FAILED: { label: "Not moved", tone: "danger" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

export function MovePanel({ tenant, view, manage }: { tenant: { id: string; name: string; slug: string }; view: MoveView; manage: boolean }) {
  const open = view.moves.find((m) => m.status === "WAITING" || m.status === "RUNNING");
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-text">Move to another server</p>
          <p className="text-xs text-muted">
            {open
              ? "It is held at a notice while it is moved, and opens again by itself."
              : (view.blocked ?? (view.choices.length === 0 ? "No other server is ready. Add a database server in the admin console, on a server’s page." : `Its database is on ${view.here.id === null ? "the CRM’s own server" : view.here.name}.`))}
          </p>
        </div>
        {manage && !open && !view.blocked && view.choices.length > 0 && <MoveButton tenant={tenant} view={view} />}
        {open && <AutoRefresh seconds={5} />}
      </div>
      {view.moves.length > 0 && (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {view.moves.map((m) => (
            <MoveLine key={m.id} tenant={tenant} move={m} manage={manage} />
          ))}
        </ul>
      )}
    </div>
  );
}

function MoveLine({ tenant, move, manage }: { tenant: { id: string; name: string }; move: MoveRow; manage: boolean }) {
  const status = STATUS[move.status];
  const open = move.status === "WAITING" || move.status === "RUNNING";
  const at = move.finishedAt ?? move.startedAt ?? move.createdAt;
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 p-3 text-sm">
      <div className="min-w-0 space-y-1">
        <p className="flex flex-wrap items-center gap-1.5 text-text">
          <StatusPill tone={status.tone} dot={move.status === "RUNNING"}>
            {status.label}
          </StatusPill>
          <span>{move.fromName}</span>
          <ArrowRight aria-label="to" className="h-3.5 w-3.5 text-subtle" />
          <span>{move.toName}</span>
          <RelativeTime at={at} className="text-xs text-muted" />
        </p>
        {open && <p className="text-xs text-muted">{move.cancelRequested ? "Stopping, and putting it back…" : `${move.step}${move.status === "RUNNING" ? "…" : ""}`}</p>}
        {move.error && <p className="max-w-xl text-xs break-words text-danger">{move.error}</p>}
        {move.status === "DONE" && move.tables !== null && (
          <p className="text-xs text-muted">{`${move.tables.toLocaleString("en-IN")} tables and ${Number(move.rows ?? 0).toLocaleString("en-IN")} rows checked on both servers.`}</p>
        )}
        {move.oldCopy?.keptUntil && (
          <p className="text-xs text-muted">
            Old copy on {move.fromName}: locked, removed <RelativeTime at={move.oldCopy.keptUntil} absolute="date" />.
          </p>
        )}
        {move.oldCopy?.removedAt && <p className="text-xs text-muted">Old copy removed.</p>}
      </div>
      {manage && open && !move.cancelRequested && (
        <ActionButton
          action={() => consoleCancelWorkspaceMove(tenant.id, move.id)}
          label="Cancel move"
          variant="ghost"
          confirm={{ title: "Cancel the move", body: `${tenant.name} stays on ${move.fromName} and opens there again. Nothing is lost.`, confirmLabel: "Cancel move" }}
          success="The move is being stopped."
        />
      )}
      {manage && move.oldCopy?.keptUntil && <RemoveCopyButton tenant={tenant} move={move} />}
    </li>
  );
}

function MoveButton({ tenant, view }: { tenant: { id: string; name: string; slug: string }; view: MoveView }) {
  const { pending, error, run, reset } = useConsoleAction<{ id: string; toName: string }>();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState("");
  const [code, setCode] = useState("");
  const chosen = view.choices.find((c) => c.id === target);

  function dismiss() {
    if (pending) return;
    setOpen(false);
    reset();
  }

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={() => {
          reset();
          setTarget(view.choices.length === 1 ? view.choices[0]!.id : "");
          setCode("");
          setOpen(true);
        }}
      >
        <ArrowRightLeft aria-hidden="true" className="h-4 w-4" />
        Move to another server
      </Button>
      <Dialog open={open} onClose={dismiss} title={`Move ${tenant.name}`}>
        <ConfirmBody
          confirmLabel="Move workspace"
          pending={pending}
          error={error}
          confirmDisabled={!chosen || code.length !== 6}
          onCancel={dismiss}
          onConfirm={() =>
            run(() => consoleMoveWorkspace(tenant.id, target, code), {
              success: (d) => `${tenant.name} is being moved to ${d.toName}.`,
              onDone: () => setOpen(false),
            })
          }
        >
          <div className="space-y-1">
            <Label htmlFor="move-to">Move it to</Label>
            <Select id="move-to" value={target} onChange={(e) => setTarget(e.target.value)} disabled={pending}>
              <option value="">Choose a server</option>
              {view.choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
          <ImpactList
            items={[
              { label: "Its people", value: "See a moving notice for a few minutes, longer for a large one", tone: "warning" },
              { label: "Its data", value: "Copied, then every table checked on both servers" },
              { label: "If anything goes wrong", value: `It opens again on ${view.here.id === null ? "the CRM’s own server" : view.here.name}` },
              { label: "Old copy", value: "Locked, kept 7 days, then removed" },
              { label: "Its files and app", value: "Stay where they are" },
            ]}
          />
          <StepUpCodeField value={code} onChange={setCode} disabled={pending} optionalNote="A fresh code — each one works once." />
        </ConfirmBody>
      </Dialog>
    </>
  );
}

function RemoveCopyButton({ tenant, move }: { tenant: { id: string; name: string }; move: MoveRow }) {
  const { pending, error, run, reset } = useConsoleAction<null>();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");

  function dismiss() {
    if (pending) return;
    setOpen(false);
    reset();
  }

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={() => {
          reset();
          setCode("");
          setOpen(true);
        }}
      >
        <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
        Remove old copy
      </Button>
      <Dialog open={open} onClose={dismiss} title="Remove the old copy">
        <ConfirmBody
          confirmLabel="Remove old copy"
          tone="danger"
          pending={pending}
          error={error}
          confirmDisabled={code.length !== 6}
          onCancel={dismiss}
          onConfirm={() => run(() => consoleRemoveOldWorkspaceCopy(tenant.id, move.id, code), { success: "The old copy is being removed.", onDone: () => setOpen(false) })}
        >
          <p>{`Deletes the copy ${tenant.name} left on ${move.fromName}. The workspace itself, on ${move.toName}, isn’t touched. This can’t be undone.`}</p>
          <StepUpCodeField value={code} onChange={setCode} disabled={pending} optionalNote="A fresh code — each one works once." />
        </ConfirmBody>
      </Dialog>
    </>
  );
}
