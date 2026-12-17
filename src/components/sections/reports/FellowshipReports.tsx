import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  apiRequest,
  type CenterPerformanceDto,
  type FellowshipCenterDto,
  type FellowshipExportDto,
  type FellowshipReportDto,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  formatNumber,
  monthLabel,
  percent,
  periodLabel,
  periodRange,
  shiftAnchor,
  submissionLabel,
  toQuery,
  weekLabel,
  type DateRange,
  type PeriodKind,
} from "@/lib/fellowship";
import { buildFellowshipPdfOptions, buildFellowshipWorkbook, fileBaseName, ORGANISATION } from "@/lib/fellowship-export";
import { downloadReportPdf } from "@/lib/report-pdf";
import { downloadWorkbook } from "@/lib/xlsx";
import { useServerPage } from "@/hooks/useServerPage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { TablePagination } from "@/components/TablePagination";
import { selectClass } from "@/components/sections/inventory/SubCategorySelect";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, XAxis, YAxis } from "recharts";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  FileDown,
  FileSpreadsheet,
  History,
  Loader2,
  Search,
} from "lucide-react";
import { CentreHistoryDialog } from "@/components/sections/fellowship/CentreHistoryDialog";
import { usePagination } from "@/hooks/usePagination";

const NO_OFFICER = "00000000-0000-0000-0000-000000000000";

const attendanceConfig = {
  men: { label: "Men", color: "var(--chart-1)" },
  women: { label: "Women", color: "var(--chart-2)" },
  children: { label: "Children", color: "var(--chart-3)" },
  total: { label: "Total", color: "var(--chart-4)" },
} satisfies ChartConfig;

const centreConfig = { totalAttendance: { label: "Total attendance", color: "var(--chart-1)" } } satisfies ChartConfig;
const convertsConfig = { newConverts: { label: "New converts", color: "var(--chart-4)" } } satisfies ChartConfig;
const submissionConfig = {
  centersSubmitted: { label: "Submitted", color: "var(--chart-3)" },
  missing: { label: "Missing", color: "var(--chart-5)" },
} satisfies ChartConfig;

const TONE_CLASS: Record<string, string> = {
  good: "bg-emerald-600/15 text-emerald-700 dark:text-emerald-300",
  warn: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  bad: "bg-destructive/10 text-destructive",
  muted: "",
};

function SubmissionBadge({ row }: { row: CenterPerformanceDto }) {
  const { label, tone } = submissionLabel(row.submissionStatus);
  return (
    <div className="space-y-0.5">
      <Badge variant={tone === "muted" ? "outline" : "secondary"} className={TONE_CLASS[tone]}>
        {label}
      </Badge>
      {row.weeksExpected > 0 && (
        <p className="text-[11px] text-muted-foreground">
          {row.weeksSubmitted} of {row.weeksExpected} weeks
        </p>
      )}
    </div>
  );
}

