import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { BookingsView, actionsCell, parseBookingsFilter } from "@/components/bookings/BookingsView";
import { todayCAT } from "@/lib/bookings/dates";
import { reportError } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";
import { bookingsFor, type BookingRow } from "@/server/bookings";
import type { TransitionRow } from "@/lib/transitions";
import { requireRole } from "@/server/session";
import { transitionsFor } from "@/server/tickets";

export const metadata: Metadata = { title: "Bookings" };

/** /owner/bookings: bookings on beds of the owner's own properties. */
export default async function OwnerBookings({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireRole("owner", "/owner/bookings");
  const filter = parseBookingsFilter(await searchParams);
  const today = todayCAT();
  let rows: BookingRow[] = [];
  let bedRows: TransitionRow[] = [];
  let errorRef: string | null = null;
  try {
    const supabase = await createClient();
    [rows, bedRows] = await Promise.all([bookingsFor(supabase, { role: "owner", userId: session.userId }), transitionsFor(supabase, "bed")]);
  } catch (err) {
    unstable_rethrow(err);
    errorRef = reportError("load owner bookings", err).reference;
  }
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Bookings</h1>
          <p className="sub">Bookings at your properties. Check students in when they arrive and out when they leave.</p>
        </div>
      </div>
      <BookingsView basePath="/owner/bookings" all={rows} filter={filter} today={today} errorRef={errorRef} actions={actionsCell(bedRows, today)} />
    </div>
  );
}
