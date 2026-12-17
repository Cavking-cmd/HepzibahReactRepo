/**
 * A small, dependency-free writer for real Excel workbooks (.xlsx / Office Open XML).
 * Supports several worksheets, column widths, a frozen header, auto-filter, merged title cells,
 * bold/filled header and total rows, number/date/percent formats and SUM formulas (with cached
 * values so every viewer shows the result).
 */

export type CellFormat = "text" | "int" | "decimal" | "percent" | "date";
export type RowStyle = "normal" | "title" | "subtitle" | "header" | "total" | "note" | "section";

export interface FormulaCell {
  /** Formula without the leading "=", e.g. "SUM(B4:B10)". */
  formula: string;
  /** Cached result, shown until the workbook recalculates. */
  value: number;
}

export type CellValue = string | number | Date | FormulaCell | null | undefined;

export interface SheetRow {
  cells: CellValue[];
  style?: RowStyle;
  /** Merge the first cell across this many columns (titles). */
  mergeAcross?: number;
  /** Number formats for this row only (override the sheet's column formats). */
  formats?: (CellFormat | undefined)[];
}

export interface SheetSpec {
  /** Up to 31 characters; invalid characters are replaced. */
  name: string;
  /** Column widths in characters. */
  widths?: number[];
  /** Number format per column (index matches cells). Numbers default to "int", dates to "date". */
  formats?: CellFormat[];
  rows: SheetRow[];
  /** 1-based row number of the table header: freezes the rows above and including it and adds a filter. */
  headerRow?: number;
  /** Last row of the filtered table (defaults to the last row). */
  filterLastRow?: number;
}

// ------------------------------------------------------------------ styles

const FONTS = [
  '<font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/></font>', // 0 normal
  '<font><b/><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/></font>', // 1 bold
  '<font><b/><sz val="15"/><color rgb="FF1F3864"/><name val="Calibri"/><family val="2"/></font>', // 2 title
  '<font><sz val="10"/><color rgb="FF595959"/><name val="Calibri"/><family val="2"/></font>', // 3 subtitle
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>', // 4 header
  '<font><i/><sz val="10"/><color rgb="FF7F7F7F"/><name val="Calibri"/><family val="2"/></font>', // 5 note
  '<font><b/><sz val="12"/><color rgb="FF1F3864"/><name val="Calibri"/><family val="2"/></font>', // 6 section
];

const FILLS = [
  '<fill><patternFill patternType="none"/></fill>',
  '<fill><patternFill patternType="gray125"/></fill>',
  '<fill><patternFill patternType="solid"><fgColor rgb="FF2F5597"/><bgColor indexed="64"/></patternFill></fill>', // 2 header
  '<fill><patternFill patternType="solid"><fgColor rgb="FFE7ECF5"/><bgColor indexed="64"/></patternFill></fill>', // 3 total
];

const BORDERS = [
  "<border><left/><right/><top/><bottom/><diagonal/></border>",
  '<border><left/><right/><top/><bottom style="thin"><color rgb="FFBFBFBF"/></bottom><diagonal/></border>', // 1 row line
  '<border><left/><right/><top style="thin"><color rgb="FF2F5597"/></top><bottom style="double"><color rgb="FF2F5597"/></bottom><diagonal/></border>', // 2 total
];

/** Built-in 3 = "#,##0"; custom ids from 164. */
const NUMFMT_ID: Record<CellFormat, number> = { text: 49, int: 3, decimal: 165, percent: 166, date: 164 };
const CUSTOM_NUMFMTS =
  '<numFmts count="3"><numFmt numFmtId="164" formatCode="d mmm yyyy"/><numFmt numFmtId="165" formatCode="#,##0.0"/><numFmt numFmtId="166" formatCode="0.0%"/></numFmts>';

const ROW_LOOK: Record<RowStyle, { font: number; fill: number; border: number }> = {
  normal: { font: 0, fill: 0, border: 1 },
  title: { font: 2, fill: 0, border: 0 },
  subtitle: { font: 3, fill: 0, border: 0 },
  header: { font: 4, fill: 2, border: 0 },
  total: { font: 1, fill: 3, border: 2 },
  note: { font: 5, fill: 0, border: 0 },
  section: { font: 6, fill: 0, border: 0 },
};

class StyleTable {
  private readonly xfs: string[] = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  private readonly index = new Map<string, number>();

