/**
 * Multi-section PDF reports: a heading page, summary figures, vector charts (bars, lines, shares)
 * and tables that continue across pages, with page numbers on every page. Built on the small PDF
 * writer in pdf.ts, so no extra library is needed.
 */
import {
  assemble,
  decodeJpegDataUrl,
  escapePdf,
  fitText,
  jpegDimensions,
  measure,
  sanitize,
  triggerPdfDownload,
  type PdfObject,
} from "@/lib/pdf";

export type Rgb = [number, number, number];

export interface ChartSeries {
  name: string;
  values: number[];
  color: Rgb;
}

export type ReportBlock =
  | { kind: "heading"; text: string }
  | { kind: "text"; text: string; muted?: boolean }
  | { kind: "stats"; items: { label: string; value: string; note?: string }[]; columns?: number }
  | { kind: "bars"; title: string; labels: string[]; series: ChartSeries[]; stacked?: boolean; height?: number }
  | { kind: "lines"; title: string; labels: string[]; series: ChartSeries[]; height?: number }
  | { kind: "hbars"; title: string; labels: string[]; values: number[]; color: Rgb; valueSuffix?: string; maxRows?: number }
  | { kind: "share"; title: string; parts: { label: string; value: number; color: Rgb }[] }
  | { kind: "image"; caption: string; dataUrl: string; maxHeight?: number }
  | {
      kind: "table";
      title?: string;
      headers: string[];
      rows: string[][];
      widths?: number[];
      align?: ("left" | "right")[];
      /** Render the last row in bold with a top rule (totals). */
      totalRow?: boolean;
      emptyText?: string;
    }
  | { kind: "pageBreak" };

export interface ReportPdfOptions {
  organisation: string;
  title: string;
  subtitle?: string;
  /** Lines under the title, e.g. "Period: ...", "Generated: ...". */
  meta?: string[];
  blocks: ReportBlock[];
  landscape?: boolean;
  footerNote?: string;
}

export const PALETTE = {
  ink: [0.12, 0.14, 0.2] as Rgb,
  muted: [0.42, 0.45, 0.5] as Rgb,
  rule: [0.82, 0.84, 0.87] as Rgb,
  accent: [0.184, 0.333, 0.592] as Rgb,
  band: [0.95, 0.96, 0.98] as Rgb,
  men: [0.184, 0.333, 0.592] as Rgb,
  women: [0.776, 0.322, 0.494] as Rgb,
  children: [0.204, 0.596, 0.42] as Rgb,
  converts: [0.89, 0.553, 0.165] as Rgb,
  total: [0.36, 0.3, 0.62] as Rgb,
};

const rgb = (c: Rgb) => c.map((v) => v.toFixed(3)).join(" ");

interface Page {
  ops: string[];
  images: { name: string; id: number }[];
}

/** A rounded-up axis maximum and step, e.g. 87 -> 100 by 20. */
export function niceScale(max: number, ticks = 5): { max: number; step: number } {
  if (!Number.isFinite(max) || max <= 0) return { max: ticks, step: 1 };
  const raw = max / ticks;
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / magnitude;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  const step = nice * magnitude;
  return { max: Math.ceil(max / step) * step, step };
}

