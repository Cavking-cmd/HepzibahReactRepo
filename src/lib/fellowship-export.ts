/**
 * Turns the backend's fellowship export data into the PDF report and the Excel workbook.
 * Everything here works on the data passed in (from GET /api/Fellowship/report/export), so the
 * files always match the filters the admin chose.
 */
import type { CenterAssignmentDto, FellowshipExportDto } from "@/lib/api";
import {
  formatDay,
  formatNumber,
  monthLabel,
  parseIsoDate,
  submissionLabel,
  weekLabel,
} from "@/lib/fellowship";
import { PALETTE, type ReportBlock, type ReportPdfOptions } from "@/lib/report-pdf";
import type { CellValue, SheetRow, SheetSpec } from "@/lib/xlsx";
import { columnName } from "@/lib/xlsx";

export const ORGANISATION = "RCCG Hephzibah Parish - House Fellowship Department";

export interface ExportContext {
  /** e.g. "December 2026" or "Week of 14 Dec 2026". */
  periodLabel: string;
  /** e.g. "All centres" or the centre's name. */
  scopeLabel: string;
  generatedBy?: string;
}

function generatedText(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" });
}

function assignmentStatus(a: CenterAssignmentDto): string {
  return a.status === "Archived" ? "Switched off" : a.status;
}

export function fileBaseName(data: FellowshipExportDto): string {
  const r = data.report;
  const scope = r.centerName ? `-${r.centerName.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase()}` : "";
  return `house-fellowship-report-${r.from.slice(0, 10)}-to-${r.to.slice(0, 10)}${scope}`;
}

// ------------------------------------------------------------------ PDF

