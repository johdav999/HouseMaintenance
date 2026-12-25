import { crc32, deflateRawSync } from "node:zlib";
import {
  comparisonAssumption, financeProjectLabels, financeScenarioLabels, type FinanceReport,
} from "../domain/finance";

type Cell = string | number | undefined;
interface Sheet {
  name: string;
  headers: string[];
  rows: Cell[][];
  widths: number[];
  moneyColumns?: number[];
}

function currencyDigits(currency: string) {
  return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

function financeSheets(report: FinanceReport): Sheet[] {
  const scale = 10 ** currencyDigits(report.currency);
  const money = (minor: number | undefined) => minor === undefined ? undefined : minor / scale;
  const yearHeading = ["Year", "Paid", "Committed", "Maintenance", "Replacements", "Renovations", "Total", "Savings", "Closing reserve"];
  const payments = report.years.map(year => [year.year, money(year.actualMinor), money(year.committedMinor),
    money(year.maintenanceMinor), money(year.replacementMinor), money(year.renovationMinor),
    money(year.totalMinor), money(year.savingsMinor), money(year.closingReserveMinor)]);
  const budget = report.budget;
  const comparison = report.comparison;
  const sheets: Sheet[] = [
    { name: "Forecast", headers: yearHeading, rows: payments,
      widths: [10, 17, 17, 17, 17, 17, 17, 17, 19], moneyColumns: [1, 2, 3, 4, 5, 6, 7, 8] },
    { name: "Budget", headers: ["Year", "Budget", "Paid", "Committed", "Budget less paid"],
      rows: [[budget.year, money(budget.budgetMinor), money(budget.actualMinor), money(budget.committedMinor), money(budget.varianceMinor)]],
      widths: [10, 17, 17, 17, 21], moneyColumns: [1, 2, 3, 4] },
    { name: "Renovations", headers: ["Project", "Status", "Planned date", "Estimate", "Paid", "Committed", "Remaining estimate", "Notes"],
      rows: report.projects.map(project => [project.name, financeProjectLabels[project.status], project.plannedOn,
        money(project.estimateMinor), money(project.actualMinor), money(project.committedMinor), money(project.remainingMinor), project.notes]),
      widths: [34, 15, 15, 17, 17, 17, 23, 55], moneyColumns: [3, 4, 5, 6] },
    { name: "Plan", headers: ["Property plan", "Value"], widths: [32, 25], moneyColumns: [1],
      rows: [["Property", report.propertyName], ["Report date", report.asOf], ["Time zone", report.timeZone],
        ["Currency", report.currency], ["Horizon", `${report.horizon} years`],
        ["Scenario", financeScenarioLabels[report.scenario]],
        ["Applied inflation", `${report.inflationBps / 100}%`],
        ["Low inflation", `${report.settings.lowInflationBps / 100}%`],
        ["Base inflation", `${report.settings.baseInflationBps / 100}%`],
        ["High inflation", `${report.settings.highInflationBps / 100}%`],
        ["Forecast total", money(report.totalMinor)], ["Future costs", money(report.remainingCostsMinor)],
        ["Opening reserve", money(report.settings.openingReserveMinor)], ["Annual savings", money(report.settings.annualSavingsMinor)],
        ["Suggested monthly savings", money(report.suggestedMonthlySavingsMinor)],
        ["First shortfall year", report.firstShortfallYear === undefined ? "None" : String(report.firstShortfallYear)]] },
    { name: "Assumptions", headers: ["Applies to", "Assumption"], widths: [15, 115],
      rows: [
        ...report.assumptions.map(assumption => ["Plan", assumption]),
        ...report.years.flatMap(year => year.assumptions.map(assumption => [year.year, assumption])),
        ...(comparison ? [["Comparison", comparisonAssumption]] : []),
      ] },
  ];
  if (comparison) {
    sheets.push({
      name: "Repair or replace", headers: ["Year or input", "Repair first", "Replace now"], widths: [32, 21, 21],
      moneyColumns: [1, 2], rows: [
        ["Total", money(comparison.repairTotalMinor), money(comparison.replacementTotalMinor)],
        ["Initial cost", money(comparison.input.repairCostMinor), money(comparison.input.replacementCostMinor)],
        ["Annual running cost", money(comparison.input.annualRepairMinor), money(comparison.input.annualReplacementMinor)],
        ["Years until replacement", String(comparison.input.repairUseYears)], [],
        ...comparison.years.map(year => [year.year, money(year.repairMinor), money(year.replacementMinor)]),
      ],
    });
  }
  return sheets;
}

function xml(value: string) {
  return value
    .replace(/[^\u{9}\u{A}\u{D}\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu, " ")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function sheetXml(sheet: Sheet, ns: string) {
  const columns = sheet.widths.map((width, index) =>
    `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join("");
  const rows = [sheet.headers, ...sheet.rows].map((row, rowIndex) => {
    const cells = row.map((value, index) => {
      if (value === undefined) return "";
      const ref = `${String.fromCharCode(65 + index)}${rowIndex + 1}`;
      if (typeof value === "number") {
        return `<c r="${ref}"${sheet.moneyColumns?.includes(index) ? ' s="2"' : ""}><v>${value}</v></c>`;
      }
      return `<c r="${ref}" s="${rowIndex === 0 ? 1 : 3}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
    }).join("");
    const lines = Math.max(1, ...row.map((value, index) => typeof value === "string"
      ? value.split(/\r?\n/).reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / (sheet.widths[index] - 3))), 0)
      : 1));
    return `<row r="${rowIndex + 1}" ht="${Math.min(409, Math.max(18, 15 * lines + 3))}" customHeight="1">${cells}</row>`;
  }).join("");
  return `<worksheet xmlns="${ns}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${columns}</cols><sheetData>${rows}</sheetData></worksheet>`;
}