function compact(value: number): string {
  if (Math.abs(value) >= 1000) return `${Math.round(value / 100) / 10}k`;
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function wrap(text: string, width: number, size: number, bold: boolean): string[] {
  const words = sanitize(text).split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (measure(next, size, bold) <= width || !line) {
      line = next;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function buildReportPdf(options: ReportPdfOptions): Uint8Array<ArrayBuffer> {
  const landscape = options.landscape ?? false;
  const pageWidth = landscape ? 792 : 612;
  const pageHeight = landscape ? 612 : 792;
  const margin = 44;
  const contentWidth = pageWidth - margin * 2;
  const bottom = margin + 28;

  const objects: (PdfObject | string)[] = [];
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  let nextId = 5;

  const pages: Page[] = [];
  let page: Page = { ops: [], images: [] };
  let y = 0;

  const text = (x: number, yy: number, size: number, content: string, bold = false, color: Rgb = PALETTE.ink) => {
    page.ops.push(
      `BT /${bold ? "F2" : "F1"} ${size} Tf ${rgb(color)} rg 1 0 0 1 ${x.toFixed(2)} ${yy.toFixed(2)} Tm (${escapePdf(
        sanitize(content),
      )}) Tj ET`,
    );
  };
  const textRight = (xRight: number, yy: number, size: number, content: string, bold = false, color: Rgb = PALETTE.ink) =>
    text(xRight - measure(sanitize(content), size, bold), yy, size, content, bold, color);
  const textCenter = (xMid: number, yy: number, size: number, content: string, bold = false, color: Rgb = PALETTE.ink) =>
    text(xMid - measure(sanitize(content), size, bold) / 2, yy, size, content, bold, color);
  const rect = (x: number, yy: number, w: number, h: number, color: Rgb) =>
    page.ops.push(`${rgb(color)} rg ${x.toFixed(2)} ${yy.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  const line = (x1: number, y1: number, x2: number, y2: number, color: Rgb, width = 0.6) =>
    page.ops.push(`${rgb(color)} RG ${width} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);

  const newPage = (first: boolean) => {
    page = { ops: [], images: [] };
    pages.push(page);
    y = pageHeight - margin;
    if (first) {
      text(margin, y - 10, 9, options.organisation.toUpperCase(), true, PALETTE.accent);
      y -= 34;
      for (const titleLine of wrap(options.title, contentWidth, 20, true)) {
        text(margin, y, 20, titleLine, true);
        y -= 24;
      }
      if (options.subtitle) {
        text(margin, y, 11, options.subtitle, false, PALETTE.muted);
        y -= 16;
      }
      for (const meta of options.meta ?? []) {
        text(margin, y, 9, meta, false, PALETTE.muted);
        y -= 13;
      }
      y -= 4;
      line(margin, y, pageWidth - margin, y, PALETTE.accent, 1.2);
      y -= 20;
    } else {
      text(margin, y - 8, 8, `${options.organisation} - ${options.title}`, false, PALETTE.muted);
      y -= 16;
      line(margin, y, pageWidth - margin, y, PALETTE.rule);
      y -= 16;
    }
  };

  const ensure = (height: number) => {
    if (y - height < bottom) newPage(false);
  };

  newPage(true);

  const drawTitle = (title: string) => {
    text(margin, y - 11, 11, title, true);
    y -= 22;
  };

  for (const block of options.blocks) {
    switch (block.kind) {
      case "pageBreak": {
        newPage(false);
        break;
      }
      case "heading": {
        ensure(60);
        y -= 4;
        text(margin, y - 13, 13, block.text, true, PALETTE.accent);
        y -= 20;
        line(margin, y, margin + 40, y, PALETTE.accent, 1.5);
        y -= 14;
        break;
      }
      case "text": {
        const lines = wrap(block.text, contentWidth, 9.5, false);
        for (const l of lines) {
          ensure(14);
          text(margin, y - 9.5, 9.5, l, false, block.muted ? PALETTE.muted : PALETTE.ink);
          y -= 13.5;
        }
        y -= 6;
        break;
      }
      case "stats": {
        const columns = block.columns ?? (landscape ? 5 : 4);
        const gap = 8;
        const boxWidth = (contentWidth - gap * (columns - 1)) / columns;
        const boxHeight = 48;
        for (let i = 0; i < block.items.length; i += columns) {
          ensure(boxHeight + gap);
          block.items.slice(i, i + columns).forEach((item, j) => {
            const x = margin + j * (boxWidth + gap);
            rect(x, y - boxHeight, boxWidth, boxHeight, PALETTE.band);
            rect(x, y - boxHeight, 2.5, boxHeight, PALETTE.accent);
            text(x + 10, y - 15, 7.5, fitText(sanitize(item.label.toUpperCase()), boxWidth - 16, 7.5, true), true, PALETTE.muted);
            text(x + 10, y - 33, 15, fitText(sanitize(item.value), boxWidth - 16, 15, true), true);
            if (item.note) text(x + 10, y - 43, 7, fitText(sanitize(item.note), boxWidth - 16, 7, false), false, PALETTE.muted);
          });
          y -= boxHeight + gap;
        }
        y -= 8;
        break;
      }
      case "bars":
      case "lines": {
        const chartHeight = block.height ?? 170;
        ensure(chartHeight + 60);
        drawTitle(block.title);
        const legendY = y - 8;
        let lx = margin;
        for (const s of block.series) {
          rect(lx, legendY - 2, 8, 8, s.color);
          text(lx + 11, legendY - 1, 8, s.name, false, PALETTE.muted);
          lx += 22 + measure(sanitize(s.name), 8, false);
        }
        y -= 22;

        const axisWidth = 34;
        const plotX = margin + axisWidth;
        const plotWidth = contentWidth - axisWidth;
        const plotBottom = y - chartHeight;
        const count = Math.max(1, block.labels.length);
        const totals = block.labels.map((_, i) =>
          block.kind === "bars" && block.stacked
            ? block.series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0)
            : Math.max(0, ...block.series.map((s) => s.values[i] ?? 0)),
        );
        const scale = niceScale(Math.max(0, ...totals));
        const yOf = (value: number) => plotBottom + (value / scale.max) * chartHeight;

        for (let tick = 0; tick <= scale.max + 1e-9; tick += scale.step) {
          const ty = yOf(tick);
          line(plotX, ty, plotX + plotWidth, ty, tick === 0 ? PALETTE.muted : PALETTE.rule, tick === 0 ? 0.8 : 0.4);
          textRight(plotX - 5, ty - 2.5, 7, compact(tick), false, PALETTE.muted);
        }

        const slot = plotWidth / count;
        const labelEvery = Math.max(1, Math.ceil((count * 34) / plotWidth));
        block.labels.forEach((label, i) => {
          if (i % labelEvery === 0) {
            textCenter(plotX + slot * (i + 0.5), plotBottom - 11, 7, fitText(sanitize(label), slot * labelEvery - 2, 7, false), false, PALETTE.muted);
          }
        });

        if (block.kind === "bars") {
          const groups = block.stacked ? 1 : block.series.length;
          const barWidth = Math.max(1.5, Math.min(26, (slot * 0.72) / groups));
          block.labels.forEach((_, i) => {
            const groupWidth = barWidth * groups;
            let x = plotX + slot * (i + 0.5) - groupWidth / 2;
            let base = 0;
            block.series.forEach((s) => {
              const value = s.values[i] ?? 0;
              if (value <= 0) {
                if (!block.stacked) x += barWidth;
                return;
              }
              const y0 = yOf(base);
              const y1 = yOf(base + value);
              rect(x, y0, block.stacked ? barWidth : barWidth - 0.6, y1 - y0, s.color);
              if (block.stacked) base += value;
              else x += barWidth;
            });
          });
        } else {
          block.series.forEach((s) => {
            const points = s.values.map((v, i) => [plotX + slot * (i + 0.5), yOf(v ?? 0)] as const);
            if (points.length === 0) return;
            page.ops.push(
              `${rgb(s.color)} RG 1.6 w 1 J 1 j ${points
                .map(([px, py], i) => `${px.toFixed(2)} ${py.toFixed(2)} ${i === 0 ? "m" : "l"}`)
                .join(" ")} S`,
            );
            if (points.length <= 26) {
              for (const [px, py] of points) rect(px - 1.8, py - 1.8, 3.6, 3.6, s.color);
            }
          });
        }
        y = plotBottom - 26;
        break;
      }
      case "hbars": {
        const rows = block.labels.slice(0, block.maxRows ?? block.labels.length);
        const rowHeight = 15;
        ensure(Math.min(rows.length, 6) * rowHeight + 40);
        drawTitle(block.title);
        const labelWidth = Math.min(190, contentWidth * 0.32);
        const valueWidth = 50;
        const barMax = contentWidth - labelWidth - valueWidth;
        const max = Math.max(1, ...block.values.slice(0, rows.length));
        rows.forEach((label, i) => {
          ensure(rowHeight);
          const value = block.values[i] ?? 0;
          text(margin, y - 10, 8, fitText(sanitize(label), labelWidth - 8, 8, false));
          const width = Math.max(value > 0 ? 1.5 : 0, (value / max) * barMax);
          rect(margin + labelWidth, y - 11, barMax, 9, PALETTE.band);
          if (width > 0) rect(margin + labelWidth, y - 11, width, 9, block.color);
          textRight(pageWidth - margin, y - 10, 8, `${value.toLocaleString("en-CA")}${block.valueSuffix ?? ""}`, true);
          y -= rowHeight;
        });
        y -= 12;
        break;
      }
      case "share": {
        ensure(70);
        drawTitle(block.title);
        const total = block.parts.reduce((sum, p) => sum + Math.max(0, p.value), 0);
        let x = margin;
        if (total === 0) {
          rect(margin, y - 16, contentWidth, 16, PALETTE.band);
        } else {
          for (const part of block.parts) {
            const width = (Math.max(0, part.value) / total) * contentWidth;
            if (width > 0) rect(x, y - 16, width, 16, part.color);
            x += width;
          }
        }
        y -= 30;
        let lx = margin;
        for (const part of block.parts) {
          const pct = total === 0 ? 0 : Math.round((part.value / total) * 1000) / 10;
          const label = `${part.label}: ${part.value.toLocaleString("en-CA")} (${pct}%)`;
          rect(lx, y - 1, 8, 8, part.color);
          text(lx + 11, y, 8.5, label, false, PALETTE.ink);
          lx += 30 + measure(sanitize(label), 8.5, false);
        }
        y -= 22;
        break;
      }
      case "image": {
        const bytes = decodeJpegDataUrl(block.dataUrl);
        const dims = jpegDimensions(bytes);
        const maxHeight = block.maxHeight ?? 230;
        const scale = Math.min(contentWidth / Math.max(1, dims.width), maxHeight / Math.max(1, dims.height));
        const drawWidth = dims.width * scale;
        const drawHeight = dims.height * scale;
        ensure(drawHeight + 30);
        drawTitle(block.caption);
        const id = nextId++;
        objects[id] = {
          head: `<< /Type /XObject /Subtype /Image /Width ${dims.width} /Height ${dims.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`,
          stream: bytes,
          tail: "\nendstream",
        };
        const name = `Im${page.images.length}`;
        page.images.push({ name, id });
        page.ops.push(
          `q ${drawWidth.toFixed(2)} 0 0 ${drawHeight.toFixed(2)} ${(margin + (contentWidth - drawWidth) / 2).toFixed(2)} ${(
            y - drawHeight
          ).toFixed(2)} cm /${name} Do Q`,
        );
        y -= drawHeight + 16;
        break;
      }
      case "table": {
        const weights = block.widths ?? block.headers.map(() => 1);
        const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
        const widths = weights.map((w) => (w / totalWeight) * contentWidth);
        const align = block.headers.map((_, i) => block.align?.[i] ?? "left");
        const headerHeight = 20;
        const rowHeight = 16;
        const size = 8;

        const drawHeader = () => {
          rect(margin, y - headerHeight, contentWidth, headerHeight, PALETTE.accent);
          let x = margin;
          block.headers.forEach((h, i) => {
            const label = fitText(sanitize(h), widths[i] - 8, size, true);
            if (align[i] === "right") textRight(x + widths[i] - 4, y - 13.5, size, label, true, [1, 1, 1]);
            else text(x + 4, y - 13.5, size, label, true, [1, 1, 1]);
            x += widths[i];
          });
          y -= headerHeight;
        };

        ensure(headerHeight + rowHeight * Math.min(3, Math.max(1, block.rows.length)) + (block.title ? 22 : 0));
        if (block.title) drawTitle(block.title);
        drawHeader();

        if (block.rows.length === 0) {
          text(margin + 4, y - 12, size, block.emptyText ?? "Nothing to show for this period.", false, PALETTE.muted);
          y -= rowHeight;
        }

        block.rows.forEach((row, r) => {
          if (y - rowHeight < bottom) {
            newPage(false);
            if (block.title) {
              text(margin, y - 11, 9, `${block.title} (continued)`, true, PALETTE.muted);
              y -= 18;
            }
            drawHeader();
          }
          const isTotal = block.totalRow && r === block.rows.length - 1;
          if (isTotal) {
            rect(margin, y - rowHeight, contentWidth, rowHeight, PALETTE.band);
            line(margin, y, margin + contentWidth, y, PALETTE.accent, 0.9);
          } else if (r % 2 === 1) {
            rect(margin, y - rowHeight, contentWidth, rowHeight, [0.98, 0.98, 0.99]);
          }
          let x = margin;
          block.headers.forEach((_, i) => {
            const cell = fitText(sanitize(row[i] ?? ""), widths[i] - 8, size, !!isTotal);
            if (align[i] === "right") textRight(x + widths[i] - 4, y - 11, size, cell, !!isTotal);
            else text(x + 4, y - 11, size, cell, !!isTotal);
            x += widths[i];
          });
          y -= rowHeight;
          line(margin, y, margin + contentWidth, y, PALETTE.rule, 0.4);
        });
        y -= 18;
        break;
      }
    }
  }

  // Footers need the page count, so they are added last.
  const count = pages.length;
  pages.forEach((p, index) => {
    page = p;
    line(margin, margin + 6, pageWidth - margin, margin + 6, PALETTE.rule, 0.4);
    if (options.footerNote) text(margin, margin - 6, 7.5, options.footerNote, false, PALETTE.muted);
    textRight(pageWidth - margin, margin - 6, 7.5, `Page ${index + 1} of ${count}`, false, PALETTE.muted);
  });

  const kids: string[] = [];
  for (const p of pages) {
    const stream = p.ops.join("\n");
    const contentId = nextId++;
    const pageId = nextId++;
    objects[contentId] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
    const xobjects = p.images.length
      ? ` /XObject << ${p.images.map((img) => `/${img.name} ${img.id} 0 R`).join(" ")} >>`
      : "";
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xobjects} >> /Contents ${contentId} 0 R >>`;
    kids.push(`${pageId} 0 R`);
  }
  objects[2] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${count} >>`;

  return assemble(objects);
}

export function downloadReportPdf(fileName: string, options: ReportPdfOptions): void {
  triggerPdfDownload(fileName, buildReportPdf(options));
}