function Trend({ value, declining }: { value: number | null; declining: boolean }) {
  if (value === null) return <span className="text-muted-foreground">—</span>;
  const up = value > 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 tabular-nums ${declining ? "text-destructive" : up ? "text-emerald-600" : "text-muted-foreground"}`}
      title="Average attendance in the second half of the period compared with the first half"
    >
      {up ? <ArrowUp className="h-3 w-3" /> : value < 0 ? <ArrowDown className="h-3 w-3" /> : null}
      {Math.abs(value)}%
    </span>
  );
}

function StatCard({ label, value, note, highlight }: { label: string; value: string; note?: string; highlight?: boolean }) {
  return (
    <Card size="sm" className={highlight ? "border-primary/30 bg-primary/5" : undefined}>
      <CardContent className="space-y-1 py-1">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="text-2xl font-semibold tabular-nums">{value}</p>
        {note && <p className="text-[11px] text-muted-foreground">{note}</p>}
      </CardContent>
    </Card>
  );
}

function SortHead({
  label,
  column,
  sortBy,
  sortDir,
  onSort,
  right,
}: {
  label: string;
  column: string;
  sortBy: string;
  sortDir: "asc" | "desc";
  onSort: (column: string) => void;
  right?: boolean;
}) {
  const active = sortBy === column;
  return (
    <TableHead className={right ? "text-right" : undefined}>
      <button
        type="button"
        className={`inline-flex items-center gap-1 hover:text-foreground ${active ? "text-foreground" : ""}`}
        onClick={() => onSort(column)}
      >
        {label}
        {active && (sortDir === "desc" ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
      </button>
    </TableHead>
  );
}

/**
 * House Fellowship reports (Reports → Fellowship, and the Fellowship Admin's Reports page):
 * totals, charts, the centre performance table and PDF / Excel exports. Every figure comes from
 * the backend and follows the chosen period and centre.
 */
export function FellowshipReports() {
  const { user } = useAuth();
  const [kind, setKind] = useState<PeriodKind>("month");
  const [anchor, setAnchor] = useState(() => new Date());
  const [custom, setCustom] = useState<DateRange>(() => periodRange("month", new Date()));
  const [centerId, setCenterId] = useState("");
  const [centres, setCentres] = useState<FellowshipCenterDto[]>([]);

  const [report, setReport] = useState<FellowshipReportDto | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportLoading, setReportLoading] = useState(true);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [officerFilter, setOfficerFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState("total");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [pageNumber, setPageNumber] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [historyFor, setHistoryFor] = useState<CenterPerformanceDto | null>(null);
  const [exporting, setExporting] = useState<"pdf" | "xlsx" | null>(null);

  const range: DateRange = kind === "custom" ? custom : periodRange(kind, anchor);
  const rangeValid = !!range.from && !!range.to && range.from <= range.to;
  const label = periodLabel(kind, range);
  const isCurrent = kind !== "custom" && periodRange(kind, new Date()).from === range.from;
  const scopeLabel = centerId ? centres.find((c) => c.id === centerId)?.centerName ?? "One centre" : "All centres";

  useEffect(() => {
    let cancelled = false;
    void apiRequest<FellowshipCenterDto[]>("GET", "/api/FellowshipCenter").then((result) => {
      if (!cancelled && result.ok && Array.isArray(result.body?.data)) {
        setCentres([...result.body!.data].sort((a, b) => a.centerName.localeCompare(b.centerName)));
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const filterQuery = useMemo(
    () => ({ from: range.from, to: range.to, centerId: centerId || null }),
    [range.from, range.to, centerId],
  );

  const loadReport = useCallback(async () => {
    if (!rangeValid) return;
    setReportLoading(true);
    const result = await apiRequest<FellowshipReportDto>("GET", `/api/Fellowship/report${toQuery(filterQuery)}`);
    setReportLoading(false);
    if (result.ok && result.body?.data) {
      setReport(result.body.data);
      setReportError(null);
    } else {
      setReportError(
        result.httpStatus === 401 || result.httpStatus === 403
          ? "You don't have access to the fellowship reports. Sign out and back in if your role was changed recently."
          : result.body?.message ?? "The report could not be loaded.",
      );
    }
  }, [filterQuery, rangeValid]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPageNumber(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => setPageNumber(1), [filterQuery, officerFilter, statusFilter, sortBy, sortDir]);

  const table = useServerPage<CenterPerformanceDto>(rangeValid ? "/api/Fellowship/report/centers" : null, {
    ...filterQuery,
    search,
    officerUserId: officerFilter || null,
    submissionStatus: statusFilter,
    sortBy,
    sortDir,
    pageNumber,
    pageSize,
  });

  const officerOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of report?.centers ?? []) if (c.officerUserId && c.officerName) map.set(c.officerUserId, c.officerName);
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [report]);

  function onSort(column: string) {
    if (sortBy === column) setSortDir(sortDir === "desc" ? "asc" : "desc");
    else {
      setSortBy(column);
      setSortDir(column === "name" || column === "officer" ? "asc" : "desc");
    }
  }

  async function exportReport(format: "pdf" | "xlsx") {
    if (!rangeValid) return;
    setExporting(format);
    const result = await apiRequest<FellowshipExportDto>("GET", `/api/Fellowship/report/export${toQuery(filterQuery)}`);
    if (!result.ok || !result.body?.data) {
      setExporting(null);
      toast.error(result.body?.message ?? "The export could not be prepared.");
      return;
    }
    try {
      const data = result.body.data;
      const ctx = { periodLabel: label, scopeLabel, generatedBy: user?.email };
      if (format === "pdf") downloadReportPdf(`${fileBaseName(data)}.pdf`, buildFellowshipPdfOptions(data, ctx));
      else downloadWorkbook(`${fileBaseName(data)}.xlsx`, buildFellowshipWorkbook(data, ctx), { title: `House Fellowship report - ${label}`, author: ORGANISATION });
      toast.success(format === "pdf" ? "PDF report downloaded." : "Excel workbook downloaded.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The file could not be created.");
    } finally {
      setExporting(null);
    }
  }

  const s = report?.summary;
  const weekly = useMemo(
    () => (report?.weekly ?? []).map((w) => ({ ...w, label: weekLabel(w.weekStart), missing: Math.max(0, w.centersExpected - w.centersSubmitted) })),
    [report],
  );
  const useMonths = (report?.monthly.length ?? 0) > 3;
  const convertSeries = useMemo(
    () =>
      useMonths
        ? (report?.monthly ?? []).map((m) => ({ label: monthLabel(m.month), newConverts: m.newConverts }))
        : weekly.map((w) => ({ label: w.label, newConverts: w.newConverts })),
    [report, weekly, useMonths],
  );
  const centreBars = useMemo(
    () => (report?.centers ?? []).filter((c) => c.totalAttendance > 0 || !c.isArchived).slice(0, 25),
    [report],
  );
  const composition = s
    ? [
        { key: "men", label: "Men", value: s.men, fill: "var(--color-men)" },
        { key: "women", label: "Women", value: s.women, fill: "var(--color-women)" },
        { key: "children", label: "Children", value: s.children, fill: "var(--color-children)" },
      ]
    : [];
  const attention = useMemo(
    () => (report?.centers ?? []).filter((c) => c.isDeclining || c.submissionStatus === "Missing" || c.submissionStatus === "None"),
    [report],
  );
  const attentionPaging = usePagination(attention);

  return (
    <div className="space-y-6">
      {/* Period, centre and exports (same layout as the attendance reports) */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border p-0.5" role="group" aria-label="Reporting period">
            {(["week", "month", "year", "custom"] as PeriodKind[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  if (k === "custom") setCustom(range);
                  setKind(k);
                }}
                className={`rounded-md px-3 py-1 text-sm transition-colors ${kind === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                aria-pressed={kind === k}
              >
                {k === "week" ? "Weekly" : k === "month" ? "Monthly" : k === "year" ? "Yearly" : "Custom"}
              </button>
            ))}
          </div>
          {kind !== "custom" ? (
            <div className="flex items-center gap-2">
              <Button variant="outline" size="icon" aria-label="Previous period" onClick={() => setAnchor(shiftAnchor(kind, anchor, -1))}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="min-w-36 text-center text-sm font-medium">{label}</span>
              <Button variant="outline" size="icon" aria-label="Next period" onClick={() => setAnchor(shiftAnchor(kind, anchor, 1))}>
                <ChevronRight className="h-4 w-4" />
              </Button>
              {isCurrent ? (
                <Badge variant="outline">Current</Badge>
              ) : (
                <Button variant="ghost" size="sm" onClick={() => setAnchor(new Date())}>
                  Back to current
                </Button>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Input type="date" className="w-40" value={custom.from} max={custom.to || undefined} onChange={(e) => setCustom({ ...custom, from: e.target.value })} aria-label="From date" />
              <span className="text-muted-foreground">to</span>
              <Input type="date" className="w-40" value={custom.to} min={custom.from || undefined} onChange={(e) => setCustom({ ...custom, to: e.target.value })} aria-label="To date" />
              {!rangeValid && <span className="text-xs text-destructive">Choose a start date before the end date.</span>}
            </div>
          )}
          <select className={`${selectClass} sm:w-56`} value={centerId} onChange={(e) => setCenterId(e.target.value)} aria-label="Fellowship centre">
            <option value="">All centres</option>
            {centres.map((c) => (
              <option key={c.id} value={c.id}>
                {c.centerName}
                {c.isArchived ? " (switched off)" : ""}
              </option>
            ))}
          </select>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" disabled={!report || !!exporting} onClick={() => void exportReport("pdf")} title="Download the report with charts and tables as a PDF">
            {exporting === "pdf" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />} Print Report PDF
          </Button>
          <Button variant="outline" size="sm" disabled={!report || !!exporting} onClick={() => void exportReport("xlsx")} title="Download the report as an Excel workbook">
            {exporting === "xlsx" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />} Download Excel
          </Button>
        </div>
      </div>

      {reportError ? (
        <Card>
          <CardContent className="space-y-2 py-6 text-center">
            <p className="text-sm text-destructive">{reportError}</p>
            <Button variant="outline" size="sm" onClick={() => void loadReport()}>
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : !report || !s ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {Array.from({ length: 10 }, (_, i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
          <Skeleton className="h-72 w-full" />
        </div>
      ) : (
        <div className={`space-y-6 ${reportLoading ? "opacity-70 transition-opacity" : ""}`}>
          {/* Summary */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              label="Total attendance"
              value={formatNumber(s.totalAttendance)}
              note={`Men ${formatNumber(s.men)} · Women ${formatNumber(s.women)} · Children ${formatNumber(s.children)}`}
              highlight
            />
            <StatCard label="New converts" value={formatNumber(s.newConverts)} note={`${formatNumber(s.records)} meetings · avg ${s.averagePerMeeting} per meeting`} />
            <StatCard
              label="Centres linked"
              value={`${s.assignedCenters} / ${s.totalCenters}`}
              note={s.unassignedCenters ? `${s.unassignedCenters} without an officer · ${s.totalOfficers} officers` : `${s.totalOfficers} officers`}
            />
            <StatCard
              label="Weekly submissions"
              value={s.expectedSubmissions ? `${s.submissionRate}%` : "—"}
              note={s.expectedSubmissions ? `${s.receivedSubmissions} of ${s.expectedSubmissions} received` : "No finished week in this period"}
            />
          </div>

          {s.records === 0 && (
            <Card>
              <CardContent className="py-8 text-center text-sm text-muted-foreground">
                No attendance was recorded for {scopeLabel.toLowerCase() === "all centres" ? "any centre" : scopeLabel} in this period.
              </CardContent>
            </Card>
          )}

          {/* Charts */}
          <div className="grid gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader>
                <CardTitle className="text-base">Weekly Attendance</CardTitle>
                <CardDescription>Men, women and children each week (Monday to Sunday)</CardDescription>
              </CardHeader>
              <CardContent>
                {weekly.length === 0 ? (
                  <p className="py-12 text-center text-sm text-muted-foreground">No weeks in this period.</p>
                ) : (
                  <ChartContainer config={attendanceConfig} className="h-64 w-full">
                    <LineChart data={weekly} margin={{ left: 0, right: 12, top: 8 }}>
                      <CartesianGrid vertical={false} />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} />
                      <YAxis tickLine={false} axisLine={false} width={36} allowDecimals={false} />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <ChartLegend content={<ChartLegendContent />} />
                      <Line type="monotone" dataKey="total" stroke="var(--color-total)" strokeWidth={2.5} dot={weekly.length < 20} />
                      <Line type="monotone" dataKey="men" stroke="var(--color-men)" strokeWidth={2} dot={false} />
                      <Line type="monotone" dataKey="women" stroke="var(--color-women)" strokeWidth={2} dot={false} />
                      <Line type="monotone" dataKey="children" stroke="var(--color-children)" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ChartContainer>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Attendance Composition</CardTitle>
                <CardDescription>Share of men, women and children</CardDescription>
              </CardHeader>
              <CardContent>
                {s.totalAttendance === 0 ? (
                  <p className="py-12 text-center text-sm text-muted-foreground">Nothing recorded yet.</p>
                ) : (
                  <>
                    <ChartContainer config={attendanceConfig} className="mx-auto aspect-square h-48">
                      <PieChart>
                        <ChartTooltip content={<ChartTooltipContent nameKey="key" hideLabel />} />
                        <Pie data={composition} dataKey="value" nameKey="key" innerRadius={50} outerRadius={80} strokeWidth={2}>
                          {composition.map((part) => (
                            <Cell key={part.key} fill={part.fill} />
                          ))}
                        </Pie>
                      </PieChart>
                    </ChartContainer>
                    <div className="mt-2 grid grid-cols-3 gap-2 text-center text-sm">
                      {composition.map((part) => (
                        <div key={part.key}>
                          <div className="mx-auto mb-1 h-1.5 w-8 rounded-full" style={{ background: `var(--chart-${part.key === "men" ? 1 : part.key === "women" ? 2 : 3})` }} />
                          <p className="font-medium tabular-nums">{percent(part.value, s.totalAttendance)}</p>
                          <p className="text-xs text-muted-foreground">{part.label}</p>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Attendance by Centre</CardTitle>
                <CardDescription>Total attendance by centre in this period</CardDescription>
              </CardHeader>
              <CardContent>
                {centreBars.length === 0 ? (
                  <p className="py-12 text-center text-sm text-muted-foreground">No centres to compare.</p>
                ) : (
                  <ChartContainer config={centreConfig} className="w-full" style={{ height: Math.max(180, centreBars.length * 26 + 30) }}>
                    <BarChart data={centreBars} layout="vertical" margin={{ left: 8, right: 24 }}>
                      <CartesianGrid horizontal={false} />
                      <XAxis type="number" tickLine={false} axisLine={false} allowDecimals={false} />
                      <YAxis
                        type="category"
                        dataKey="centerName"
                        tickLine={false}
                        axisLine={false}
                        width={150}
                        tickFormatter={(v: string) => (v.length > 22 ? `${v.slice(0, 21)}…` : v)}
                      />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <Bar dataKey="totalAttendance" fill="var(--color-totalAttendance)" radius={4} />
                    </BarChart>
                  </ChartContainer>
                )}
              </CardContent>
            </Card>

            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">New Converts {useMonths ? "by Month" : "by Week"}</CardTitle>
                  <CardDescription>{formatNumber(s.newConverts)} in this period</CardDescription>
                </CardHeader>
                <CardContent>
                  <ChartContainer config={convertsConfig} className="h-44 w-full">
                    <BarChart data={convertSeries}>
                      <CartesianGrid vertical={false} />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={12} />
                      <YAxis tickLine={false} axisLine={false} width={30} allowDecimals={false} />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <Bar dataKey="newConverts" fill="var(--color-newConverts)" radius={4} />
                    </BarChart>
                  </ChartContainer>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Weekly Submissions</CardTitle>
                  <CardDescription>Centres that submitted vs. missed each week</CardDescription>
                </CardHeader>
                <CardContent>
                  <ChartContainer config={submissionConfig} className="h-44 w-full">
                    <BarChart data={weekly}>
                      <CartesianGrid vertical={false} />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={12} />
                      <YAxis tickLine={false} axisLine={false} width={30} allowDecimals={false} />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <ChartLegend content={<ChartLegendContent />} />
                      <Bar dataKey="centersSubmitted" stackId="s" fill="var(--color-centersSubmitted)" />
                      <Bar dataKey="missing" stackId="s" fill="var(--color-missing)" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ChartContainer>
                </CardContent>
              </Card>
            </div>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <AlertTriangle className="h-4 w-4 text-amber-600" /> Missed Submissions &amp; Declining Centres
              </CardTitle>
            </CardHeader>
            <CardContent>
              {attention.length === 0 ? (
                <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                  <ShieldCheck className="h-4 w-4 text-green-600" />
                  Every centre is up to date for this period.
                </div>
              ) : (
                <div className="rounded-lg border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Centre</TableHead>
                        <TableHead>Officer</TableHead>
                        <TableHead>Weeks submitted</TableHead>
                        <TableHead>Reason</TableHead>
                        <TableHead className="w-12" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {attentionPaging.pageItems.map((c) => (
                        <TableRow key={c.centerId}>
                          <TableCell className="font-medium">{c.centerName}</TableCell>
                          <TableCell>{c.officerName ?? <span className="text-muted-foreground">Not linked</span>}</TableCell>
                          <TableCell className="tabular-nums">
                            {c.weeksExpected ? `${c.weeksSubmitted} of ${c.weeksExpected}` : "—"}
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              {c.submissionStatus === "None" && <Badge className={TONE_CLASS.bad}>No submissions</Badge>}
                              {c.submissionStatus === "Missing" && (
                                <Badge className={TONE_CLASS.warn}>Missed {c.weeksExpected - c.weeksSubmitted} week{c.weeksExpected - c.weeksSubmitted === 1 ? "" : "s"}</Badge>
                              )}
                              {c.isDeclining && <Badge className={TONE_CLASS.bad}>Attendance down {Math.abs(c.trendPercent ?? 0)}%</Badge>}
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button variant="ghost" size="icon-sm" onClick={() => setHistoryFor(c)} aria-label={`Attendance history for ${c.centerName}`} title="Attendance history">
                              <History className="h-3.5 w-3.5" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <TablePagination
                    total={attention.length}
                    page={attentionPaging.page}
                    pageSize={attentionPaging.pageSize}
                    totalPages={attentionPaging.totalPages}
                    onPageChange={attentionPaging.changePage}
                    onPageSizeChange={attentionPaging.changePageSize}
                  />
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Centre performance table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Centre Performance</CardTitle>
          <CardDescription>{label} · click a column to sort</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 p-0">
          <div className="flex flex-col gap-2 px-4 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                className="pl-8"
                placeholder="Search centre, area or officer"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                aria-label="Search centres"
              />
            </div>
            <select className={`${selectClass} sm:w-48`} value={officerFilter} onChange={(e) => setOfficerFilter(e.target.value)} aria-label="Filter by officer">
              <option value="">All officers</option>
              <option value={NO_OFFICER}>No officer</option>
              {officerOptions.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            <select className={`${selectClass} sm:w-48`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by submission status">
              <option value="all">Any submission status</option>
              <option value="complete">Up to date</option>
              <option value="missing">Missed weeks</option>
              <option value="none">No submissions</option>
              <option value="declining">Declining attendance</option>
            </select>
          </div>

          {table.error ? (
            <p className="px-4 pb-6 text-sm text-destructive">{table.error}</p>
          ) : !table.page ? (
            <div className="px-4 pb-6">
              <Skeleton className="h-48 w-full" />
            </div>
          ) : (
            <div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <SortHead label="Centre" column="name" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                      <SortHead label="Assigned officer" column="officer" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                      <SortHead label="Men" column="men" sortBy={sortBy} sortDir={sortDir} onSort={onSort} right />
                      <SortHead label="Women" column="women" sortBy={sortBy} sortDir={sortDir} onSort={onSort} right />
                      <SortHead label="Children" column="children" sortBy={sortBy} sortDir={sortDir} onSort={onSort} right />
                      <SortHead label="Total" column="total" sortBy={sortBy} sortDir={sortDir} onSort={onSort} right />
                      <SortHead label="New converts" column="converts" sortBy={sortBy} sortDir={sortDir} onSort={onSort} right />
                      <SortHead label="Submissions" column="submitted" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                      <SortHead label="Trend" column="trend" sortBy={sortBy} sortDir={sortDir} onSort={onSort} right />
                      <TableHead className="w-12" />
                    </TableRow>
                  </TableHeader>
                  <TableBody className={table.loading ? "opacity-60 transition-opacity" : undefined}>
                    {table.page.data.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={10} className="py-10 text-center text-muted-foreground">
                          No centres match these filters.
                        </TableCell>
                      </TableRow>
                    )}
                    {table.page.data.map((row) => (
                      <TableRow key={row.centerId}>
                        <TableCell>
                          <p className="font-medium">{row.centerName}</p>
                          {row.area && <p className="text-xs text-muted-foreground">{row.area}</p>}
                        </TableCell>
                        <TableCell>{row.officerName ?? <span className="text-muted-foreground">Not assigned</span>}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatNumber(row.men)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatNumber(row.women)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatNumber(row.children)}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">{formatNumber(row.totalAttendance)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatNumber(row.newConverts)}</TableCell>
                        <TableCell>
                          <SubmissionBadge row={row} />
                        </TableCell>
                        <TableCell className="text-right">
                          <Trend value={row.trendPercent} declining={row.isDeclining} />
                        </TableCell>
                        <TableCell className="text-right">
                          <Button variant="ghost" size="icon-sm" onClick={() => setHistoryFor(row)} aria-label={`Attendance history for ${row.centerName}`} title="Attendance history">
                            <History className="h-3.5 w-3.5" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <TablePagination
                total={table.page.totalCount}
                page={table.page.pageNumber}
                pageSize={pageSize}
                totalPages={table.page.totalPages}
                onPageChange={setPageNumber}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setPageNumber(1);
                }}
              />
            </div>
          )}
        </CardContent>
      </Card>

      <CentreHistoryDialog
        centre={historyFor ? { id: historyFor.centerId, name: historyFor.centerName, officerName: historyFor.officerName } : null}
        period={range}
        periodLabel={label}
        onClose={() => setHistoryFor(null)}
      />
    </div>
  );
}
