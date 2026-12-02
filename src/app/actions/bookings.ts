"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { reportError } from "@/lib/errors";
import type { FieldErrors } from "@/lib/validation";
import { BOOKING_MOVE, bookingMessage, bookingMoves, otherBookingMessage, parseBookingMove, type BookingMove } from "@/lib/bookings/rules";
import { updateBedGuarded } from "@/server/beds";
import { bookingForMove, otherLiveBooking, type BookingForMove } from "@/server/bookings";
import { ownerBusinesses } from "@/server/owner";
import { requireRole, type Session } from "@/server/session";
import { transitionsFor } from "@/server/tickets";

/**
 * Check in, Check out and Cancel on a booking. The browser never writes bookings: each action changes the bed with the
 * person's own session, guarded on the bed's state, and the trigger sync_booking_with_bed updates the booking.
 * Order: requireRole, the form, the booking re-read, the scope, the states and state_transitions, another live booking
 * on the bed (Check in and Cancel), then the guarded bed update.
 */
export type BookingActionState = {
  status: "idle" | "success" | "error";
  message?: string;
  code?: string;
  errorRef?: string;
  fieldErrors?: FieldErrors;
};

function refused(code: string, message = bookingMessage(code)): BookingActionState {
  return { status: "error", code, message };
}

function failed(context: string, err: unknown): BookingActionState {
  const f = reportError(context, err);
  return { status: "error", code: f.code, message: bookingMessage(f.code), errorRef: f.reference };
}

type Client = Awaited<ReturnType<typeof createClient>>;

/** Owner: the booking's property is one of the owner's businesses. Administrator: a hostel their institution runs. */
async function inScope(supabase: Client, session: Session, booking: BookingForMove): Promise<boolean> {
  if (session.role === "owner") {
    const businesses = await ownerBusinesses(supabase, session.userId);
    return businesses.some((b) => b.id === booking.listingPartnerId);
  }
  const institutionId = session.profile.institution_id;
  return !!institutionId && booking.listingInstitutionId === institutionId;
}

async function run(move: BookingMove, form: FormData): Promise<BookingActionState> {
  const session = await requireRole(["owner", "university_admin"], "/owner/bookings");
  const parsed = parseBookingMove(form, move);
  if (!parsed.ok) return { status: "error", message: parsed.errors.form ?? parsed.errors.note, fieldErrors: parsed.errors };
  const { bookingId, note } = parsed.data;
  const info = BOOKING_MOVE[move];
  try {
    const supabase = await createClient();
    const booking = await bookingForMove(supabase, bookingId);
    if (!booking) return refused("BOOKING_NOT_FOUND");
    if (!(await inScope(supabase, session, booking))) return refused("NOT_ALLOWED");
    if (!bookingMoves(await transitionsFor(supabase, "bed"), booking.state, booking.bedState).includes(move)) return refused("INVALID_TRANSITION");
    if (move !== "check_out") {
      // The trigger changes every reserved booking on the bed, so another live booking would change too.
      const other = await otherLiveBooking(supabase, booking.bedId, booking.id);
      if (other) return refused("BED_HAS_OTHER_BOOKING", otherBookingMessage(other.startDate, other.endDate));
    }
    const res = await updateBedGuarded(supabase, booking.bedId, info.bedFrom, info.bedTo, note);
    if (!res.ok) return "error" in res ? failed(`booking ${move}`, res.error) : refused(res.code);
    revalidatePath("/owner", "layout");
    revalidatePath("/admin", "layout");
    return { status: "success", message: info.done };
  } catch (err) {
    unstable_rethrow(err);
    return failed(`booking ${move}`, err);
  }
}

export async function checkInAction(_prev: BookingActionState, form: FormData): Promise<BookingActionState> {
  return run("check_in", form);
}

export async function checkOutAction(_prev: BookingActionState, form: FormData): Promise<BookingActionState> {
  return run("check_out", form);
}

/** Cancel needs a reason, saved in the bed's state_note. The deposit is not refunded and the application stays. */
export async function cancelBookingAction(_prev: BookingActionState, form: FormData): Promise<BookingActionState> {
  return run("cancel", form);
}
