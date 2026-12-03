"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { LoaderCircle } from "lucide-react";
import { saveSupportSettings } from "@/actions/platform/console-support";
import { ConfirmDialog } from "@/components/console/kit/confirm-dialog";
import { useConsoleAction } from "@/components/console/kit/use-console-action";
import { ChangedBy, SettingSwitch, type SettingChange } from "@/components/console/settings/signup-settings";
import { ActionNoticeRegion } from "@/components/ui/action-notice";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import {
  COUNTRY_CONTACT_FIELDS,
  HELPLINE_PATTERN,
  RETENTION_DAYS,
  SETTINGS_LIMITS,
  SUPPORT_EMAIL_PLACEHOLDER,
  type CountrySupportContact,
  type SupportSettingsView,
} from "@/lib/support/types";
import { cn } from "@/lib/utils";
import { PhoneInput } from "@/components/ui/phone-input";

/**
 * Settings › Support, for owners and admins: whether workspaces show Contact Support at all, the
 * address new requests are announced to (and that customers' replies reach), the helpline and its
 * hours shown in the dialog, whether screen recording is offered, and how long a closed request's
 * files are kept. One form, one Save (`saveSupportSettings` writes them all); switching Contact
 * Support off for every workspace is confirmed first.
 *
 * The four contact fields are for every country, or for one (owner, 27 Nov 2026 — "this should be country specific"):
 * pick a country and what is typed is its own, with every country's under it where a field is left empty.
 *
 * The checks here mirror the server's (src/lib/support/settings.ts), which checks again and has the
 * last word.
 */

type ContactField = (typeof COUNTRY_CONTACT_FIELDS)[number];
type ContactDraft = Record<ContactField, string>;
type Draft = ContactDraft & { enabled: boolean; recording: boolean; days: string; countries: Record<string, ContactDraft> };
type Problems = Partial<Record<ContactField | "days", string>>;

/** A country the picker offers; `inUse` when workspaces are there or it has a contact of its own. */
export type SupportCountryOption = { code: string; label: string; inUse: boolean };
const EVERY = "*";
const EMPTY_CONTACT: ContactDraft = { email: "", helpline: "", hours: "", languages: "" };

const FIELD_LABEL = "text-sm font-medium text-text";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const chars = (s: string) => [...s].length;

const contactDraft = (c: CountrySupportContact): ContactDraft => ({ email: c.email ?? "", helpline: c.helpline ?? "", hours: c.hours ?? "", languages: c.languages ?? "" });

function draftOf(v: SupportSettingsView): Draft {
  return {
    enabled: v.enabled,
    email: v.email,
    helpline: v.helpline ?? "",
    hours: v.hours ?? "",
    languages: v.languages ?? "",
    recording: v.recording,
    days: String(v.retentionDays),
    countries: Object.fromEntries(Object.entries(v.countries).map(([code, c]) => [code, contactDraft(c)])),
  };
}

/** The countries' contacts as they would be saved: trimmed, empty fields and empty countries left out. */
function countriesOf(d: Draft): Record<string, CountrySupportContact> {
  const out: Record<string, CountrySupportContact> = {};
  for (const [code, c] of Object.entries(d.countries)) {
    const kept: CountrySupportContact = {};
    for (const field of COUNTRY_CONTACT_FIELDS) if (c[field].trim()) kept[field] = c[field].trim();
    if (Object.keys(kept).length) out[code] = kept;
  }
  return out;
}

/** What is wrong with each contact field, if anything — worded as the server words it. Only every country's email is required. */
function contactProblems(c: ContactDraft, every: boolean): Problems {
  const out: Problems = {};
  const email = c.email.trim();
  if (!email && every) out.email = "Give the support email address.";
  else if (email && (chars(email) > SETTINGS_LIMITS.email || !EMAIL.test(email))) out.email = "The support email isn't an email address.";
  const helpline = c.helpline.trim();
  if (helpline && (chars(helpline) > SETTINGS_LIMITS.helpline || !HELPLINE_PATTERN.test(helpline))) {
    out.helpline = "Digits, spaces, brackets, + and - only, at most 30.";
  }
  if (chars(c.hours.trim()) > SETTINGS_LIMITS.hours) out.hours = `Keep the hours to ${SETTINGS_LIMITS.hours} characters.`;
  if (chars(c.languages.trim()) > SETTINGS_LIMITS.languages) out.languages = `Keep the languages to ${SETTINGS_LIMITS.languages} characters.`;
  return out;
}

