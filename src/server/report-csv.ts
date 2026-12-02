import "server-only";

import { csvFileName, reportCsv } from "@/lib/reports/csv";
import { periodLabel, type Period } from "@/lib/reports/period";
import { todayCAT } from "@/lib/bookings/dates";
import type { Report } from "./reports";

/** The CSV download for a report: labels, counts and amounts only. Never cached. */
export function csvResponse(kind: "owner" | "admin", report: Report, period: Period, now: Date = new Date()): Response {
  const today = todayCAT(now);
  const body = reportCsv(report.lines, [`Period: ${periodLabel(period)}`, `Made on ${today} (Central Africa Time)`, "Demonstration data. No real money moves."]);
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${csvFileName(kind, today)}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** A failed export: a plain message with the reference, never the raw error. */
export function csvErrorResponse(reference: string): Response {
  return new Response(`We could not make the report just now. Please try again. Reference: ${reference}\n`, {
    status: 500,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
