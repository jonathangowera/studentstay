/**
 * Booking dates. start_date and end_date are calendar dates (no time zone). "Today" is the calendar date in
 * Central Africa Time, so a check-in near midnight counts on the Lusaka day.
 */
import { formatDate, lusakaDate } from "@/lib/format";
import type { BookingState } from "./labels";

/** Check in is due from this many days before the start date (the "Check in due" shortcut, and no early notice). */
export const CHECK_IN_WINDOW_DAYS = 7;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Today in Lusaka, as YYYY-MM-DD. */
export function todayCAT(now: Date = new Date()): string {
  return lusakaDate(now);
}

/** Whole days from today to the date. Negative when the date has passed. NaN for a bad date. */
export function daysUntil(date: string, today: string): number {
  if (!DATE.test(date) || !DATE.test(today)) return Number.NaN;
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** "12 Jan 2027 to 30 Jun 2027". */
export function dateRange(start: string, end: string): string {
  return `${formatDate(start)} to ${formatDate(end)}`;
}

/**
 * A short line about where the booking is in time: "Starts in 3 days", "Starts today", "Started 2 days ago",
 * "Ends in 40 days", "Ended". Finished states (checked out, cancelled, expired) say "Ended" once the end date has passed.
 */
export function timingText(state: BookingState, start: string, end: string, today: string): string {
  const toStart = daysUntil(start, today);
  const toEnd = daysUntil(end, today);
  if (Number.isNaN(toStart) || Number.isNaN(toEnd)) return "";
  if (toEnd < 0) return "Ended";
  if (state === "occupied") return toEnd === 0 ? "Ends today" : `Ends in ${days(toEnd)}`;
  if (toStart > 1) return `Starts in ${days(toStart)}`;
  if (toStart === 1) return "Starts tomorrow";
  if (toStart === 0) return "Starts today";
  return `Started ${days(-toStart)} ago`;
}

/** Reserved, with a start date within the next 7 days or already passed. */
export function isCheckInDue(state: BookingState, start: string, today: string): boolean {
  const n = daysUntil(start, today);
  return state === "reserved" && !Number.isNaN(n) && n <= CHECK_IN_WINDOW_DAYS;
}

/** A notice for an early check-in (more than 7 days before the start date). Check in is still offered. */
export function earlyCheckInNotice(start: string, today: string): string | null {
  const n = daysUntil(start, today);
  if (Number.isNaN(n) || n <= CHECK_IN_WINDOW_DAYS) return null;
  return `This booking starts on ${formatDate(start)}, in ${days(n)}. Check in only if the student has really moved in.`;
}
