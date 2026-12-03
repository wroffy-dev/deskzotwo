"use client";

import { createContext, useCallback, useContext, useId, type ReactNode } from "react";

/**
 * Whether the signed-in person may leave the code out now (the admin console's My account › Authenticator codes):
 * "off", until a time (ms) after their last code, or null — a code every time, as here in the CRM, where nothing
 * provides it. The server decides; this only says so on the page, and a refusal asks for the code after all.
 */
export type StepUpLeeway = { until: number | "off" | null; minutes: number | null };
const StepUpContext = createContext<StepUpLeeway>({ until: null, minutes: null });

export function StepUpProvider({ value, children }: { value: StepUpLeeway; children: ReactNode }) {
  return <StepUpContext.Provider value={value}>{children}</StepUpContext.Provider>;
}

const leewayNow = (l: StepUpLeeway) => l.until === "off" || (typeof l.until === "number" && Date.now() < l.until);

/** `ready(code)`: a whole code typed, or none needed now. Not for changes that always ask (`always` on the field). */
export function useStepUpReady(): (code: string) => boolean {
  const leeway = useContext(StepUpContext);
  return useCallback((code: string) => code.length === 6 || leewayNow(leeway), [leeway]);
}

/**
 * The fresh authenticator code a dangerous console change asks of the owner making it (security audit
 * round two, 13 Nov 2026, R2-08 — src/lib/platform/step-up.ts). Each code works once: after signing in,
 * or after another such change, wait for the app to show the next one.
 */
export function StepUpCodeField({
  value,
  onChange,
  disabled,
  optionalNote,
  always,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  optionalNote?: string;
  /** Asked every time, whatever the person chose: staff accounts, payment keys. */
  always?: boolean;
}) {
  const id = useId();
  const leeway = useContext(StepUpContext);
  const spared = !always && leewayNow(leeway);
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-text">
        Code from your authenticator{spared && <span className="font-normal text-muted"> (not needed now)</span>}
      </label>
      <input
        id={id}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
        className="w-32 rounded-base border border-line bg-surface px-2.5 py-1.5 font-mono text-sm tracking-widest text-text"
        placeholder="123456"
      />
      <p className="text-[11px] text-muted">
        {spared
          ? leeway.until === "off"
            ? "You switched codes off for yourself (My account). Leave it empty."
            : `You gave one in the last ${leeway.minutes ?? ""} minutes: leave it empty (My account).`
          : (optionalNote ?? "A fresh code — each one works once. Every other owner is told of this change.")}
      </p>
    </div>
  );
}
