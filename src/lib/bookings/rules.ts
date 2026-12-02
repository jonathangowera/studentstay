/**
 * Check in, Check out and Cancel on a booking. Pure and unit tested.
 *
 * The browser never changes a booking. It changes the bed, and the trigger sync_booking_with_bed follows:
 * - Check in:  bed reserved to occupied   -> booking occupied (Checked in)
 * - Check out: bed occupied to available  -> booking released (Checked out)
 * - Cancel:    bed reserved to available  -> booking cancelled
 * Reserved to blocked for maintenance leaves the booking reserved, so it is never offered here.
 * Each move is offered only when the booking AND its bed are in the matching state and state_transitions allows the
 * bed move.
 */
import { MESSAGES } from "@/lib/errors";
import type { BedState } from "@/lib/listings/labels";
import { allowedMoves, type TransitionRow } from "@/lib/transitions";
import type { Parsed } from "@/lib/validation";
import { dateRange } from "./dates";
import type { BookingState } from "./labels";

export type BookingMove = "check_in" | "check_out" | "cancel";

export const BOOKING_MOVE: Record<
  BookingMove,
  { label: string; title: string; booking: BookingState; bedFrom: BedState; bedTo: BedState; note: "none" | "required"; done: string }
> = {
  check_in: {
    label: "Check in",
    title: "Check in this student?",
    booking: "reserved",
    bedFrom: "reserved",
    bedTo: "occupied",
    note: "none",
    done: "Checked in. The bed is now occupied.",
  },
  check_out: {
    label: "Check out",
    title: "Check out this student?",
    booking: "occupied",
    bedFrom: "occupied",
    bedTo: "available",
    note: "none",
    done: "Checked out. The bed is available again.",
  },
  cancel: {
    label: "Cancel booking",
    title: "Cancel this booking?",
    booking: "reserved",
    bedFrom: "reserved",
    bedTo: "available",
    note: "required",
    done: "Booking cancelled. The bed is available again.",
  },
};

export const BOOKING_MOVES: readonly BookingMove[] = ["check_in", "check_out", "cancel"];

/** The moves offered for a booking, from its own state and its bed's state, narrowed by state_transitions. */
export function bookingMoves(rows: readonly TransitionRow[], booking: BookingState, bed: BedState): BookingMove[] {
  return BOOKING_MOVES.filter((m) => {
    const info = BOOKING_MOVE[m];
    return info.booking === booking && info.bedFrom === bed && allowedMoves(rows, "bed", bed).includes(info.bedTo);
  });
}

/** Shown in the dialog before confirming. */
export const MOVE_WARNINGS: Record<BookingMove, string[]> = {
  check_in: ["The booking shows as Checked in to the student."],
  check_out: ["The booking shows as Checked out, and the bed becomes available for a new booking."],
  cancel: [
    "The demonstration deposit is not refunded automatically.",
    "The application stays Approved or Accepted. Only the booking is cancelled.",
    "The student sees the booking as Cancelled.",
  ],
};

export const CANCEL_REASON_MAX = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type FormLike = { get(name: string): unknown };

function text(form: FormLike, name: string): string {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
}

/** booking_id, and for Cancel a reason (saved in the bed's state_note). */
export function parseBookingMove(form: FormLike, move: BookingMove): Parsed<{ bookingId: string; note: string | null }> {
  const bookingId = text(form, "booking_id");
  if (!UUID.test(bookingId)) return { ok: false, errors: { form: bookingMessage("BAD_INPUT") } };
  const note = text(form, "note");
  if (note.length > CANCEL_REASON_MAX) return { ok: false, errors: { note: `Use ${CANCEL_REASON_MAX} characters or fewer.` } };
  if (BOOKING_MOVE[move].note === "required" && !note) return { ok: false, errors: { note: "Give a reason for cancelling." } };
  return { ok: true, data: { bookingId, note: note || null } };
}

/** BED_HAS_OTHER_BOOKING names the other booking's dates, never the other student. */
export function otherBookingMessage(start: string, end: string): string {
  return `This bed has another live booking (${dateRange(start, end)}). Changing the bed would change that booking too, so nothing was saved.`;
}

export function bookingMessage(code: string): string {
  switch (code) {
    case "INVALID_TRANSITION":
      return "That change is not possible from the booking's current state. Refresh the page to see the latest state.";
    case "STATE_CHANGED":
      return "This bed changed while you were looking. Refresh the page and try again.";
    case "NOT_ALLOWED":
    case "42501":
      return "You can only manage bookings at properties you look after.";
    case "BOOKING_NOT_FOUND":
      return "We could not find that booking.";
    case "BED_HAS_OTHER_BOOKING":
      return "This bed has another live booking. Changing the bed would change that booking too, so nothing was saved.";
    case "NOTE_REQUIRED":
      return "Give a reason for cancelling.";
    case "BAD_INPUT":
      return "Something went wrong. Refresh the page and try again.";
    default:
      return MESSAGES[code] ?? "Something went wrong. Please try again.";
  }
}
