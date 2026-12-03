import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { currentUser } from "@/lib/session";
import { isModuleEnabled } from "@/actions/module";
import { overviewReportAccess } from "@/actions/people-overview";
import { monthReport } from "@/lib/hr/overview-history";
import { recordAudit } from "@/lib/audit";
import { workspaceClock } from "@/lib/time/workspace";

/**
 * The People overview's month as an Excel file (owner, 29 Nov 2026 — src/lib/hr/overview-history.ts `monthReport`): a
 * summary, each person's days, the leave asked for, who joined and who left — in the overview's own scope (HR's everyone,
 * a manager's team). Needs data.exportPeople, as every way of taking employee records away as a file does; no salary
 * figure is in it, whoever takes it. Under /api, so `currentUser` applies the gate; recorded in the audit log.
 */

export const dynamic = "force-dynamic";

const KIND_WORDS: Record<string, string> = { RESIGNED: "Resigned", TERMINATED: "Terminated", RETIRED: "Retired", CONTRACT_ENDED: "Contract ended", ABSCONDED: "Absconded", DECEASED: "Deceased", DISABLED: "Disability" };
const asDay = (key: string | null) => (key ? new Date(`${key}T00:00:00Z`) : null);

export async function GET(request: Request) {
  const user = await currentUser();
  if (!user || !(await isModuleEnabled("hr"))) return new NextResponse("Not found", { status: 404 });
  const access = await overviewReportAccess();
  if (!access) return new NextResponse("Not found", { status: 404 });
  const clock = await workspaceClock();
  const today = clock.calendarDate(new Date());
  const monthKey = new URL(request.url).searchParams.get("month") ?? today.toISOString().slice(0, 7);
  const report = await monthReport(access.scope, monthKey, today);
  if (!report) return new NextResponse("Not found", { status: 404 });

  const book = new ExcelJS.Workbook();
  book.creator = "Deskzo";
  book.created = new Date();

  const summary = book.addWorksheet("Summary");
  summary.columns = [
    { header: "", width: 34 },
    { header: "", width: 20 },
  ];
  const lines: [string, string | number | null][] = [
    ["People report", report.label],
    ["Who", access.scope.everyone ? "Everyone" : "The people who report to me"],
    ["From", report.from],
    ["To", report.to],
    ["", null],
    ["People at the start of the month", report.summary.atStart],
    ["People at the end (or today)", report.summary.atEnd],
    ["Joined", report.summary.joined],
    ["Left", report.summary.left],
    ["Attrition %", report.summary.attritionPercent],
    ["Leave requests", report.summary.leaveRequests],
    ["Leave days approved", report.summary.leaveDays],
    ["", null],
    ["Taken by", user.name ?? user.email ?? ""],
    ["Note", "No salary or bank figure is in this report."],
  ];
  for (const l of lines) summary.addRow(l);
  summary.getRow(1).font = { bold: true, size: 13 };
  summary.getColumn(1).font = { bold: true };

  const people = book.addWorksheet("People");
  people.columns = [
    { header: "Name", width: 26 },
    { header: "Employee code", width: 14 },
    { header: "Team", width: 20 },
    { header: "Designation", width: 22 },
    { header: "Joined", width: 12, style: { numFmt: "dd mmm yyyy" } },
    { header: "Left", width: 12, style: { numFmt: "dd mmm yyyy" } },
    { header: "In the office", width: 12 },
    { header: "From home", width: 11 },
    { header: "Half days", width: 10 },
    { header: "On leave", width: 10 },
    { header: "Absent", width: 9 },
    { header: "Off (holiday, week off)", width: 14 },
    { header: "Days recorded", width: 12 },
  ];
  for (const p of report.people) {
    people.addRow([p.name, p.code ?? "", p.team, p.designation ?? "", asDay(p.joined), asDay(p.left), p.present, p.wfh, p.halfDay, p.leave, p.absent, p.off, p.recorded]);
  }

  const leave = book.addWorksheet("Leave");
  leave.columns = [
    { header: "Name", width: 26 },
    { header: "Type", width: 18 },
    { header: "From", width: 12, style: { numFmt: "dd mmm yyyy" } },
    { header: "To", width: 12, style: { numFmt: "dd mmm yyyy" } },
    { header: "Days", width: 8 },
    { header: "Status", width: 11 },
    { header: "Reason", width: 50 },
  ];
  for (const l of report.leave) leave.addRow([l.name, l.type, asDay(l.from), asDay(l.to), l.days, l.status, l.reason]);

  const moves = book.addWorksheet("Joined and left");
  moves.columns = [
    { header: "Name", width: 26 },
    { header: "Team", width: 20 },
    { header: "Designation", width: 22 },
    { header: "", width: 10 },
    { header: "On", width: 12, style: { numFmt: "dd mmm yyyy" } },
    { header: "How they left", width: 16 },
  ];
  for (const m of report.movements) moves.addRow([m.name, m.team, m.designation ?? "", m.kind, asDay(m.on), m.how ? (KIND_WORDS[m.how] ?? m.how) : ""]);

  for (const sheet of [people, leave, moves]) {
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columnCount } };
  }

  await recordAudit({
    userId: user.id,
    action: "CREATE",
    entityType: "Export",
    entityId: `people-report:${monthKey}`,
    entityLabel: `Downloaded the People report for ${report.label} (${access.scope.everyone ? "everyone" : "their team"}, ${report.people.length} people)`,
  });

  const file = Buffer.from(await book.xlsx.writeBuffer());
  return new NextResponse(new Uint8Array(file), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="people-report-${monthKey}.xlsx"`,
      "cache-control": "private, no-store",
    },
  });
}
