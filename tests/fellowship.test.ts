import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkFigures,
  figuresTotal,
  periodLabel,
  periodRange,
  shiftAnchor,
  toQuery,
  weekStart,
  isoDate,
} from "../src/lib/fellowship.ts";
import { buildWorkbook, columnName, crc32, excelDate } from "../src/lib/xlsx.ts";

test("weeks run Monday to Sunday", () => {
  // Sunday 20 Dec 2026 belongs to the week that started Monday 14 Dec.
  assert.equal(isoDate(weekStart(new Date(2026, 11, 20))), "2026-12-14");
  assert.equal(isoDate(weekStart(new Date(2026, 11, 14))), "2026-12-14");
  assert.deepEqual(periodRange("week", new Date(2026, 11, 17)), { from: "2026-12-14", to: "2026-12-20" });
});

test("month and year periods cover whole calendar ranges", () => {
  assert.deepEqual(periodRange("month", new Date(2026, 1, 10)), { from: "2026-02-01", to: "2026-02-28" });
  assert.deepEqual(periodRange("year", new Date(2026, 5, 1)), { from: "2026-01-01", to: "2026-12-31" });
  assert.equal(isoDate(shiftAnchor("month", new Date(2026, 0, 31), 1)), "2026-02-01");
  assert.equal(isoDate(shiftAnchor("week", new Date(2026, 11, 17), -1)), "2026-12-10");
  assert.equal(periodLabel("month", { from: "2026-12-01", to: "2026-12-31" }), "December 2026");
});

test("attendance figures must be whole numbers of 0 or more", () => {
  assert.deepEqual(checkFigures({ men: "3", women: "0", children: "12", newConverts: "1" }), {});
  const errors = checkFigures({ men: "-1", women: "2.5", children: "", newConverts: "x" });
  assert.ok(errors.men && errors.women && errors.children && errors.newConverts);
  assert.equal(figuresTotal({ men: "3", women: "4", children: "5", newConverts: "2" }), 12);
});

test("query strings leave out empty filters", () => {
  assert.equal(toQuery({ from: "2026-12-01", centerId: null, search: "", pageNumber: 2 }), "?from=2026-12-01&pageNumber=2");
  assert.equal(toQuery({}), "");
});

test("xlsx helpers", () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  assert.deepEqual([0, 25, 26, 701, 702].map(columnName), ["A", "Z", "AA", "ZZ", "AAA"]);
  assert.equal(excelDate(new Date(2000, 0, 1)), 36526);
});

test("workbook is a zip with one worksheet per sheet", () => {
  const bytes = buildWorkbook([
    { name: "Summary", rows: [{ cells: ["A", 1] }] },
    { name: "Records", headerRow: 1, rows: [{ cells: ["Centre", "Men"], style: "header" }, { cells: ["X", 3] }] },
  ]);
  const text = new TextDecoder("latin1").decode(bytes);
  assert.equal(text.slice(0, 2), "PK");
  for (const part of ["[Content_Types].xml", "xl/workbook.xml", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]) {
    assert.ok(text.includes(part), part);
  }
  assert.ok(text.includes('<autoFilter ref="A1:B2"/>'));
});
