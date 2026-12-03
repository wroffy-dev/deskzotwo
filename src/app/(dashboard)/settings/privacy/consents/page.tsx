import Link from "next/link";
import { getConsentRegister } from "@/actions/privacy";
import { SettingsPage } from "@/components/settings/settings-page";
import { SOURCE_LABELS } from "@/lib/privacy/consents";
import { TOPICS } from "@/lib/marketing/topics";
import { workspaceClock } from "@/lib/time/workspace";

export const metadata = { title: "Consent register" };

const STATUS_WORDS: Record<string, string> = { SUBSCRIBED: "Agreed", UNSUBSCRIBED: "Withdrawn", PENDING: "Not yet confirmed" };

/**
 * Settings › Privacy › Consent register (owner, 28 Nov 2026 — the DPDP toolkit; src/lib/privacy/consents.ts): every
 * consent record — who, what about, how, the evidence, when, and when withdrawn — filtered, and as a CSV.
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ topic?: string; status?: string; source?: string; q?: string; page?: string }> }) {
  return (
    <SettingsPage settingsKey="privacy" title="Consent register" description="Who agreed to hear from you about what, how, on what evidence and when — and who withdrew. Withdrawals are kept, never deleted.">
      <Register searchParams={searchParams} />
    </SettingsPage>
  );
}

async function Register({ searchParams }: { searchParams: Promise<{ topic?: string; status?: string; source?: string; q?: string; page?: string }> }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const filter = { topic: sp.topic, status: sp.status, source: sp.source, q: sp.q };
  const [found, clock] = await Promise.all([getConsentRegister(filter, page), workspaceClock()]);
  if (!found) return <p className="text-sm text-danger">The register is for whoever manages the workspace&apos;s settings and works with contacts.</p>;
  const qs = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...filter, ...extra })) if (v) p.set(k, v);
    return p.toString();
  };
  const pages = Math.max(1, Math.ceil(found.total / 100));
  return (
    <div className="space-y-3 text-sm">
      <form className="flex flex-wrap items-end gap-2" action="/settings/privacy/consents">
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Name, email or company" className="h-8 rounded-md border border-line bg-surface px-2" />
        <select name="topic" defaultValue={sp.topic ?? ""} className="h-8 rounded-md border border-line bg-surface px-2">
          <option value="">Every topic</option>
          {TOPICS.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </select>
        <select name="status" defaultValue={sp.status ?? ""} className="h-8 rounded-md border border-line bg-surface px-2">
          <option value="">Agreed or withdrawn</option>
          {Object.entries(STATUS_WORDS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select name="source" defaultValue={sp.source ?? ""} className="h-8 rounded-md border border-line bg-surface px-2">
          <option value="">Any way</option>
          {Object.entries(SOURCE_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <button type="submit" className="h-8 rounded-md border border-line px-3 hover:bg-surface-sunken">
          Show
        </button>
        <a href={`/api/privacy/consents?${qs({})}`} className="ml-auto h-8 rounded-md border border-line px-3 leading-8 hover:bg-surface-sunken">
          Download CSV
        </a>
      </form>
      <p className="text-muted">{found.total.toLocaleString("en-IN")} records</p>
      <div className="overflow-x-auto rounded-lg border border-line">
        <table className="w-full min-w-[900px] text-left">
          <thead className="bg-surface-sunken text-xs text-muted">
            <tr>
              {["Person", "Company", "About", "", "How", "Evidence", "Since", "Withdrawn"].map((h, i) => (
                <th key={i} className="px-3 py-2 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {found.rows.map((r) => (
              <tr key={r.id} className="border-t border-line align-top">
                <td className="px-3 py-2">
                  <div className="text-text">{r.contactName}</div>
                  <div className="text-xs text-muted">{r.email}</div>
                </td>
                <td className="px-3 py-2 text-muted">{r.company}</td>
                <td className="px-3 py-2 text-text">{r.topicLabel}</td>
                <td className="px-3 py-2">
                  <span className={r.status === "SUBSCRIBED" ? "text-success" : r.status === "UNSUBSCRIBED" ? "text-danger" : "text-warning"}>{STATUS_WORDS[r.status] ?? r.status}</span>
                </td>
                <td className="px-3 py-2 text-muted">{r.sourceLabel}</td>
                <td className="max-w-[320px] px-3 py-2 text-xs text-muted">{r.evidence}</td>
                <td className="whitespace-nowrap px-3 py-2 text-muted">{clock.date(r.capturedAt)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-muted">{r.withdrawnAt ? clock.date(r.withdrawnAt) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="flex gap-3">
          {page > 1 && <Link href={`/settings/privacy/consents?${qs({ page: String(page - 1) })}`}>← Newer</Link>}
          <span className="text-muted">
            Page {page} of {pages}
          </span>
          {page < pages && <Link href={`/settings/privacy/consents?${qs({ page: String(page + 1) })}`}>Older →</Link>}
        </div>
      )}
    </div>
  );
}