  get(style: RowStyle, format: CellFormat): number {
    const look = ROW_LOOK[style];
    const numFmt = NUMFMT_ID[format];
    const key = `${look.font}|${look.fill}|${look.border}|${numFmt}`;
    const found = this.index.get(key);
    if (found !== undefined) return found;
    const wrap = style === "header" ? '<alignment vertical="center" wrapText="1"/>' : "";
    const xf =
      `<xf numFmtId="${numFmt}" fontId="${look.font}" fillId="${look.fill}" borderId="${look.border}" xfId="0"` +
      ` applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"${wrap ? ' applyAlignment="1">' + wrap + "</xf>" : "/>"}`;
    this.xfs.push(xf);
    const id = this.xfs.length - 1;
    this.index.set(key, id);
    return id;
  }

  xml(): string {
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      CUSTOM_NUMFMTS +
      `<fonts count="${FONTS.length}">${FONTS.join("")}</fonts>` +
      `<fills count="${FILLS.length}">${FILLS.join("")}</fills>` +
      `<borders count="${BORDERS.length}">${BORDERS.join("")}</borders>` +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${this.xfs.length}">${this.xfs.join("")}</cellXfs>` +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      "</styleSheet>"
    );
  }
}

// ------------------------------------------------------------------ cells

export function columnName(index: number): string {
  let n = index + 1;
  let name = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

function escapeXml(value: string): string {
  // Characters XML 1.0 does not allow are dropped.
  // eslint-disable-next-line no-control-regex
  const clean = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");
  return clean.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Excel serial date for the calendar day (no time zone shift). */
export function excelDate(date: Date): number {
  const utc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((utc - Date.UTC(1899, 11, 30)) / 86400000);
}

function isFormula(value: CellValue): value is FormulaCell {
  return typeof value === "object" && value !== null && !(value instanceof Date) && "formula" in value;
}

function cellXml(ref: string, value: CellValue, style: RowStyle, format: CellFormat | undefined, styles: StyleTable): string {
  if (value === null || value === undefined || value === "") {
    // Empty cells in header/total rows still carry the fill and border.
    return style === "normal" || style === "title" || style === "subtitle" || style === "note" || style === "section"
      ? ""
      : `<c r="${ref}" s="${styles.get(style, "text")}"/>`;
  }
  if (value instanceof Date) {
    return `<c r="${ref}" s="${styles.get(style, "date")}"><v>${excelDate(value)}</v></c>`;
  }
  if (isFormula(value)) {
    const fmt = format && format !== "text" && format !== "date" ? format : "int";
    return `<c r="${ref}" s="${styles.get(style, fmt)}"><f>${escapeXml(value.formula)}</f><v>${value.value}</v></c>`;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "";
    const fmt = format && format !== "text" && format !== "date" ? format : Number.isInteger(value) ? "int" : "decimal";
    return `<c r="${ref}" s="${styles.get(style, fmt)}"><v>${value}</v></c>`;
  }
  return `<c r="${ref}" t="inlineStr" s="${styles.get(style, "text")}"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

function safeSheetName(name: string, used: Set<string>): string {
  let base = name.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || "Sheet";
  let candidate = base;
  for (let n = 2; used.has(candidate.toLowerCase()); n++) {
    const suffix = ` (${n})`;
    candidate = base.slice(0, 31 - suffix.length) + suffix;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function sheetXml(sheet: SheetSpec, styles: StyleTable): { xml: string; filterRef: string | null } {
  const columnCount = Math.max(1, ...sheet.rows.map((r) => r.cells.length), sheet.widths?.length ?? 0);
  const merges: string[] = [];
  const rowsXml = sheet.rows
    .map((row, rowIndex) => {
      const r = rowIndex + 1;
      const style = row.style ?? "normal";
      const cells = row.cells
        .map((value, col) => cellXml(`${columnName(col)}${r}`, value, style, row.formats?.[col] ?? sheet.formats?.[col], styles))
        .join("");
      if (row.mergeAcross && row.mergeAcross > 1) {
        merges.push(`A${r}:${columnName(row.mergeAcross - 1)}${r}`);
      }
      const height = style === "title" ? ' ht="24" customHeight="1"' : style === "header" ? ' ht="20" customHeight="1"' : "";
      return `<row r="${r}"${height}>${cells}</row>`;
    })
    .join("");

  const lastRow = Math.max(1, sheet.rows.length);
  const lastCol = columnName(columnCount - 1);
  const header = sheet.headerRow;
  const filterRef =
    header && header <= lastRow ? `A${header}:${lastCol}${Math.max(header, sheet.filterLastRow ?? lastRow)}` : null;

  const pane = header
    ? `<pane ySplit="${header}" topLeftCell="A${header + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${header + 1}" sqref="A${header + 1}"/>`
    : "";
  const cols = sheet.widths?.length
    ? `<cols>${sheet.widths
        .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.max(4, Math.min(80, w))}" customWidth="1"/>`)
        .join("")}</cols>`
    : "";

  const xml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<dimension ref="A1:${lastCol}${lastRow}"/>` +
    `<sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews>` +
    '<sheetFormatPr defaultRowHeight="15"/>' +
    cols +
    `<sheetData>${rowsXml}</sheetData>` +
    (filterRef ? `<autoFilter ref="${filterRef}"/>` : "") +
    (merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : "") +
    '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>' +
    '<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>' +
    "</worksheet>";
  return { xml, filterRef };
}

// ------------------------------------------------------------------ zip (stored, no compression)

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function zip(files: { name: string; data: Uint8Array }[]): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  // 1 Jan 2026 00:00 in DOS format; dates inside the zip are not shown anywhere.
  const dosTime = 0;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  for (const file of files) {
    const name = encoder.encode(file.name);
    const crc = crc32(file.data);
    const size = file.data.length;

    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 names
    lv.setUint16(8, 0, true); // stored
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);
    chunks.push(local, file.data);

    const entry = new Uint8Array(46 + name.length);
    const cv = new DataView(entry.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    entry.set(name, 46);
    central.push(entry);

    offset += local.length + size;
  }

  const centralSize = central.reduce((sum, c) => sum + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const all = [...chunks, ...central, end];
  const total = all.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(new ArrayBuffer(total));
  let cursor = 0;
  for (const part of all) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out;
}

// ------------------------------------------------------------------ workbook

export interface WorkbookOptions {
  title?: string;
  author?: string;
}

/** Builds the .xlsx file bytes. */
export function buildWorkbook(sheets: SheetSpec[], options: WorkbookOptions = {}): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const styles = new StyleTable();
  const used = new Set<string>();
  const names = sheets.map((s) => safeSheetName(s.name, used));
  const built = sheets.map((s) => sheetXml(s, styles));

  const definedNames = built
    .map((b, i) =>
      b.filterRef
        ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${names[i].replace(/'/g, "''")}'!${b.filterRef
            .split(":")
            .map((ref) => ref.replace(/([A-Z]+)(\d+)/, "$$$1$$$2"))
            .join(":")}</definedName>`
        : "",
    )
    .join("");

  const workbook =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<bookViews><workbookView activeTab="0"/></bookViews>' +
    `<sheets>${names.map((n, i) => `<sheet name="${escapeXml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>` +
    (definedNames ? `<definedNames>${definedNames}</definedNames>` : "") +
    '<calcPr calcId="191029" fullCalcOnLoad="1"/>' +
    "</workbook>";

  const workbookRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    names
      .map(
        (_, i) =>
          `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
      )
      .join("") +
    `<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    "</Relationships>";

  const now = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const core =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${escapeXml(options.title ?? "Report")}</dc:title>` +
    `<dc:creator>${escapeXml(options.author ?? "Church Portal")}</dc:creator>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created>` +
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>` +
    "</cp:coreProperties>";

  const app =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Church Portal</Application></Properties>';

  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    names
      .map(
        (_, i) =>
          `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
      )
      .join("") +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
    "</Types>";

  const rootRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
    "</Relationships>";

  const files = [
    { name: "[Content_Types].xml", data: encoder.encode(contentTypes) },
    { name: "_rels/.rels", data: encoder.encode(rootRels) },
    { name: "docProps/core.xml", data: encoder.encode(core) },
    { name: "docProps/app.xml", data: encoder.encode(app) },
    { name: "xl/workbook.xml", data: encoder.encode(workbook) },
    { name: "xl/_rels/workbook.xml.rels", data: encoder.encode(workbookRels) },
    ...built.map((b, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: encoder.encode(b.xml) })),
    // Styles last: the table fills up while the sheets are written.
    { name: "xl/styles.xml", data: encoder.encode(styles.xml()) },
  ];

  return zip(files);
}

/** Builds the workbook and starts the download in the browser. */
export function downloadWorkbook(fileName: string, sheets: SheetSpec[], options: WorkbookOptions = {}): void {
  const bytes = buildWorkbook(sheets, options);
  const url = URL.createObjectURL(
    new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName.endsWith(".xlsx") ? fileName : `${fileName}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
