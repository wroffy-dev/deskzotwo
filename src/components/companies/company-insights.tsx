import { insightsFor } from "@/actions/insights";
import { formatMoneyWhole } from "@/lib/currency";
import { workspaceClock } from "@/lib/time/workspace";
import { formatCalendarDay } from "@/lib/time/zone";
import { InsightsView, type InsightsShown } from "@/components/companies/insights-view";

/**
 * The customer page's Insights tab (owner, 30 Nov 2026 — src/lib/customers/insights.ts): read here, on the server, and
 * put into words — money in the workspace's currency, days on its clock — for the view, which only draws and asks.
 */
export async function CompanyInsights({ companyId }: { companyId: string }) {
  const got = await insightsFor(companyId);
  if (!got) return null;
  const { data, canEdit } = got;
  const clock = await workspaceClock();
  const money = (n: number) => formatMoneyWhole(n);
  const f = data.figures;
  const change = f.prev12 > 0 ? Math.round(((f.last12 - f.prev12) / f.prev12) * 100) : null;
  const shown: InsightsShown = {
    health: data.health,
    signals: data.signals,
    ready: data.ready,
    tiles: [
      { label: "Bought in the last 12 months", value: money(f.last12), note: change === null ? (f.last12 > 0 ? "new this year" : "nothing yet") : `${change >= 0 ? "+" : "−"}${Math.abs(change)}% on the 12 before`, tone: change !== null && change <= -10 ? "danger" : change !== null && change >= 10 ? "success" : null },
      { label: "Renewals, next 90 days", value: money(f.renewals90.value), note: f.renewals90.count ? `${f.renewals90.count} subscription${f.renewals90.count === 1 ? "" : "s"} · ${f.renewals90.quoted} quoted` : "none due", tone: f.renewals90.count > f.renewals90.quoted ? "warning" : null },
      {
        label: "Overdue",
        value: money(f.overdue),
        note: f.overdue > 0 ? `oldest ${f.oldestOverdueDays} days${f.avgDaysToPay !== null ? ` · pays in ${f.avgDaysToPay} days` : ""}${f.termsDays === null ? "" : f.termsDays === 0 ? " (due on receipt)" : ` (terms ${f.termsDays} days)`}` : f.avgDaysToPay !== null ? `pays in ${f.avgDaysToPay} days on average` : "nothing owed",
        tone: f.overdue > 0 ? "danger" : null,
      },
      { label: "Lifetime", value: money(f.lifetime), note: f.firstOrderAt ? `customer since ${f.firstOrderAt.getFullYear()}` : "no orders yet", tone: null },
    ],
    contact: f.lastContact ? `Last ${f.lastContact.kind} ${clock.date(f.lastContact.at)}` : "No call, meeting or email on record",
    support: [f.openTickets ? `${f.openTickets} open ticket${f.openTickets === 1 ? "" : "s"}` : "No open tickets", f.csat !== null ? `feedback ${f.csat.toFixed(1)} of 5` : null].filter(Boolean).join(" · "),
    buys: data.buys.map((b) => ({ brand: b.brand, value: money(b.value) })),
    elsewhere: data.elsewhere.map((e) => ({ product: e.product, renewsOn: e.renewsOn ? formatCalendarDay(e.renewsOn) : null })),
    remarks: data.remarks.map((r) => ({ id: r.id, kind: r.kind, body: r.body, pinned: r.pinned, author: r.author, at: clock.date(r.createdAt), mine: r.mine })),
    news: data.news.map((n) => ({ id: n.id, title: n.title, url: n.url, source: n.source, at: n.publishedAt ? clock.date(n.publishedAt) : null, summary: n.summary, suggestion: n.suggestion, action: n.action, acted: !!n.actedAt })),
    newsWatch: { on: data.newsWatch.on, checked: data.newsWatch.checkedAt ? clock.date(data.newsWatch.checkedAt) : null },
  };
  return <InsightsView companyId={companyId} canEdit={canEdit} shown={shown} />;
}