function zippedFiles(files: Record<string, string>) {
  const entries = [];
  const directory = [];
  let offset = 0;
  let directoryLength = 0;
  for (const [path, content] of Object.entries(files)) {
    const filename = Buffer.from(path);
    const data = Buffer.from('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + content);
    const compressed = deflateRawSync(data);
    const checksum = crc32(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(8, 8);
    header.writeUInt16LE(33, 12);
    header.writeUInt32LE(checksum, 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(filename.length, 26);
    entries.push(header, filename, compressed);

    const info = Buffer.alloc(46);
    info.writeUInt32LE(0x02014b50, 0);
    info.writeUInt16LE(20, 4);
    header.copy(info, 6, 4, 30);
    info.writeUInt32LE(offset, 42);
    directory.push(info, filename);
    offset += header.length + filename.length + compressed.length;
    directoryLength += info.length + filename.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(directory.length / 2, 8);
  end.writeUInt16LE(directory.length / 2, 10);
  end.writeUInt32LE(directoryLength, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...entries, ...directory, end]);
}

export function financeWorkbook(report: FinanceReport) {
  const sheets = financeSheets(report);
  const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const relationships = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const packageRelations = "http://schemas.openxmlformats.org/package/2006/relationships";
  const contentType = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const formats = `#,##0${currencyDigits(report.currency) ? "." + "0".repeat(currencyDigits(report.currency)) : ""}`;
  const partPaths = sheets.map((_, index) => `worksheets/sheet${index + 1}.xml`);
  const files: Record<string, string> = {
    "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="${contentType}.sheet.main+xml"/>
      <Override PartName="/xl/styles.xml" ContentType="${contentType}.styles+xml"/>
      ${partPaths.map(path => `<Override PartName="/xl/${path}" ContentType="${contentType}.worksheet+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `<Relationships xmlns="${packageRelations}"><Relationship Id="rId1" Type="${relationships}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<workbook xmlns="${ns}" xmlns:r="${relationships}"><bookViews><workbookView/></bookViews><sheets>
      ${sheets.map((sheet, index) => `<sheet name="${xml(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships xmlns="${packageRelations}">
      ${partPaths.map((path, index) => `<Relationship Id="rId${index + 1}" Type="${relationships}/worksheet" Target="${path}"/>`).join("")}
      <Relationship Id="rId${sheets.length + 1}" Type="${relationships}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `<styleSheet xmlns="${ns}">
      <numFmts count="1"><numFmt numFmtId="164" formatCode="${formats}"/></numFmts>
      <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts>
      <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
        <fill><patternFill patternType="solid"><fgColor rgb="FF17483E"/><bgColor indexed="64"/></patternFill></fill></fills>
      <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
        <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
        <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
        <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
      </cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  };
  for (const [index, sheet] of sheets.entries()) files[`xl/${partPaths[index]}`] = sheetXml(sheet, ns);
  return zippedFiles(files);
}

const pdfWidth = 842;
const pdfHeight = 595;
const pdfMargin = 36;
const pdfContentWidth = pdfWidth - 2 * pdfMargin;
const windowsPunctuation = "€\u0000‚ƒ„…†‡ˆ‰Š‹Œ\u0000Ž\u0000\u0000‘’“”•–—˜™š›œ\u0000žŸ";

function pdfString(text: string) {
  const cleaned = text.normalize("NFC").replace(/[\u0000-\u0020]+/gu, " ");
  const body = [...cleaned].map(character => {
    const point = character.codePointAt(0)!;
    if (point < 0x7f) return ["(", ")", "\\"].includes(character) ? `\\${character}` : character;
    const extra = windowsPunctuation.indexOf(character);
    if (point >= 0xa0 && point <= 0xff) return "\\" + point.toString(8);
    if (extra >= 0) return "\\" + (0x80 + extra).toString(8);
    const fallback = character.normalize("NFKD").replace(/\p{M}/gu, "");
    return /^[a-z0-9]+$/iu.test(fallback) ? fallback : "?";
  }).join("");
  return `(${body})`;
}

function wrapPdf(text: string, width: number, size: number) {
  const capacity = Math.max(10, Math.floor(width / (size * .58)));
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/u)) {
    if (!word) continue;
    if (line && line.length + word.length + 1 <= capacity) {
      line += " " + word;
      continue;
    }
    if (line) lines.push(line);
    const characters = [...word];
    while (characters.length > capacity) lines.push(characters.splice(0, capacity).join(""));
    line = characters.join("");
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

function pdfDocument(pages: string[][]) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${5 + index * 2} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ];
  for (const [index, page] of pages.entries()) {
    const footer = `BT /F1 9 Tf 1 0 0 1 ${pdfMargin} 24 Tm (House Maintenance   |   Page ${index + 1} of ${pages.length}) Tj ET`;
    const stream = [...page, footer].join("\n");
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pdfWidth} ${pdfHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + index * 2} 0 R >>`);
    objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
  }
  const parts = ["%PDF-1.4\n"];
  const offsets = ["0000000000 65535 f \n"];
  let offset = Buffer.byteLength(parts[0]);
  for (const [index, object] of objects.entries()) {
    offsets.push(`${String(offset).padStart(10, "0")} 00000 n \n`);
    const part = `${index + 1} 0 obj\n${object}\nendobj\n`;
    parts.push(part);
    offset += Buffer.byteLength(part);
  }
  parts.push(`xref\n0 ${offsets.length}\n${offsets.join("")}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`);
  return Buffer.from(parts.join(""));
}

export function financePdf(report: FinanceReport) {
  const digits = currencyDigits(report.currency);
  const amounts = new Intl.NumberFormat("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const money = (minor: number | undefined) => minor === undefined ? "—" : amounts.format(minor / 10 ** digits);
  const pages: string[][] = [];
  let page: string[] = [];
  let y = pdfHeight - pdfMargin;

  function text(value: string, x: number, baseline: number, size = 10, bold = false, color = "0.12 0.18 0.17") {
    page.push(`BT ${color} rg /${bold ? "F2" : "F1"} ${size} Tf 1 0 0 1 ${x} ${baseline} Tm ${pdfString(value)} Tj ET`);
  }
  function newPage() {
    page = [];
    pages.push(page);
    y = pdfHeight - pdfMargin;
    text("Property financial plan", pdfMargin, y, 22, true, "0.09 0.28 0.24");
    y -= 18;
    const subtitles = wrapPdf(`${report.propertyName}  |  ${report.asOf}  |  ${report.horizon} years  |  ${financeScenarioLabels[report.scenario]} inflation ${report.inflationBps / 100}%  |  ${report.currency}`, pdfContentWidth, 10);
    for (const subtitle of subtitles) {
      text(subtitle, pdfMargin, y);
      y -= 14;
    }
    y -= 8;
  }
  function ensureSpace(height: number) {
    if (y - height < 42) newPage();
  }
  function heading(label: string) {
    ensureSpace(45);
    text(label, pdfMargin, y, 13, true, "0.09 0.28 0.24");
    y -= 20;
  }
  function paragraph(value: string) {
    const lines = wrapPdf(value, pdfContentWidth, 10);
    ensureSpace(lines.length * 14 + 4);
    for (const line of lines) {
      text(line, pdfMargin, y);
      y -= 14;
    }
    y -= 4;
  }
  function table(headers: string[], widths: number[], rows: string[][], firstNumberColumn: number) {
    function rowLayout(row: string[], isHeader: boolean) {
      return row.map((value, index) => !isHeader && index >= firstNumberColumn ? [value] : wrapPdf(value, widths[index] - 12, 9));
    }
    function drawRow(lines: string[][], height: number, isHeader: boolean, striped: boolean) {
      if (isHeader || striped) {
        const color = isHeader ? "0.09 0.28 0.24" : "0.94 0.97 0.95";
        page.push(`${color} rg ${pdfMargin} ${y - height} ${pdfContentWidth} ${height} re f`);
      }
      let x = pdfMargin;
      for (const [index, cell] of lines.entries()) {
        for (const [lineIndex, line] of cell.entries()) {
          // Helvetica digits all have a width of .556 em, with narrower separators.
          const rightAlignedWidth = [...line].reduce((sum, character) => sum + (/[.,]/u.test(character) ? 2.5 : 5), 0);
          const left = isHeader || index < firstNumberColumn ? x + 6 : x + widths[index] - 6 - rightAlignedWidth;
          text(line, left, y - 12 - 12 * lineIndex, 9, isHeader, isHeader ? "1 1 1" : undefined);
        }
        x += widths[index];
      }
      y -= height;
    }
    const header = rowLayout(headers, true);
    const heightOf = (lines: string[][]) => 6 + 12 * Math.max(...lines.map(cell => cell.length));
    const headHeight = heightOf(header);
    ensureSpace(headHeight + 20);
    drawRow(header, headHeight, true, false);
    for (const [index, row] of rows.entries()) {
      const content = rowLayout(row, false);
      const height = heightOf(content);
      if (y - height < 42) {
        newPage();
        drawRow(header, headHeight, true, false);
      }
      drawRow(content, height, false, index % 2 === 0);
    }
    y -= 15;
  }

  newPage();
  const budget = report.budget;
  paragraph(`Forecast total ${money(report.totalMinor)}  |  Future costs ${money(report.remainingCostsMinor)}  |  Opening reserve ${money(report.settings.openingReserveMinor)}`);
  paragraph(`Annual savings ${money(report.settings.annualSavingsMinor)}  |  Suggested monthly savings ${money(report.suggestedMonthlySavingsMinor)}  |  ${report.firstShortfallYear === undefined ? "No year-end shortfall" : `First year-end shortfall ${report.firstShortfallYear}`}`);
  heading("Annual forecast");
  table(["Year", "Paid", "Committed", "Maintenance", "Replacements", "Renovations", "Total", "Savings", "Closing reserve"],
    [48, 88, 88, 88, 92, 88, 88, 88, 102],
    report.years.map(year => [String(year.year), money(year.actualMinor), money(year.committedMinor),
      money(year.maintenanceMinor), money(year.replacementMinor), money(year.renovationMinor),
      money(year.totalMinor), money(year.savingsMinor), money(year.closingReserveMinor)]), 1);
  heading(`Budget vs actual for ${budget.year}`);
  table(["Budget", "Paid", "Committed", "Budget less paid"], [193, 193, 193, 191],
    [[money(budget.budgetMinor), money(budget.actualMinor), money(budget.committedMinor), money(budget.varianceMinor)]], 0);
  heading("Renovations");
  if (report.projects.length) {
    table(["Project", "Status", "Planned date", "Estimate", "Paid", "Committed", "Remaining estimate"], [220, 92, 86, 93, 93, 93, 93],
      report.projects.map(project => [project.name, financeProjectLabels[project.status],
        project.plannedOn, money(project.estimateMinor), money(project.actualMinor), money(project.committedMinor), money(project.remainingMinor)]), 3);
    for (const project of report.projects) {
      if (project.notes) paragraph(`${project.name} · ${project.notes}`);
    }
  } else {
    paragraph("No renovation projects recorded.");
  }
  const comparison = report.comparison;
  if (comparison) {
    heading("Repair or replace");
    paragraph(`Repair first ${money(comparison.repairTotalMinor)}  |  Replace now ${money(comparison.replacementTotalMinor)}  |  Replacement after repair in ${comparison.input.repairUseYears} years`);
    paragraph(`Repair upfront ${money(comparison.input.repairCostMinor)}, annual running cost ${money(comparison.input.annualRepairMinor)}  |  Replace upfront ${money(comparison.input.replacementCostMinor)}, annual running cost ${money(comparison.input.annualReplacementMinor)}`);
    paragraph(comparisonAssumption);
    table(["Year", "Repair first", "Replace now"], [180, 295, 295],
      comparison.years.map(year => [String(year.year), money(year.repairMinor), money(year.replacementMinor)]), 1);
  }
  heading("Assumptions");
  paragraph(`Property time zone ${report.timeZone}. Inflation per year: low ${report.settings.lowInflationBps / 100}%, base ${report.settings.baseInflationBps / 100}%, high ${report.settings.highInflationBps / 100}%.`);
  for (const assumption of report.assumptions) paragraph(assumption);
  const detail = report.years.filter(year => year.assumptions.length);
  if (detail.length) {
    heading("Equipment and project estimates by year");
    for (const year of detail) {
      ensureSpace(46);
      text(String(year.year), pdfMargin, y, 11, true);
      y -= 16;
      for (const assumption of year.assumptions) paragraph(assumption);
    }
  }
  return pdfDocument(pages);
}
