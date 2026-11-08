/** Date helpers for services and attendance, so both lists are ordered and labelled the same way. */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Reads the calendar date of "2026-11-02" or "2026-11-02T00:00:00Z" without shifting time zones. */
function parts(dateStr: string | null | undefined): { y: number; m: number; d: number } | null {
  const [y, m, d] = (dateStr ?? "").slice(0, 10).split("-").map(Number);
  return y && m && d ? { y, m, d } : null;
}

/** "Sunday" */
export function weekdayOf(dateStr: string): string {
  const p = parts(dateStr);
  return p ? DAYS[new Date(p.y, p.m - 1, p.d).getDay()] : "";
}

/** "2 Nov 2026" */
export function shortDate(dateStr: string): string {
  const p = parts(dateStr);
  return p ? `${p.d} ${MONTHS[p.m - 1].slice(0, 3)} ${p.y}` : (dateStr ?? "").slice(0, 10);
}

/** "November 2026": used as the heading over each month's rows. */
export function monthLabel(dateStr: string): string {
  const p = parts(dateStr);
  return p ? `${MONTHS[p.m - 1]} ${p.y}` : "No date";
}

/**
 * Newest first. On the same day, services keep their usual order
 * (Sunday Service, Bible Study, Rodah, Special).
 */
export function compareServiceDates(a: { date: string; serviceType?: number }, b: { date: string; serviceType?: number }): number {
  const byDate = (b.date ?? "").slice(0, 10).localeCompare((a.date ?? "").slice(0, 10));
  return byDate !== 0 ? byDate : (a.serviceType ?? 0) - (b.serviceType ?? 0);
}

/** True when this row starts a new month compared with the row before it (so a heading goes above it). */
export function startsNewMonth(list: { date: string }[], index: number): boolean {
  return index === 0 || monthLabel(list[index].date) !== monthLabel(list[index - 1].date);
}