export function buildFellowshipPdfOptions(data: FellowshipExportDto, ctx: ExportContext): ReportPdfOptions {
  const r = data.report;
  const s = r.summary;
  const centers = r.centers;
  const blocks: ReportBlock[] = [];

  blocks.push({ kind: "heading", text: "Summary" });
  blocks.push({
    kind: "stats",
    columns: 4,
    items: [
      { label: "Total attendance", value: formatNumber(s.totalAttendance), note: `${formatNumber(s.records)} meetings recorded` },
      { label: "Men", value: formatNumber(s.men) },
      { label: "Women", value: formatNumber(s.women) },
      { label: "Children", value: formatNumber(s.children) },
      { label: "New converts", value: formatNumber(s.newConverts) },
      { label: "Average per meeting", value: s.averagePerMeeting.toFixed(1) },
      {
        label: "Submission rate",
        value: s.expectedSubmissions ? `${s.submissionRate}%` : "-",
        note: s.expectedSubmissions ? `${s.receivedSubmissions} of ${s.expectedSubmissions} weekly reports` : "No finished weeks yet",
      },
      { label: "Active centres", value: formatNumber(s.totalCenters), note: `${s.assignedCenters} assigned, ${s.unassignedCenters} unassigned` },
    ],
  });
  blocks.push({
    kind: "text",
    muted: true,
    text: `Fellowship officers: ${s.totalOfficers}. Weeks run Monday to Sunday; a centre counts as submitted for a week when it has a record dated that week. Weeks that have not finished yet are not counted as missed.`,
  });

  blocks.push({ kind: "heading", text: "Attendance" });
  if (r.weekly.length > 1) {
    blocks.push({
      kind: "bars",
      title: "Weekly attendance (men, women, children)",
      stacked: true,
      labels: r.weekly.map((w) => weekLabel(w.weekStart)),
      series: [
        { name: "Men", values: r.weekly.map((w) => w.men), color: PALETTE.men },
        { name: "Women", values: r.weekly.map((w) => w.women), color: PALETTE.women },
        { name: "Children", values: r.weekly.map((w) => w.children), color: PALETTE.children },
      ],
    });
  }
  blocks.push({
    kind: "share",
    title: "Attendance composition",
    parts: [
      { label: "Men", value: s.men, color: PALETTE.men },
      { label: "Women", value: s.women, color: PALETTE.women },
      { label: "Children", value: s.children, color: PALETTE.children },
    ],
  });

  if (centers.length > 1) {
    blocks.push({
      kind: "hbars",
      title: "Total attendance by centre",
      labels: centers.map((c) => c.centerName),
      values: centers.map((c) => c.totalAttendance),
      color: PALETTE.accent,
      maxRows: 30,
    });
  }

  blocks.push({ kind: "heading", text: "New converts" });
  const useMonths = r.monthly.length > 2;
  const convertLabels = useMonths ? r.monthly.map((m) => monthLabel(m.month)) : r.weekly.map((w) => weekLabel(w.weekStart));
  const convertValues = useMonths ? r.monthly.map((m) => m.newConverts) : r.weekly.map((w) => w.newConverts);
  if (convertLabels.length > 1) {
    blocks.push({
      kind: "lines",
      title: useMonths ? "New converts by month" : "New converts by week",
      height: 130,
      labels: convertLabels,
      series: [{ name: "New converts", values: convertValues, color: PALETTE.converts }],
    });
  }
  const convertCentres = centers.filter((c) => c.newConverts > 0).sort((a, b) => b.newConverts - a.newConverts);
  blocks.push({
    kind: "table",
    title: "New converts by centre",
    headers: ["Centre", "New converts", "Share of converts", "Meetings"],
    widths: [3, 1.2, 1.2, 1],
    align: ["left", "right", "right", "right"],
    rows: convertCentres.map((c) => [
      c.centerName,
      formatNumber(c.newConverts),
      s.newConverts ? `${Math.round((c.newConverts / s.newConverts) * 100)}%` : "0%",
      formatNumber(c.records),
    ]),
    emptyText: "No new converts were recorded in this period.",
  });

  blocks.push({ kind: "heading", text: "Centre performance" });
  const totals = centers.reduce(
    (acc, c) => ({
      men: acc.men + c.men,
      women: acc.women + c.women,
      children: acc.children + c.children,
      total: acc.total + c.totalAttendance,
      converts: acc.converts + c.newConverts,
    }),
    { men: 0, women: 0, children: 0, total: 0, converts: 0 },
  );
  blocks.push({
    kind: "table",
    headers: ["Centre", "Officer", "Men", "Women", "Children", "Total", "Converts", "Weeks", "Status"],
    widths: [2.4, 1.7, 0.75, 0.9, 1.0, 0.85, 1.0, 0.8, 1.6],
    align: ["left", "left", "right", "right", "right", "right", "right", "right", "left"],
    totalRow: centers.length > 0,
    rows: [
      ...centers.map((c) => [
        c.centerName,
        c.officerName ?? "Not assigned",
        formatNumber(c.men),
        formatNumber(c.women),
        formatNumber(c.children),
        formatNumber(c.totalAttendance),
        formatNumber(c.newConverts),
        c.weeksExpected ? `${c.weeksSubmitted}/${c.weeksExpected}` : "-",
        submissionLabel(c.submissionStatus).label,
      ]),
      ...(centers.length > 0
        ? [["Total", "", formatNumber(totals.men), formatNumber(totals.women), formatNumber(totals.children), formatNumber(totals.total), formatNumber(totals.converts), "", ""]]
        : []),
    ],
  });

  const attention = centers.filter((c) => c.isDeclining || c.submissionStatus === "Missing" || c.submissionStatus === "None");
  if (attention.length > 0) {
    blocks.push({
      kind: "table",
      title: "Centres needing attention",
      headers: ["Centre", "Officer", "Reason"],
      widths: [2.4, 2, 4],
      rows: attention.map((c) => {
        const reasons: string[] = [];
        if (c.submissionStatus === "None") reasons.push(`no submissions in ${c.weeksExpected} week${c.weeksExpected === 1 ? "" : "s"}`);
        if (c.submissionStatus === "Missing") reasons.push(`missed ${c.weeksExpected - c.weeksSubmitted} of ${c.weeksExpected} weeks`);
        if (c.isDeclining && c.trendPercent !== null) reasons.push(`attendance down ${Math.abs(c.trendPercent)}% across the period`);
        return [c.centerName, c.officerName ?? "Not assigned", reasons.join("; ")];
      }),
    });
  }

  return {
    organisation: ORGANISATION,
    title: "House Fellowship Attendance Report",
    subtitle: `${ctx.periodLabel} - ${ctx.scopeLabel}`,
    meta: [
      `Reporting period: ${formatDay(r.from)} to ${formatDay(r.to)}`,
      `Generated: ${generatedText(r.generatedAt)}${ctx.generatedBy ? ` by ${ctx.generatedBy}` : ""}`,
    ],
    blocks,
    landscape: false,
    footerNote: "House Fellowship Department - confidential church record",
  };
}

// ------------------------------------------------------------------ Excel

const SUM = (col: number, firstRow: number, lastRow: number, value: number): CellValue =>
  lastRow >= firstRow
    ? { formula: `SUM(${columnName(col)}${firstRow}:${columnName(col)}${lastRow})`, value }
    : value;

