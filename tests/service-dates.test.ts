import assert from "node:assert/strict";
import test from "node:test";

import { compareServiceDates, monthLabel, shortDate, startsNewMonth, weekdayOf } from "../src/lib/service-dates.ts";

test("orders newest first, then by service type on the same day", () => {
  const list = [
    { date: "2026-10-05", serviceType: 0 },
    { date: "2026-11-02T00:00:00Z", serviceType: 3 },
    { date: "2026-11-02", serviceType: 0 },
    { date: "2026-10-29", serviceType: 1 },
  ].sort(compareServiceDates);
  assert.deepEqual(list.map((s) => `${s.date.slice(0, 10)}/${s.serviceType}`), ["2026-11-02/0", "2026-11-02/3", "2026-10-29/1", "2026-10-05/0"]);
});

test("labels days and months without time zone shifts", () => {
  assert.equal(weekdayOf("2026-11-01T00:00:00Z"), "Sunday");
  assert.equal(shortDate("2026-11-01"), "1 Nov 2026");
  assert.equal(monthLabel("2026-11-01"), "November 2026");
});

test("marks where each month starts", () => {
  const list = [{ date: "2026-11-08" }, { date: "2026-11-01" }, { date: "2026-10-25" }];
  assert.deepEqual(list.map((_, i) => startsNewMonth(list, i)), [true, false, true]);
});
