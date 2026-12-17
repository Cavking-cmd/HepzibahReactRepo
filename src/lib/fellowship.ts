/**
 * House Fellowship helpers shared by the officer and admin pages: reporting periods, query strings,
 * labels and input checks. Kept free of React so they can be unit-tested.
 */

export type PeriodKind = "week" | "month" | "year" | "custom";

export interface DateRange {
  /** Inclusive, YYYY-MM-DD. */
  from: string;
  /** Inclusive, YYYY-MM-DD. */
  to: string;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** A local calendar date as YYYY-MM-DD. */
export function isoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Parses YYYY-MM-DD (or the start of an ISO timestamp) as a local calendar date. */
export function parseIsoDate(value: string): Date {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/** Monday of the week containing the date (weeks run Monday to Sunday). */
export function weekStart(date: Date): Date {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const offset = (day.getDay() + 6) % 7;
  day.setDate(day.getDate() - offset);
  return day;
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

/** The week, month or year that contains the anchor date. */
export function periodRange(kind: Exclude<PeriodKind, "custom">, anchor: Date): DateRange {
  if (kind === "week") {
    const start = weekStart(anchor);
    return { from: isoDate(start), to: isoDate(addDays(start, 6)) };
  }
  if (kind === "month") {
    const start = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const end = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
    return { from: isoDate(start), to: isoDate(end) };
  }
  return { from: `${anchor.getFullYear()}-01-01`, to: `${anchor.getFullYear()}-12-31` };
}

/** The anchor moved one period back (-1) or forward (+1). */
export function shiftAnchor(kind: Exclude<PeriodKind, "custom">, anchor: Date, delta: number): Date {
  if (kind === "week") return addDays(anchor, 7 * delta);
  if (kind === "month") return new Date(anchor.getFullYear(), anchor.getMonth() + delta, 1);
  return new Date(anchor.getFullYear() + delta, 0, 1);
}

/** Human label for a period, e.g. "Week of 14 Dec 2026", "December 2026", "2026". */
export function periodLabel(kind: PeriodKind, range: DateRange): string {
  const from = parseIsoDate(range.from);
  if (kind === "week") return `Week of ${formatDay(range.from)}`;
  if (kind === "month") return `${LONG_MONTHS[from.getMonth()]} ${from.getFullYear()}`;
  if (kind === "year") return String(from.getFullYear());
  return `${formatDay(range.from)} – ${formatDay(range.to)}`;
}

/** "14 Dec 2026". */
export function formatDay(value: string | null | undefined): string {
  if (!value) return "—";
  const date = parseIsoDate(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/** "Sun 14 Dec 2026". */
export function formatDayWithWeekday(value: string | null | undefined): string {
  if (!value) return "—";
  const date = parseIsoDate(value);
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][date.getDay()];
  return `${weekday} ${formatDay(value)}`;
}

/** Short chart label for a week, e.g. "14 Dec". */
export function weekLabel(value: string): string {
  const date = parseIsoDate(value);
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

/** Short chart label for a month, e.g. "Dec 26". */
export function monthLabel(value: string): string {
  const date = parseIsoDate(value);
  return `${MONTHS[date.getMonth()]} ${String(date.getFullYear()).slice(2)}`;
}

/** Query string from a params object; empty values are left out. */
export function toQuery(params: Record<string, string | number | boolean | null | undefined>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  }
  return parts.length ? `?${parts.join("&")}` : "";
}

/**
 * Checks one attendance figure typed by a person. Returns an error message, or null when it is a
 * whole number of 0 or more.
 */
export function checkCount(label: string, value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === "") return `${label} is required (enter 0 if none).`;
  if (!/^\d+$/.test(trimmed)) return `${label} must be a whole number of 0 or more.`;
  if (Number(trimmed) > 10000) return `${label} looks too large.`;
  return null;
}

export interface AttendanceFigures {
  men: string;
  women: string;
  children: string;
  newConverts: string;
}

/** Field errors for the attendance form; empty when everything is valid. */
export function checkFigures(figures: AttendanceFigures): Partial<Record<keyof AttendanceFigures, string>> {
  const errors: Partial<Record<keyof AttendanceFigures, string>> = {};
  const men = checkCount("Men", figures.men);
  const women = checkCount("Women", figures.women);
  const children = checkCount("Children", figures.children);
  const converts = checkCount("New converts", figures.newConverts);
  if (men) errors.men = men;
  if (women) errors.women = women;
  if (children) errors.children = children;
  if (converts) errors.newConverts = converts;
  return errors;
}

/** Men + women + children (new converts are counted among them, not added). */
export function figuresTotal(figures: AttendanceFigures): number {
  return [figures.men, figures.women, figures.children]
    .map((v) => (/^\d+$/.test(v.trim()) ? Number(v) : 0))
    .reduce((a, b) => a + b, 0);
}

export const SUBMISSION_LABELS: Record<string, { label: string; tone: "good" | "warn" | "bad" | "muted" }> = {
  Complete: { label: "Up to date", tone: "good" },
  Missing: { label: "Missed weeks", tone: "warn" },
  None: { label: "No submissions", tone: "bad" },
  NotDue: { label: "Not due yet", tone: "muted" },
  NotExpected: { label: "Switched off", tone: "muted" },
};

export function submissionLabel(status: string): { label: string; tone: "good" | "warn" | "bad" | "muted" } {
  return SUBMISSION_LABELS[status] ?? { label: status, tone: "muted" };
}

export function formatNumber(value: number): string {
  return value.toLocaleString("en-CA");
}

export function percent(part: number, whole: number): string {
  if (!whole) return "0%";
  return `${Math.round((part / whole) * 100)}%`;
}
