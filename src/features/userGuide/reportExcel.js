/**
 * Clean .xlsx export for employee reports (one employee or a whole department).
 * Sheets: Summary · Day-wise · Details. Hours are real Excel durations ([h]:mm)
 * so columns can be summed / filtered in Excel.
 */

import * as XLSX from "xlsx";

const HOURS_FMT = "[h]:mm";
const DATE_FMT = "dd-mmm-yyyy";

function ymdToDate(ymd) {
  const m = String(ymd || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** Decimal hours → Excel day fraction (Excel stores durations as days). */
function hoursToExcel(hours) {
  const h = Number(hours) || 0;
  return Math.round(h * 60) / 60 / 24;
}

function formatColumn(ws, colIndex, fromRow, toRow, fmt) {
  for (let r = fromRow; r <= toRow; r += 1) {
    const ref = XLSX.utils.encode_cell({ r, c: colIndex });
    if (ws[ref] && ws[ref].t === "n") ws[ref].z = fmt;
  }
}

function setWidths(ws, widths) {
  ws["!cols"] = widths.map((wch) => ({ wch }));
}

function setAutoFilter(ws, headerRow, lastRow, lastCol) {
  if (lastRow <= headerRow) return;
  ws["!autofilter"] = {
    ref: XLSX.utils.encode_range({ s: { r: headerRow, c: 0 }, e: { r: lastRow, c: lastCol } }),
  };
}

function safeFileName(name) {
  return String(name || "Employee_Report").replace(/[\\/:*?"<>|]+/g, "_");
}

function buildSummarySheet(doc) {
  const k = doc.kpis || {};
  const range = doc.dateRange || {};
  const employees = doc.employeeSummary || [];

  const aoa = [
    [doc.title || "Employee Report"],
    [],
    ["Scope", doc.scopeLabel || "All departments"],
    ["From", ymdToDate(range.start_date) || range.start_date || ""],
    ["To", ymdToDate(range.end_date) || range.end_date || ""],
    ["Employees", k.employees ?? employees.length],
    ["Projects", k.projects ?? 0],
    ["Total hours", hoursToExcel(employees.reduce((s, e) => s + (e.totalHoursNum || 0), 0))],
    [],
    ["Emp Code", "Employee Name", "Days Worked", "Projects", "Total Hours"],
  ];
  const headerRow = aoa.length - 1;

  employees.forEach((e) => {
    aoa.push([e.empCode, e.empName, e.days, e.projects, hoursToExcel(e.totalHoursNum)]);
  });

  if (employees.length > 1) {
    aoa.push([
      "TOTAL",
      "",
      "",
      "",
      hoursToExcel(employees.reduce((s, e) => s + (e.totalHoursNum || 0), 0)),
    ]);
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const lastRow = aoa.length - 1;
  formatColumn(ws, 1, 3, 4, DATE_FMT);
  formatColumn(ws, 1, 7, 7, HOURS_FMT);
  formatColumn(ws, 4, headerRow + 1, lastRow, HOURS_FMT);
  setWidths(ws, [14, 32, 13, 10, 13]);
  return ws;
}

function buildDayWiseSheet(doc) {
  const byDay = new Map();
  (doc.rows || []).forEach((r) => {
    const key = `${r.empCode}|${r.date}`;
    if (!byDay.has(key)) {
      byDay.set(key, {
        date: r.date,
        empCode: r.empCode,
        empName: r.empName,
        hours: 0,
        projects: [],
      });
    }
    const d = byDay.get(key);
    d.hours += r.totalHoursNum || 0;
    const label = r.projectName || r.projectCode;
    if (label && !d.projects.includes(label)) d.projects.push(label);
  });

  const rows = [...byDay.values()].sort(
    (a, b) =>
      String(a.empName).localeCompare(String(b.empName)) ||
      String(a.date).localeCompare(String(b.date))
  );

  const aoa = [["Date", "Emp Code", "Employee Name", "Hours", "Projects Worked On"]];
  rows.forEach((d) => {
    aoa.push([
      ymdToDate(d.date) || d.date,
      d.empCode,
      d.empName,
      hoursToExcel(d.hours),
      d.projects.join(", "),
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const lastRow = aoa.length - 1;
  formatColumn(ws, 0, 1, lastRow, DATE_FMT);
  formatColumn(ws, 3, 1, lastRow, HOURS_FMT);
  setWidths(ws, [13, 12, 28, 9, 60]);
  setAutoFilter(ws, 0, lastRow, 4);
  return ws;
}

function buildDetailsSheet(doc) {
  const rows = [...(doc.rows || [])].sort(
    (a, b) =>
      String(a.empName).localeCompare(String(b.empName)) ||
      String(a.date).localeCompare(String(b.date)) ||
      String(a.projectName).localeCompare(String(b.projectName))
  );

  const aoa = [["Date", "Emp Code", "Employee Name", "Project Code", "Project Name", "Department", "Hours"]];
  rows.forEach((r) => {
    aoa.push([
      ymdToDate(r.date) || r.date,
      r.empCode,
      r.empName,
      r.projectCode || "",
      r.projectName || "",
      r.sourceLabel || "",
      hoursToExcel(r.totalHoursNum),
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const lastRow = aoa.length - 1;
  formatColumn(ws, 0, 1, lastRow, DATE_FMT);
  formatColumn(ws, 6, 1, lastRow, HOURS_FMT);
  setWidths(ws, [13, 12, 28, 16, 40, 22, 9]);
  setAutoFilter(ws, 0, lastRow, 6);
  return ws;
}

export function downloadEmployeeReportExcel(doc) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildSummarySheet(doc), "Summary");
  XLSX.utils.book_append_sheet(wb, buildDayWiseSheet(doc), "Day-wise");
  XLSX.utils.book_append_sheet(wb, buildDetailsSheet(doc), "Details");
  XLSX.writeFile(wb, `${safeFileName(doc.downloadName)}.xlsx`);
}
