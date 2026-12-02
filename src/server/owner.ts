import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { ApplicationStatus } from "@/lib/applications/status";
import { countBeds, type BedCounts } from "@/lib/listings/beds";
import type { BedState, GenderPolicy, ListingType, ModerationState, ReviewDecision, RoomType } from "@/lib/listings/labels";
import type { FreeBed } from "@/lib/owner/decision";
import { OPEN_TICKET_STATUSES, type TicketPriority, type TicketStatus } from "@/lib/tickets/labels";

/**
 * Owner reads. Always the owner's own session: row-level security decides the rows.
 * Listings are also filtered to the owner's own businesses, because published listings of other owners are
 * readable too. Columns on listings, rooms and beds are always named.
 */
type Client = SupabaseClient<Database>;

export type Business = { id: string; business_name: string };

/** The owner's businesses (partners), oldest first. Empty means the owner still has to set one up. */
export async function ownerBusinesses(supabase: Client, userId: string): Promise<Business[]> {
  const { data, error } = await supabase.from("partners").select("id, business_name").eq("owner_id", userId).order("created_at");
  if (error) throw error;
  return data ?? [];
}

export type OwnerListing = {
  id: string;
  name: string;
  type: ListingType;
  area: string;
  rent_unit: string;
  moderation: ModerationState;
  verification: ReviewDecision;
  last_updated_at: string;
  beds: BedCounts;
};

export async function ownerListings(supabase: Client, partnerIds: readonly string[]): Promise<OwnerListing[]> {
  if (!partnerIds.length) return [];
  const { data, error } = await supabase
    .from("listings")
    .select("id, name, type, area, rent_unit, moderation, verification, last_updated_at, rooms(id, beds(id, state))")
    .in("partner_id", [...partnerIds])
    .order("name");
  if (error) throw error;
  return (data ?? []).map(({ rooms, ...l }) => ({
    ...l,
    beds: countBeds((rooms ?? []).flatMap((r) => (r.beds ?? []).map((b) => b.state as BedState))),
  }));
}

export type InboxRow = {
  id: string;
  reference: string;
  status: ApplicationStatus;
  submitted_at: string | null;
  listing_id: string;
  requested_room_type: RoomType | null;
  budget_zmw: number | null;
  intake: string | null;
  /** The view already says "Applicant" when the student turned off owner visibility. */
  applicant_name: string;
  applicant_institution: string | null;
  document_count: number;
};

const INBOX_COLUMNS =
  "id, reference, status, submitted_at, listing_id, requested_room_type, budget_zmw, intake, applicant_name, applicant_institution, document_count";

type InboxDbRow = Database["public"]["Views"]["private_application_inbox"]["Row"];

function toInbox(r: InboxDbRow): InboxRow | null {
  if (!r.id || !r.reference || !r.status || !r.listing_id) return null;
  return {
    id: r.id,
    reference: r.reference,
    status: r.status,
    submitted_at: r.submitted_at,
    listing_id: r.listing_id,
    requested_room_type: r.requested_room_type,
    budget_zmw: r.budget_zmw,
    intake: r.intake,
    applicant_name: r.applicant_name || "Applicant",
    applicant_institution: r.applicant_institution,
    document_count: Number(r.document_count ?? 0),
  };
}

/** The private application inbox. The view shows only applications to the owner's own listings. Drafts are left out. */
export async function inbox(supabase: Client): Promise<InboxRow[]> {
  const { data, error } = await supabase
    .from("private_application_inbox")
    .select(INBOX_COLUMNS)
    .neq("status", "draft")
    .order("submitted_at", { ascending: false, nullsFirst: false });
  if (error) throw error;
  return (data ?? []).map(toInbox).filter((r): r is InboxRow => r !== null);
}

export async function inboxRow(supabase: Client, reference: string): Promise<InboxRow | null> {
  const { data, error } = await supabase.from("private_application_inbox").select(INBOX_COLUMNS).eq("reference", reference).maybeSingle();
  if (error) throw error;
  return data ? toInbox(data) : null;
}

/** Free (available) beds of one listing, with their room. */
export async function freeBeds(supabase: Client, listingId: string): Promise<FreeBed[]> {
  const { data, error } = await supabase
    .from("rooms")
    .select("id, room_number, room_type, price_zmw, beds(id, label, state)")
    .eq("listing_id", listingId);
  if (error) throw error;
  return (data ?? []).flatMap((r) =>
    (r.beds ?? [])
      .filter((b) => b.state === "available")
      .map((b) => ({ id: b.id, label: b.label, roomNumber: r.room_number, roomType: r.room_type, price: Number(r.price_zmw) })),
  );
}

export type OwnerTicket = {
  id: string;
  reference: string;
  title: string;
  location_text: string;
  priority: TicketPriority;
  status: TicketStatus;
  due_at: string | null;
  created_at: string;
  listing_id: string;
};

/** Open repair requests on the owner's listings. */
export async function openTicketsFor(supabase: Client, listingIds: readonly string[]): Promise<OwnerTicket[]> {
  if (!listingIds.length) return [];
  const { data, error } = await supabase
    .from("maintenance_tickets")
    .select("id, reference, title, location_text, priority, status, due_at, created_at, listing_id")
    .in("listing_id", [...listingIds])
    .in("status", [...OPEN_TICKET_STATUSES])
    .order("created_at");
  if (error) throw error;
  return data ?? [];
}

