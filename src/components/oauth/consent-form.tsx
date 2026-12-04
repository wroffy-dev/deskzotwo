"use client";

import { useState, useTransition } from "react";
import { answerMcpConnection } from "@/actions/mcp-oauth";
import { API_SCOPES } from "@/lib/api/scopes";
import { Button } from "@/components/ui/button";

const AREAS = [...new Set(API_SCOPES.map((s) => s.area))];

/** The consent page's choices: what the assistant may touch, then Allow or Cancel — both go back to the app. */
export function ConsentForm({ id, preselected }: { id: string; preselected: string[] }) {
  const [scopes, setScopes] = useState<string[]>(preselected);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toggle = (key: string, on: boolean) => setScopes((s) => (on ? [...new Set([...s, key])] : s.filter((x) => x !== key)));

  const answer = (allow: boolean) =>
    start(async () => {
      setError(null);
      const result = await answerMcpConnection({ id, allow, scopes });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      window.location.assign(result.data.url);
    });

  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="text-xs font-medium text-muted">What it may touch</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {AREAS.map((area) => (
            <div key={area} className="rounded-base border border-line px-3 py-2">
              <p className="text-xs font-semibold text-text">{area}</p>
              {API_SCOPES.filter((s) => s.area === area).map((s) => (
                <label key={s.key} className="mt-1 flex items-start gap-2 text-sm text-muted">
                  <input type="checkbox" className="mt-1" checked={scopes.includes(s.key)} onChange={(e) => toggle(s.key, e.target.checked)} disabled={pending} />
                  <span>{s.label}</span>
                </label>
              ))}
            </div>
          ))}
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => answer(false)} disabled={pending}>
          Cancel
        </Button>
        <Button type="button" onClick={() => answer(true)} disabled={pending || scopes.length === 0}>
          {pending ? "Connecting…" : "Allow"}
        </Button>
      </div>
    </div>
  );
}
