/** Booking pills and wording. Every pill has an icon, a text and a tone (CLAUDE.md rule 5). */
import type { Database } from "@/lib/database.types";
import type { Badge } from "@/lib/listings/labels";

export type BookingState = Database["public"]["Enums"]["booking_state"];

export const BOOKING_STATES: readonly BookingState[] = ["reserved", "occupied", "released", "cancelled", "expired"];

const BADGE: Record<BookingState, Badge> = {
  reserved: { label: "Reserved", tone: "info", icon: "calendar" },
  occupied: { label: "Checked in", tone: "ok", icon: "check-c" },
  released: { label: "Checked out", tone: "mute", icon: "logout" },
  cancelled: { label: "Cancelled", tone: "bad", icon: "x-c" },
  expired: { label: "Expired", tone: "warn", icon: "clock" },
};

export function bookingBadge(state: BookingState | string | null | undefined): Badge {
  return BADGE[state as BookingState] ?? { label: "Unknown", tone: "mute", icon: "info" };
}

export function isBookingState(v: unknown): v is BookingState {
  return typeof v === "string" && (BOOKING_STATES as readonly string[]).includes(v);
}

/**
 * The student's name as an owner or administrator sees it: first name and last initial only ("Natasha M.").
 * "Applicant" stays as it is (the student turned off owner visibility). Never an email or phone number.
 */
export function shortName(full: string | null | undefined): string | null {
  const parts = (full ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return null;
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1].charAt(0).toUpperCase()}.`;
}

/** Shown for a university allocation booking at an owner's property: owners cannot read the student or application. */
export const UNIVERSITY_ALLOCATION = "University allocation";