function titleRows(title: string, ctx: ExportContext, data: FellowshipExportDto, width: number): SheetRow[] {
  return [
    { cells: [title], style: "title", mergeAcross: width },
    {
      cells: [`${ctx.periodLabel} (${formatDay(data.report.from)} to ${formatDay(data.report.to)}) - ${ctx.scopeLabel}`],
      style: "subtitle",
      mergeAcross: width,
    },
    { cells: [`Generated ${generatedText(data.report.generatedAt)} - ${ORGANISATION}`], style: "note", mergeAcross: width },
    { cells: [] },
  ];
}

export function buildFellowshipWorkbook(data: FellowshipExportDto, ctx: ExportContext): SheetSpec[] {
  const r = data.report;
  const s = r.summary;

  // 1. Department summary
  const summary: SheetSpec = {
    name: "Department Summary",
    widths: [34, 16, 46],
    formats: ["text", "int", "text"],
    rows: [
      ...titleRows("House Fellowship - Department Summary", ctx, data, 3),
      { cells: ["Measure", "Value", "Notes"], style: "header" },
      { cells: ["Active fellowship centres", s.totalCenters] },
      { cells: ["Centres with an officer", s.assignedCenters] },
      { cells: ["Centres without an officer", s.unassignedCenters] },
      { cells: ["Fellowship officers", s.totalOfficers] },
      { cells: ["Meetings recorded", s.records] },
      { cells: ["Men", s.men] },
      { cells: ["Women", s.women] },
      { cells: ["Children", s.children] },
      { cells: ["Total attendance", s.totalAttendance, "Men + women + children"], style: "total" },
      { cells: ["New converts", s.newConverts] },
      { cells: ["Average attendance per meeting", s.averagePerMeeting], formats: [undefined, "decimal"] },
      { cells: ["Weekly reports expected", s.expectedSubmissions, "Finished weeks x active centres"] },
      { cells: ["Weekly reports received", s.receivedSubmissions] },
    ],
  };
  // Excel rows of the two figures above (1-based), so the rate is a live formula.
  const expectedRow = summary.rows.length - 1;
  const receivedRow = summary.rows.length;
  summary.rows.push({
    cells: [
      "Submission rate",
      { formula: `IF(B${expectedRow}=0,0,B${receivedRow}/B${expectedRow})`, value: s.submissionRate / 100 },
      "Weekly reports received / expected",
    ],
    formats: [undefined, "percent"],
  });

  // 2. Centre performance
  const centers = r.centers;
  const perfHeader = 5;
  const perfFirst = perfHeader + 1;
  const perfLast = perfHeader + centers.length;
  const performance: SheetSpec = {
    name: "Centre Performance",
    widths: [32, 20, 26, 9, 9, 10, 10, 11, 10, 13, 13, 16, 16, 12],
    formats: ["text", "text", "text", "int", "int", "int", "int", "int", "int", "decimal", "int", "text", "date", "decimal"],
    headerRow: perfHeader,
    filterLastRow: Math.max(perfHeader, perfLast),
    rows: [
      ...titleRows("Centre Performance", ctx, data, 14),
      {
        cells: ["Centre", "Area", "Officer", "Men", "Women", "Children", "Total", "Converts", "Meetings", "Average", "Weeks submitted", "Status", "Last submission", "Trend %"],
        style: "header",
      },
      ...centers.map((c, i) => {
        const row = perfFirst + i;
        return {
          cells: [
            c.centerName,
            c.area ?? "",
            c.officerName ?? "Not assigned",
            c.men,
            c.women,
            c.children,
            { formula: `SUM(D${row}:F${row})`, value: c.totalAttendance },
            c.newConverts,
            c.records,
            c.averagePerMeeting,
            c.weeksExpected ? `${c.weeksSubmitted} of ${c.weeksExpected}` : "-",
            submissionLabel(c.submissionStatus).label + (c.isDeclining ? " / declining" : ""),
            c.lastSubmissionDate ? parseIsoDate(c.lastSubmissionDate) : "",
            c.trendPercent ?? "",
          ] as CellValue[],
        };
      }),
      {
        style: "total",
        cells: [
          "Total",
          "",
          "",
          SUM(3, perfFirst, perfLast, s.men),
          SUM(4, perfFirst, perfLast, s.women),
          SUM(5, perfFirst, perfLast, s.children),
          SUM(6, perfFirst, perfLast, s.totalAttendance),
          SUM(7, perfFirst, perfLast, s.newConverts),
          SUM(8, perfFirst, perfLast, s.records),
          s.averagePerMeeting,
          "",
          "",
          "",
          "",
        ],
      },
    ],
  };

  // 3. Weekly attendance records (one row per meeting)
  const records = data.records;
  const recHeader = 5;
  const recFirst = recHeader + 1;
  const recLast = recHeader + records.length;
  const weeklyRecords: SheetSpec = {
    name: "Weekly Attendance Records",
    widths: [14, 14, 32, 9, 9, 10, 10, 11, 12, 22],
    formats: ["date", "date", "text", "int", "int", "int", "int", "int", "text", "text"],
    headerRow: recHeader,
    filterLastRow: Math.max(recHeader, recLast),
    rows: [
      ...titleRows("Weekly Attendance Records", ctx, data, 10),
      { cells: ["Week of", "Meeting date", "Centre", "Men", "Women", "Children", "Total", "Converts", "Status", "Recorded by"], style: "header" },
      ...records.map((rec, i) => {
        const row = recFirst + i;
        const date = parseIsoDate(rec.date);
        const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7));
        return {
          cells: [
            monday,
            date,
            rec.centerName ?? "",
            rec.men,
            rec.women,
            rec.children,
            { formula: `SUM(D${row}:F${row})`, value: rec.total },
            rec.newConverts,
            rec.isLocked ? "Locked" : rec.isApproved ? "Approved" : "Pending",
            rec.recordedByName ?? "",
          ] as CellValue[],
        };
      }),
      {
        style: "total",
        cells: [
          "Total",
          "",
          `${records.length} meeting${records.length === 1 ? "" : "s"}`,
          SUM(3, recFirst, recLast, s.men),
          SUM(4, recFirst, recLast, s.women),
          SUM(5, recFirst, recLast, s.children),
          SUM(6, recFirst, recLast, s.totalAttendance),
          SUM(7, recFirst, recLast, s.newConverts),
          "",
          "",
        ],
      },
    ],
  };

  // 4. New converts statistics
  const weekly = r.weekly;
  const convHeader = 5;
  const convFirst = convHeader + 1;
  const convLast = convHeader + weekly.length;
  const convertCentres = [...r.centers].sort((a, b) => b.newConverts - a.newConverts);
  const converts: SheetSpec = {
    name: "New Converts",
    widths: [32, 14, 16, 18],
    formats: ["text", "int", "int", "percent"],
    headerRow: convHeader,
    filterLastRow: Math.max(convHeader, convLast),
    rows: [
      ...titleRows("New Converts Statistics", ctx, data, 4),
      { cells: ["Week of", "New converts", "Total attendance", "Converts per attendee"], style: "header" },
      ...weekly.map((w) => ({
        cells: [
          formatDay(w.weekStart),
          w.newConverts,
          w.total,
          w.total ? w.newConverts / w.total : 0,
        ] as CellValue[],
      })),
      {
        style: "total",
        cells: ["Total", SUM(1, convFirst, convLast, s.newConverts), SUM(2, convFirst, convLast, s.totalAttendance), s.totalAttendance ? s.newConverts / s.totalAttendance : 0],
      },
      { cells: [] },
      { cells: ["By centre"], style: "section" },
      { cells: ["Centre", "New converts", "Meetings", "Share of converts"], style: "header" },
      ...convertCentres.map((c) => ({
        cells: [c.centerName, c.newConverts, c.records, s.newConverts ? c.newConverts / s.newConverts : 0] as CellValue[],
      })),
    ],
  };
  // 5. Centre assignments
  const assignments = data.assignments;
  const asHeader = 5;
  const assignmentSheet: SheetSpec = {
    name: "Centre Assignments",
    widths: [32, 34, 26, 16, 26, 30, 14, 16, 16],
    formats: ["text", "text", "text", "text", "text", "text", "text", "date", "date"],
    headerRow: asHeader,
    filterLastRow: Math.max(asHeader, asHeader + assignments.length),
    rows: [
      ...titleRows("Centre Assignments", ctx, data, 9),
      { cells: ["Centre", "Address", "Area", "Host contact", "Officer", "Officer email", "Status", "Assigned on", "Last submission"], style: "header" },
      ...assignments.map((a) => ({
        cells: [
          a.centerName,
          a.location,
          a.area ?? "",
          a.contactPhone ?? "",
          a.officerName ?? "Not assigned",
          a.officerEmail ?? "",
          assignmentStatus(a),
          a.officerAssignedDate ? parseIsoDate(a.officerAssignedDate) : "",
          a.lastSubmissionDate ? parseIsoDate(a.lastSubmissionDate) : "",
        ] as CellValue[],
      })),
    ],
  };

  return [summary, performance, weeklyRecords, converts, assignmentSheet];
}
