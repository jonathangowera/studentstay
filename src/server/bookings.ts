import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { UNIVERSITY_ALLOCATION, shortName, type BookingState } from "@/lib/bookings/labels";
import type { BedState } from "@/lib/listings/labels";
import { ownerListingIds } from "./owner";

/**
 * Bookings for owners and university administrators. Always the person's own session: row-level security decides
 * the rows, and the scope below narrows them further.
 * - Owner: bookings on beds of the owner's own listings.
 * - University administrator: bookings on beds of hostels their institution RUNS (listings.institution_id). Not the
 *   partnered private listings they can also read: they cannot change those beds (admin_of_hostel vs admin_of_listing).
 * Student details: first name and last initial only. Never email or phone.
 */
type Client = SupabaseClient<Database>;

export type BookingScope = { role: "owner"; userId: string } | { role: "university_admin"; institutionId: string | null };

export type DepositStatus = "paid" | "pending" | "failed" | "refunded" | "none";

export type BookingRow = {
  id: string;
  applicationId: string;
  reference: string | null;
  studentName: string;
  listingId: string;
  listingName: string;
  roomNumber: string;
  bedId: string;
  bedLabel: string;
  bedState: BedState;
  startDate: string;
  endDate: string;
  state: BookingState;
  deposit: DepositStatus;
};

/** The listings in scope: the owner's own, or the hostels the administrator's institution runs. */
export async function scopeListingIds(supabase: Client, scope: BookingScope): Promise<string[]> {
  if (scope.role === "owner") return ownerListingIds(supabase, scope.userId);
  if (!scope.institutionId) return [];
  const { data, error } = await supabase.from("listings").select("id").eq("institution_id", scope.institutionId);
  if (error) throw error;
  return (data ?? []).map((l) => l.id);
}

const BASE = "id, application_id, start_date, end_date, state, created_at, payments(purpose, status), beds!inner(id, label, state, rooms!inner(room_number, listing_id, listings!inner(name)))";
/** Administrators can read their institution's students and applications, so the name and reference come along. */
const ADMIN = `${BASE}, profiles(full_name), applications(reference)`;

type Raw = {
  id: string;
  application_id: string;
  start_date: string;
  end_date: string;
  state: BookingState;
  payments: { purpose: string; status: string }[] | null;
  beds: { id: string; label: string; state: BedState; rooms: { room_number: string; listing_id: string; listings: { name: string } | null } | null } | null;
  profiles?: { full_name: string | null } | null;
  applications?: { reference: string } | null;
};

export function depositStatus(payments: Raw["payments"]): DepositStatus {
  const deposits = (payments ?? []).filter((p) => p.purpose === "deposit");
  if (deposits.some((p) => p.status === "successful")) return "paid";
  if (deposits.some((p) => p.status === "pending")) return "pending";
  if (deposits.some((p) => p.status === "refunded")) return "refunded";
  if (deposits.some((p) => p.status === "failed")) return "failed";
  return "none";
}

/** The viewer's bookings in scope, newest first. One nested query, plus the private inbox for owners' names. */
export async function bookingsFor(supabase: Client, scope: BookingScope): Promise<BookingRow[]> {
  const ids = await scopeListingIds(supabase, scope);
  if (!ids.length) return [];
  const { data, error } = await supabase
    .from("bookings")
    .select(scope.role === "owner" ? BASE : ADMIN)
    .in("beds.rooms.listing_id", ids)
    .order("created_at", { ascending: false });
  if (error) throw error;
  // The listing filter is also applied here, so a row outside the scope can never show.
  const rows = ((data ?? []) as unknown as Raw[]).filter((r) => r.beds?.rooms && ids.includes(r.beds.rooms.listing_id));

  // Owners cannot read profiles or applications. Private applicants come from the inbox (which already says
  // "Applicant" when the student hid their name); anything else is a university allocation.
  let inbox = new Map<string, { reference: string | null; name: string | null }>();
  if (scope.role === "owner" && rows.length) {
    const { data: inboxRows, error: inboxError } = await supabase
      .from("private_application_inbox")
      .select("id, reference, applicant_name")
      .in("id", [...new Set(rows.map((r) => r.application_id))]);
    if (inboxError) throw inboxError;
    inbox = new Map((inboxRows ?? []).filter((r) => r.id).map((r) => [r.id as string, { reference: r.reference, name: shortName(r.applicant_name) }]));
  }

  return rows.map((r) => {
    const room = r.beds!.rooms!;
    const fromInbox = inbox.get(r.application_id);
    const studentName =
      scope.role === "owner" ? (fromInbox ? (fromInbox.name ?? "Applicant") : UNIVERSITY_ALLOCATION) : (shortName(r.profiles?.full_name) ?? "Student");
    return {
      id: r.id,
      applicationId: r.application_id,
      reference: scope.role === "owner" ? (fromInbox?.reference ?? null) : (r.applications?.reference ?? null),
      studentName,
      listingId: room.listing_id,
      listingName: room.listings?.name ?? "",
      roomNumber: room.room_number,
      bedId: r.beds!.id,
      bedLabel: r.beds!.label,
      bedState: r.beds!.state,
      startDate: r.start_date,
      endDate: r.end_date,
      state: r.state,
      deposit: depositStatus(r.payments),
    };
  });
}

export type BookingForMove = {
  id: string;
  state: BookingState;
  startDate: string;
  endDate: string;
  bedId: string;
  bedState: BedState;
  listingId: string;
  listingInstitutionId: string | null;
  listingPartnerId: string;
};

/** One booking, re-read before Check in, Check out or Cancel, with what the scope check needs. */
export async function bookingForMove(supabase: Client, bookingId: string): Promise<BookingForMove | null> {
  const { data, error } = await supabase
    .from("bookings")
    .select("id, state, start_date, end_date, beds!inner(id, state, rooms!inner(listing_id, listings!inner(institution_id, partner_id)))")
    .eq("id", bookingId)
    .maybeSingle();
  if (error) throw error;
  const r = data as unknown as {
    id: string;
    state: BookingState;
    start_date: string;
    end_date: string;
    beds: { id: string; state: BedState; rooms: { listing_id: string; listings: { institution_id: string | null; partner_id: string } | null } | null } | null;
  } | null;
  if (!r?.beds?.rooms?.listings) return null;
  return {
    id: r.id,
    state: r.state,
    startDate: r.start_date,
    endDate: r.end_date,
    bedId: r.beds.id,
    bedState: r.beds.state,
    listingId: r.beds.rooms.listing_id,
    listingInstitutionId: r.beds.rooms.listings.institution_id,
    listingPartnerId: r.beds.rooms.listings.partner_id,
  };
}

/** Another reserved or occupied booking on the same bed. The trigger would change it too. */
export async function otherLiveBooking(supabase: Client, bedId: string, bookingId: string): Promise<{ startDate: string; endDate: string } | null> {
  const { data, error } = await supabase
    .from("bookings")
    .select("id, start_date, end_date")
    .eq("bed_id", bedId)
    .in("state", ["reserved", "occupied"])
    .neq("id", bookingId)
    .order("start_date", { ascending: true })
    .limit(1);
  if (error) throw error;
  const o = data?.[0];
  return o ? { startDate: o.start_date, endDate: o.end_date } : null;
}
