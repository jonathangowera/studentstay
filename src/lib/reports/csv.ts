/**
 * CSV for the read-only reports: labels, counts and amounts only. Never names, emails, phone numbers, student numbers
 * or document details. Pure and unit tested.
 */

/**
 * One cell. Text is always quoted, with quotes doubled, so commas and line breaks stay in the cell. Text starting
 * with =, +, -, @, a tab or a carriage return gets a leading apostrophe, so a spreadsheet never runs it as a formula.
 * Finite numbers are written as they are.
 */
export function csvCell(v: string | number | null | undefined): string {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  let s = v === null || v === undefined || typeof v === "number" ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function toCsv(rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** studentstay-owner-report-2026-12-02.csv */
export function csvFileName(kind: "owner" | "admin", today: string): string {
  return `studentstay-${kind}-report-${/^\d{4}-\d{2}-\d{2}$/.test(today) ? today : "export"}.csv`;
}

/** One line of a report: the section, what is counted, the figure. The CSV has these three columns. */
export type ReportLine = { section: string; label: string; value: number | string };

export function reportCsv(lines: readonly ReportLine[], header: readonly string[]): string {
  return toCsv([["Section", "Figure", "Value"], ...header.map((h) => ["Report", h, ""] as const), ...lines.map((l) => [l.section, l.label, l.value])]);
}
