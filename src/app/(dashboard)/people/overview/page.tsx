import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { isModuleEnabled } from "@/actions/module";
import { loadPeopleOverview } from "@/actions/people-overview";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { ListHeader } from "@/components/ui/list-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PeopleOverviewView } from "@/components/hr/people-overview";
import { AttendanceByDay, HeadcountTrend, JoinersLeavers } from "@/components/hr/people-overview-charts";
import { formatCalendarDay } from "@/lib/time/zone";

/**
 * The People overview (owner, 29 Nov 2026 — src/lib/hr/overview.ts, and phase 2's src/lib/hr/overview-history.ts): HR's
 * whole company, a manager's team. Anybody with neither has no overview — the page is "not found" to them, as a refused
 * page is. `?month=yyyy-mm` picks the month the day-by-day chart and the report are for.
 */
export default async function PeopleOverviewPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  if (!(await isModuleEnabled("hr"))) return <ModuleDisabledNotice moduleKey="hr" />;
  const { month: wanted } = await searchParams;
  const page = await loadPeopleOverview(wanted);
  if (!page) notFound();
  const { overview, trend, month, days, mayDownload } = page;
  const everyone = overview.scopeLabel === "Everyone";
  return (
    <div className="animate-fade-rise">
      <ListHeader
        title={everyone ? "People overview" : "Team overview"}
        subtitle={`${formatCalendarDay(new Date(`${overview.today}T00:00:00Z`))} · ${everyone ? "everyone" : "the people who report to you"}`}
        actions={
          <>
            {mayDownload && (
              <a href={`/api/people/overview-report?month=${month.key}`}>
                <Button size="sm" variant="secondary">
                  <Download className="mr-1.5 h-4 w-4" aria-hidden />
                  {month.label} report
                </Button>
              </a>
            )}
            <Link href="/people">
              <Button size="sm" variant="secondary">
                People list
              </Button>
            </Link>
          </>
        }
      />
      <div className="mt-5 space-y-4">
        <PeopleOverviewView data={overview} />

        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="px-5 py-4">
            <h2 className="text-sm font-medium text-text">Headcount, last six months</h2>
            <p className="mb-2 text-xs text-subtle">At each month&apos;s end; this month, today.</p>
            <HeadcountTrend months={trend} />
          </Card>
          <Card className="px-5 py-4">
            <h2 className="text-sm font-medium text-text">Joined and left</h2>
            <p className="mb-2 text-xs text-subtle">By their joining day and last day.</p>
            <JoinersLeavers months={trend} />
          </Card>
        </div>

        <Card className="px-5 py-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-medium text-text">Attendance by day · {month.label}</h2>
              <p className="text-xs text-subtle">From the attendance recorded each day. A dot marks a holiday.</p>
            </div>
            <div className="flex items-center gap-1">
              <Link href={`/people/overview?month=${month.previous}`} aria-label="The month before">
                <Button size="icon" variant="ghost">
                  <ChevronLeft className="h-4 w-4" aria-hidden />
                </Button>
              </Link>
              {month.next ? (
                <Link href={`/people/overview?month=${month.next}`} aria-label="The month after">
                  <Button size="icon" variant="ghost">
                    <ChevronRight className="h-4 w-4" aria-hidden />
                  </Button>
                </Link>
              ) : (
                <Button size="icon" variant="ghost" disabled aria-label="This is the current month">
                  <ChevronRight className="h-4 w-4" aria-hidden />
                </Button>
              )}
            </div>
          </div>
          <AttendanceByDay days={days} />
        </Card>
      </div>
    </div>
  );
}
