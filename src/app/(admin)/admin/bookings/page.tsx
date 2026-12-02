import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { BookingsView, actionsCell, parseBookingsFilter } from "@/components/bookings/BookingsView";
import { ErrorNotice } from "@/components/ui/Callout";
import { todayCAT } from "@/lib/bookings/dates";
import { reportError } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";
import { bookingsFor, type BookingRow } from "@/server/bookings";
import type { TransitionRow } from "@/lib/transitions";
import { requireRole } from "@/server/session";
import { transitionsFor } from "@/server/tickets";

export const metadata: Metadata = { title: "Bookings" };

/**
 * /admin/bookings: bookings at hostels the administrator's institution runs. Not partnered private properties: their
 * owners manage those beds, and the database does not let an administrator change them.
 */
export default async function AdminBookings({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireRole("university_admin", "/admin/bookings");
  const filter = parseBookingsFilter(await searchParams);
  const today = todayCAT();
  const institutionId = session.profile.institution_id;
  let rows: BookingRow[] = [];
  let bedRows: TransitionRow[] = [];
  let errorRef: string | null = null;
  if (institutionId) {
    try {
      const supabase = await createClient();
    [rows, bedRows] = await Promise.all([bookingsFor(supabase, { role: "university_admin", institutionId }), transitionsFor(supabase, "bed")]);
    } catch (err) {
      unstable_rethrow(err);
      errorRef = reportError("load admin bookings", err).reference;
    }
  }
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Bookings</h1>
          <p className="sub">Bookings at hostels your institution runs. Owners manage bookings at partnered private properties.</p>
        </div>
      </div>
      {!institutionId ? <ErrorNotice message="Your account is not linked to an institution yet." /> : null}
      {institutionId ? <BookingsView basePath="/admin/bookings" all={rows} filter={filter} today={today} errorRef={errorRef} actions={actionsCell(bedRows, today)} /> : null}
    </div>
  );
}