/** Every country's fields and the days. */
function problems(d: Draft): Problems {
  const out = contactProblems(d, true);
  const days = /^\d{1,4}$/.test(d.days.trim()) ? Number(d.days.trim()) : NaN;
  if (!Number.isInteger(days) || days < RETENTION_DAYS.min || days > RETENTION_DAYS.max) out.days = `${RETENTION_DAYS.min} to ${RETENTION_DAYS.max} whole days.`;
  return out;
}

export function SupportSettingsForm({
  settings,
  lastSaved,
  countries = [],
}: {
  settings: SupportSettingsView;
  lastSaved?: SettingChange | null;
  countries?: SupportCountryOption[];
}) {
  const id = useId();
  const action = useConsoleAction<SupportSettingsView>();
  const [confirming, setConfirming] = useState(false);
  const [country, setCountry] = useState(EVERY);

  // The saved values as a draft to edit — reset whenever the page brings back different ones, while
  // rendering rather than in an effect.
  const saved = JSON.stringify(settings);
  const [synced, setSynced] = useState(saved);
  const [draft, setDraft] = useState<Draft>(() => draftOf(settings));
  if (saved !== synced) {
    setSynced(saved);
    setDraft(draftOf(settings));
  }

  const initial = draftOf(settings);
  const dirty =
    (["enabled", "email", "helpline", "hours", "languages", "recording", "days"] as const).some((k) =>
      typeof initial[k] === "string" ? String(draft[k]).trim() !== initial[k] : draft[k] !== initial[k],
    ) || JSON.stringify(countriesOf(draft)) !== JSON.stringify(settings.countries);
  const everyErrors = problems(draft);
  const countryErrors = Object.fromEntries(Object.entries(draft.countries).map(([code, c]) => [code, contactProblems(c, false)]));
  const valid = Object.keys(everyErrors).length === 0 && Object.values(countryErrors).every((e) => Object.keys(e).length === 0);
  // What the four contact fields show and edit: every country's, or the picked country's own.
  const every = country === EVERY;
  const contact: ContactDraft = every ? draft : (draft.countries[country] ?? EMPTY_CONTACT);
  const errors: Problems = every ? everyErrors : { ...(countryErrors[country] ?? {}), days: everyErrors.days };
  const labelOf = (code: string) => countries.find((c) => c.code === code)?.label ?? code;
  const countryLabel = labelOf(country);
  const withOwn = Object.keys(countriesOf(draft)).sort((a, b) => labelOf(a).localeCompare(labelOf(b)));
  const badCountries = Object.entries(countryErrors)
    .filter(([code, e]) => code !== country && Object.keys(e).length > 0)
    .map(([code]) => labelOf(code));
  /** The hint under a contact field: for a country, what it falls back to. */
  const fallback = (field: ContactField, everyHelp: string) => {
    if (every) return everyHelp;
    const under = draft[field].trim();
    return `Left empty, workspaces in ${countryLabel} get every country's${under ? `: ${under}` : " (none)"}.`;
  };
  const switchingOff = settings.enabled && !draft.enabled;

  function edit(change: Partial<Draft>) {
    action.reset();
    setDraft((d) => ({ ...d, ...change }));
  }

  /** A contact field: every country's, or the picked country's own. */
  function editContact(field: ContactField, value: string) {
    if (every) return edit({ [field]: value } as Pick<Draft, ContactField>);
    action.reset();
    setDraft((d) => ({ ...d, countries: { ...d.countries, [country]: { ...(d.countries[country] ?? EMPTY_CONTACT), [field]: value } } }));
  }

  /** The picked country back to every country's contact. */
  function sameAsEvery() {
    action.reset();
    setDraft((d) => {
      const rest = { ...d.countries };
      delete rest[country];
      return { ...d, countries: rest };
    });
  }

  function discard() {
    action.reset();
    setDraft(draftOf(settings));
    setCountry(EVERY);
  }

  function commit() {
    action.run(
      () =>
        saveSupportSettings({
          enabled: draft.enabled,
          email: draft.email.trim(),
          helpline: draft.helpline.trim() || null,
          hours: draft.hours.trim() || null,
          languages: draft.languages.trim() || null,
          recording: draft.recording,
          retentionDays: draft.days.trim(),
          countries: countriesOf(draft),
        }),
      { success: "Support settings saved.", onDone: () => setConfirming(false) },
    );
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!dirty || !valid || action.pending) return;
    if (switchingOff) {
      action.reset();
      setConfirming(true);
      return;
    }
    commit();
  }

  const f = {
    enabled: `${id}-enabled`,
    enabledHelp: `${id}-enabled-help`,
    email: `${id}-email`,
    emailHelp: `${id}-email-help`,
    helpline: `${id}-helpline`,
    helplineHelp: `${id}-helpline-help`,
    hours: `${id}-hours`,
    hoursHelp: `${id}-hours-help`,
    languages: `${id}-languages`,
    languagesHelp: `${id}-languages-help`,
    recording: `${id}-recording`,
    recordingHelp: `${id}-recording-help`,
    days: `${id}-days`,
    daysHelp: `${id}-days-help`,
    country: `${id}-country`,
    countryHelp: `${id}-country-help`,
  };
  const placeholderEmail = every && draft.email.trim() === SUPPORT_EMAIL_PLACEHOLDER;
  const countryOptions = (inUse: boolean) =>
    countries
      .filter((c) => c.inUse === inUse)
      .map((c) => (
        <option key={c.code} value={c.code}>
          {c.label}
          {draft.countries[c.code] && COUNTRY_CONTACT_FIELDS.some((k) => draft.countries[c.code][k].trim()) ? " · own contact" : ""}
        </option>
      ));
  const countryHasOwn = !every && withOwn.includes(country);
  // The labels, written out here rather than inside the props below, where check:a11y would not see them.
  const emailLabel = (
    <label htmlFor={f.email} className={FIELD_LABEL}>
      Support email
    </label>
  );
  const helplineLabel = (
    <label htmlFor={f.helpline} className={FIELD_LABEL}>
      Helpline
    </label>
  );
  const hoursLabel = (
    <label htmlFor={f.hours} className={FIELD_LABEL}>
      Helpline hours
    </label>
  );
  const languagesLabel = (
    <label htmlFor={f.languages} className={FIELD_LABEL}>
      Languages
    </label>
  );
  const countryLabelEl = (
    <label htmlFor={f.country} className={FIELD_LABEL}>
      Contact for
    </label>
  );
  const daysLabel = (
    <label htmlFor={f.days} className={FIELD_LABEL}>
      Keep files after closing
    </label>
  );

  return (
    <>
      <form onSubmit={submit} noValidate>
        <div className="divide-y divide-line">
          <Row
            label={
              <span id={f.enabled} className="text-sm font-medium text-text">
                Contact Support in workspaces
              </span>
            }
            help={
              <p id={f.enabledHelp} className="text-xs text-muted">
                {draft.enabled
                  ? "Everybody signed in to a workspace sees the Contact Support button — except staff who went in as support, and anyone viewing as another user."
                  : "Off: no workspace shows the button, and new requests are refused."}
              </p>
            }
            control={<SettingSwitch checked={draft.enabled} onChange={(enabled) => edit({ enabled })} labelledBy={f.enabled} describedBy={f.enabledHelp} disabled={action.pending} />}
          />
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-3">
            <div className="min-w-0 flex-1 basis-64">
              {countryLabelEl}
              <p id={f.countryHelp} className="mt-0.5 text-xs text-muted">
                {every
                  ? "The email, helpline, hours and languages below are every country's. Pick a country to give its workspaces their own."
                  : `What workspaces in ${countryLabel} get. A field left empty is every country's.`}
                {withOwn.length > 0 && (
                  <>
                    {" Own contact: "}
                    {withOwn.map((code, i) => (
                      <span key={code}>
                        {i > 0 && ", "}
                        <button type="button" className="font-medium text-brand hover:underline" onClick={() => setCountry(code)}>
                          {labelOf(code)}
                        </button>
                      </span>
                    ))}
                    .
                  </>
                )}
              </p>
              {badCountries.length > 0 && <p className="mt-1 text-xs text-danger">Fix the contact for {badCountries.join(", ")} before saving.</p>}
            </div>
            <div className="flex w-full shrink-0 flex-col items-stretch gap-1.5 sm:w-auto sm:items-end">
              <Select id={f.country} value={country} onChange={(e) => setCountry(e.target.value)} aria-describedby={f.countryHelp} className="w-full sm:w-72">
                <option value={EVERY}>Every country</option>
                <optgroup label="Where workspaces are">{countryOptions(true)}</optgroup>
                <optgroup label="Other countries">{countryOptions(false)}</optgroup>
              </Select>
              {countryHasOwn && (
                <button type="button" className="text-xs font-medium text-brand hover:underline disabled:opacity-50" disabled={action.pending} onClick={sameAsEvery}>
                  Same as every country
                </button>
              )}
            </div>
          </div>
          <Field
            helpId={f.emailHelp}
            label={emailLabel}
            error={errors.email}
            help={
              placeholderEmail
                ? "Still the placeholder — set the real mailbox. New requests are announced here, and customers' replies to staff emails come back here."
                : fallback("email", "New requests are announced here, and it is the Reply-To of every email to a customer — their replies come back here, not to the console.")
            }
            warn={placeholderEmail}
          >
            <Input
              id={f.email}
              type="email"
              value={contact.email}
              onChange={(e) => editContact("email", e.target.value)}
              maxLength={SETTINGS_LIMITS.email}
              placeholder={every ? SUPPORT_EMAIL_PLACEHOLDER : draft.email.trim() || SUPPORT_EMAIL_PLACEHOLDER}
              autoComplete="off"
              readOnly={action.pending}
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={f.emailHelp}
              className={cn("w-full sm:w-72", errors.email && "border-danger")}
            />
          </Field>
          <Field helpId={f.helplineHelp} label={helplineLabel} error={errors.helpline} help={fallback("helpline", "Shown in the Contact Support dialog with the hours. Leave both empty to show neither.")}>
            <PhoneInput
              key={country}
              id={f.helpline}
              value={contact.helpline}
              onChange={(v) => editContact("helpline", v)}
              placeholder="80 1234 5678"
              autoComplete="off"
              readOnly={action.pending}
              aria-invalid={errors.helpline ? true : undefined}
              aria-describedby={f.helplineHelp}
              className={cn("w-full sm:w-72", errors.helpline && "border-danger")}
            />
          </Field>
          <Field helpId={f.hoursHelp} label={hoursLabel} error={errors.hours} help={fallback("hours", `One line, at most ${SETTINGS_LIMITS.hours} characters.`)}>
            <Input
              id={f.hours}
              value={contact.hours}
              onChange={(e) => editContact("hours", e.target.value)}
              maxLength={SETTINGS_LIMITS.hours}
              placeholder={every ? "Mon–Fri, 9:00 AM – 6:00 PM IST" : draft.hours.trim() || "Mon–Fri, 9:00 AM – 6:00 PM"}
              autoComplete="off"
              readOnly={action.pending}
              aria-invalid={errors.hours ? true : undefined}
              aria-describedby={f.hoursHelp}
              className={cn("w-full sm:w-72", errors.hours && "border-danger")}
            />
          </Field>
          <Field
            helpId={f.languagesHelp}
            label={languagesLabel}
            error={errors.languages}
            help={fallback("languages", "The languages support answers in, shown with the helpline on every workspace's dashboard.")}
          >
            <Input
              id={f.languages}
              value={contact.languages}
              onChange={(e) => editContact("languages", e.target.value)}
              maxLength={SETTINGS_LIMITS.languages}
              placeholder={every ? "English, Hindi" : draft.languages.trim() || "English, Arabic"}
              autoComplete="off"
              readOnly={action.pending}
              aria-invalid={errors.languages ? true : undefined}
              aria-describedby={f.languagesHelp}
              className={cn("w-full sm:w-72", errors.languages && "border-danger")}
            />
          </Field>
          <Row
            label={
              <span id={f.recording} className="text-sm font-medium text-text">
                Screen recording
              </span>
            }
            help={
              <p id={f.recordingHelp} className="text-xs text-muted">
                {draft.recording
                  ? "Offered in the dialog, after the customer consents — except where a workspace's copy or print protection applies to them."
                  : "Off: the Record screen button is disabled in every workspace."}
              </p>
            }
            control={<SettingSwitch checked={draft.recording} onChange={(recording) => edit({ recording })} labelledBy={f.recording} describedBy={f.recordingHelp} disabled={action.pending} />}
          />
          <Field
            helpId={f.daysHelp}
            label={daysLabel}
            error={errors.days}
            help={`Attachments and recordings are deleted this many days after a request is closed; the request itself stays. ${RETENTION_DAYS.min} to ${RETENTION_DAYS.max} days.`}
          >
            <span className="inline-flex items-center gap-2">
              <Input
                id={f.days}
                type="number"
                inputMode="numeric"
                min={RETENTION_DAYS.min}
                max={RETENTION_DAYS.max}
                step={1}
                value={draft.days}
                onChange={(e) => edit({ days: e.target.value.slice(0, 5) })}
                readOnly={action.pending}
                aria-invalid={errors.days ? true : undefined}
                aria-describedby={f.daysHelp}
                className={cn("w-24 text-right tabular-nums", errors.days && "border-danger")}
              />
              <span className="text-sm text-muted">days</span>
            </span>
          </Field>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <ChangedBy change={lastSaved} prefix="Last saved by" never="Never saved — these are the defaults" />
          <div className="flex items-center gap-2">
            {dirty && (
              <Button type="button" variant="ghost" size="sm" onClick={discard} disabled={action.pending}>
                Discard
              </Button>
            )}
            <Button
              type="submit"
              size="sm"
              disabled={!dirty || !valid}
              aria-disabled={action.pending || undefined}
              aria-busy={action.pending || undefined}
              className={cn(action.pending && !confirming && "cursor-wait opacity-70")}
            >
              {action.pending && !confirming && <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />}
              Save
            </Button>
          </div>
        </div>
        <ActionNoticeRegion notice={!confirming && action.error ? { tone: "error", message: action.error } : null} className="mt-3 empty:mt-0" />
      </form>

      <ConfirmDialog
        open={confirming}
        onClose={() => {
          setConfirming(false);
          action.reset();
        }}
        title="Switch Contact Support off"
        confirmLabel="Switch it off"
        tone="danger"
        pending={action.pending}
        error={action.error}
        onConfirm={commit}
      >
        <p>
          <span className="font-medium">Every workspace loses its Contact Support button</span> until it is switched back on. Requests already sent stay here
          and can still be answered.
        </p>
      </ConfirmDialog>
    </>
  );
}

/** A switch setting: its name and what the current choice means on the left, the control on the right. */
function Row({ label, help, control }: { label: ReactNode; help: ReactNode; control: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-3 first:pt-0">
      <div className="min-w-0 flex-1 basis-64">
        {label}
        <div className="mt-0.5">{help}</div>
      </div>
      <div className="shrink-0 pt-0.5">{control}</div>
    </div>
  );
}

/** A text setting: label, the field, and its hint — or, when the value won't do, what is wrong with it. */
function Field({ helpId, label, help, error, warn, children }: { helpId: string; label: ReactNode; help: string; error?: string; warn?: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-3">
      <div className="min-w-0 flex-1 basis-64">
        {label}
        <p id={helpId} role={error ? "alert" : undefined} className={cn("mt-0.5 text-xs", error ? "text-danger" : warn ? "text-warning" : "text-muted")}>
          {error ?? help}
        </p>
      </div>
      <div className="w-full shrink-0 sm:w-auto">{children}</div>
    </div>
  );
}
