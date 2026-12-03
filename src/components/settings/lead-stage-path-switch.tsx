"use client";

import { useId, useState, useTransition } from "react";
import { saveLeadStagePath } from "@/actions/pipeline";
import { Switch } from "@/components/ui/switch";

/** Settings › Pipeline: the stage path under a lead's title, on or off (owner, 28 Nov 2026 — on unless switched off). */
export function LeadStagePathSwitch({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4 rounded-lg border border-line bg-surface p-4">
      <div>
        <p id={`${id}-label`} className="text-sm font-medium text-text">
          Show the stage path on each lead
        </p>
        <p id={`${id}-help`} className="mt-0.5 text-sm text-muted">
          A row of the pipeline&apos;s stages under the lead&apos;s title: how far it has come, and one click to move it on.
        </p>
        {error && <p className="mt-1 text-xs text-danger">{error}</p>}
      </div>
      <Switch
        checked={on}
        disabled={pending}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-help`}
        onChange={(next) => {
          setError(null);
          setOn(next);
          start(async () => {
            const result = await saveLeadStagePath({ showPath: next });
            if (!result.ok) {
              setOn(!next);
              setError(result.error);
            }
          });
        }}
      />
    </div>
  );
}