export type OwnerBed = { id: string; label: string; state: BedState; state_note: string | null; state_changed_at: string };
export type OwnerRoom = {
  id: string;
  room_number: string;
  room_type: RoomType;
  price_zmw: number;
  wing: string | null;
  floor: number | null;
  beds: OwnerBed[];
};
/** The columns "Edit details" shows (all readable by a signed-in owner). */
export type OwnerListingDetails = {
  address: string | null;
  description: string | null;
  house_rules: string | null;
  gender: GenderPolicy;
  gender_note: string | null;
  facilities: string[];
  deposit_note: string | null;
  min_stay_note: string | null;
  lat: number | null;
  lng: number | null;
};

export type OwnerListingDetail = Omit<OwnerListing, "beds"> & OwnerListingDetails & { partner_id: string; rooms: OwnerRoom[]; bedCounts: BedCounts };

const collator = new Intl.Collator("en", { numeric: true });

/**
 * One listing with its rooms and beds, only when it belongs to one of the owner's businesses
 * (other owners' published listings are readable too, so the partner is checked here).
 */
export async function ownerListingDetail(supabase: Client, partnerIds: readonly string[], listingId: string): Promise<OwnerListingDetail | null> {
  const { data, error } = await supabase
    .from("listings")
    .select(
      "id, partner_id, name, type, area, rent_unit, moderation, verification, last_updated_at, address, description, house_rules, gender, gender_note, facilities, deposit_note, min_stay_note, lat, lng, rooms(id, room_number, room_type, price_zmw, wing, floor, beds(id, label, state, state_note, state_changed_at))",
    )
    .eq("id", listingId)
    .maybeSingle();
  if (error) throw error;
  if (!data || !partnerIds.includes(data.partner_id)) return null;
  const { rooms, ...l } = data;
  const sortedRooms = (rooms ?? [])
    .map((r) => ({ ...r, price_zmw: Number(r.price_zmw), beds: [...(r.beds ?? [])].sort((a, b) => collator.compare(a.label, b.label)) }))
    .sort((a, b) => collator.compare(a.room_number, b.room_number));
  return { ...l, rooms: sortedRooms, bedCounts: countBeds(sortedRooms.flatMap((r) => r.beds.map((b) => b.state))) };
}

/** The moderation states that come with a note for the owner. */
export const NOTE_STATES: readonly ModerationState[] = ["suspended", "requires_review"];

/**
 * owner_moderation_note(p_listing): the moderator's note on the owner's own listing, through the owner's session.
 * The function returns null for a listing the owner does not own. Call it only after ownerListingDetail found the listing.
 */
export async function ownerModerationNote(supabase: Client, listingId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc("owner_moderation_note", { p_listing: listingId });
  if (error) throw error;
  return typeof data === "string" && data.trim() ? data.trim() : null;
}

/** The bed's current state and listing, for the ownership and move check before a change. */
export async function bedForChange(supabase: Client, bedId: string): Promise<{ id: string; state: BedState; listing_id: string } | null> {
  const { data, error } = await supabase.from("beds").select("id, state, rooms(listing_id)").eq("id", bedId).maybeSingle();
  if (error) throw error;
  if (!data?.rooms) return null;
  return { id: data.id, state: data.state, listing_id: data.rooms.listing_id };
}

export async function roomListing(supabase: Client, roomId: string): Promise<string | null> {
  const { data, error } = await supabase.from("rooms").select("id, listing_id").eq("id", roomId).maybeSingle();
  if (error) throw error;
  return data?.listing_id ?? null;
}

/** Ids of every listing of the owner's businesses. */
export async function ownerListingIds(supabase: Client, userId: string): Promise<string[]> {
  const businesses = await ownerBusinesses(supabase, userId);
  if (!businesses.length) return [];
  const { data, error } = await supabase
    .from("listings")
    .select("id")
    .in(
      "partner_id",
      businesses.map((b) => b.id),
    );
  if (error) throw error;
  return (data ?? []).map((l) => l.id);
}

/**
 * The id of the newest draft with this exact name for this business. A new listing is inserted without RETURNING
 * (the read policy's can_see_listing is STABLE and cannot see a row made by the same statement), so the page looks it
 * up afterwards, newest first.
 */
export async function newestDraftId(supabase: Client, partnerId: string, name: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("listings")
    .select("id")
    .eq("partner_id", partnerId)
    .eq("name", name)
    .eq("moderation", "draft")
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw error;
  return data?.[0]?.id ?? null;
}

export type ListingForWrite = { id: string; partner_id: string; moderation: ModerationState; roomCount: number };

/** What a write needs to know about a listing: null unless it belongs to one of the owner's businesses. */
export async function ownerListingForWrite(supabase: Client, partnerIds: readonly string[], listingId: string): Promise<ListingForWrite | null> {
  if (!partnerIds.length) return null;
  const { data, error } = await supabase.from("listings").select("id, partner_id, moderation, rooms(id)").eq("id", listingId).maybeSingle();
  if (error) throw error;
  if (!data || !partnerIds.includes(data.partner_id)) return null;
  return { id: data.id, partner_id: data.partner_id, moderation: data.moderation, roomCount: (data.rooms ?? []).length };
}
