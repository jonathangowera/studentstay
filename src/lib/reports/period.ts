/** Report periods. "This year so far" starts on 1 January in Central Africa Time (UTC+2). Pure and unit tested. */
import { lusakaDate } from "@/lib/format";

export type Period = "last30" | "year" | "all";

export const PERIODS: readonly { value: Period; label: string }[] = [
  { value: "last30", label: "Last 30 days" },
  { value: "year", label: "This year so far" },
  { value: "all", label: "All time" },
];

export function parsePeriod(v: unknown): Period {
  return v === "last30" || v === "year" ? v : "all";
}

export function periodLabel(p: Period): string {
  return PERIODS.find((x) => x.value === p)?.label ?? "All time";
}

/** The first moment of the period as an ISO time, or null for all time. */
export function periodStart(p: Period, now: Date = new Date()): string | null {
  if (p === "all") return null;
  if (p === "last30") return new Date(now.getTime() - 30 * 86_400_000).toISOString();
  return new Date(`${lusakaDate(now).slice(0, 4)}-01-01T00:00:00+02:00`).toISOString();
}

/** Supabase returns at most this many rows per request. Sums and medians page through all rows. */
export const PAGE_ROWS = 1000;

/** The median of the numbers, or null for none. */
export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
