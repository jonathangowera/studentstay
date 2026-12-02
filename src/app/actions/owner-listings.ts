"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { reportError } from "@/lib/errors";
import type { FieldErrors } from "@/lib/validation";
import { bedLabels, canSubmitForReview, createMessage, parseListingEdit, parseNewListing, parseNewRoom } from "@/lib/listings/create";
import { ROOM_TYPE_LABEL } from "@/lib/listings/labels";
import { newestDraftId, ownerBusinesses, ownerListingForWrite, type ListingForWrite } from "@/server/owner";
import { requireRole } from "@/server/session";
import { transitionsFor } from "@/server/tickets";

/**
 * The owner's own property: create a draft, add rooms, edit details, submit for review.
 * Every action: requireRole('owner') first, then the owner's own businesses and listing are checked before any write.
 * The owner's own session only. No service role.
 */
export type OwnerListingState = {
  status: "idle" | "success" | "error";
  message?: string;
  code?: string;
  errorRef?: string;
  fieldErrors?: FieldErrors;
  /** What the owner typed, so the form keeps it after an error. */
  values?: Record<string, string | string[]>;
};

function failed(context: string, err: unknown, values?: OwnerListingState["values"]): OwnerListingState {
  const f = reportError(context, err);
  return { status: "error", code: f.code, message: createMessage(f.code), errorRef: f.reference, values };
}

function refused(code: string, values?: OwnerListingState["values"]): OwnerListingState {
  return { status: "error", code, message: createMessage(code), values };
}

function refresh(listingId: string) {
  revalidatePath("/owner", "layout");
  revalidatePath(`/owner/listings/${listingId}`);
}

/** The owner's own listing, or null. Reads the owner's businesses first, then the listing. */
async function ownListing(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, listingId: string): Promise<ListingForWrite | null> {
  const businesses = await ownerBusinesses(supabase, userId);
  return ownerListingForWrite(
    supabase,
    businesses.map((b) => b.id),
    listingId,
  );
}

/** The typed values, for refilling the form. Files are never sent by these forms. */
function valuesOf(form: FormData): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const key of new Set(form.keys())) {
    if (key.startsWith("$")) continue;
    const all = form.getAll(key).filter((v): v is string => typeof v === "string");
    out[key] = key === "facilities" ? all : (all[0] ?? "");
  }
  return out;
}

/**
 * Create a draft property. Inserted without RETURNING: can_see_listing is STABLE, so it cannot see the row made by the
 * same statement. The new id is then looked up (newest draft for that business with that exact name).
 */
export async function createListingAction(_prev: OwnerListingState, form: FormData): Promise<OwnerListingState> {
  const session = await requireRole("owner", "/owner/listings/new");
  const values = valuesOf(form);
  let newId: string | null = null;
  try {
    const supabase = await createClient();
    const businesses = await ownerBusinesses(supabase, session.userId);
    if (!businesses.length) redirect("/owner/setup");
    const parsed = parseNewListing(
      form,
      businesses.map((b) => b.id),
    );
    if (!parsed.ok) {
      return { status: "error", message: parsed.errors.form ?? "Check the highlighted fields.", fieldErrors: parsed.errors, values };
    }
    const row = parsed.data;
    const { error } = await supabase.from("listings").insert(row);
    if (error) return failed("create listing", error, values);
    newId = await newestDraftId(supabase, row.partner_id, row.name);
    if (!newId) {
      revalidatePath("/owner", "layout");
      return refused("SAVED_NOT_FOUND");
    }
  } catch (err) {
    unstable_rethrow(err);
    return failed("create listing", err, values);
  }
  revalidatePath("/owner", "layout");
  redirect(`/owner/listings/${newId}?created=1`);
}

/**
 * Add a room. Capacity comes from the room type (parseNewRoom), and the database creates the beds from it.
 * Beds are never inserted by the app. Inserted without RETURNING: nothing is needed back, the page reloads.
 */
export async function addRoomAction(_prev: OwnerListingState, form: FormData): Promise<OwnerListingState> {
  const session = await requireRole("owner", "/owner/listings");
  const values = valuesOf(form);
  const parsed = parseNewRoom(form);
  if (!parsed.ok) return { status: "error", message: parsed.errors.form ?? "Check the highlighted fields.", fieldErrors: parsed.errors, values };
  const row = parsed.data;
  try {
    const supabase = await createClient();
    if (!(await ownListing(supabase, session.userId, row.listing_id))) return refused("NOT_ALLOWED", values);
    const { error } = await supabase.from("rooms").insert(row);
    if (error) {
      const out = failed("add room", error, values);
      return out.code === "ROOM_NUMBER_TAKEN" ? { ...out, fieldErrors: { room_number: out.message } } : out;
    }
    refresh(row.listing_id);
    const beds = bedLabels(row.room_type);
    return {
      status: "success",
      message: `Room ${row.room_number} added: ${ROOM_TYPE_LABEL[row.room_type].toLowerCase()} room with ${beds.length === 1 ? "1 bed (A)" : `${beds.length} beds (${beds.join(", ")})`}.`,
    };
  } catch (err) {
    unstable_rethrow(err);
    return failed("add room", err, values);
  }
}

/**
 * Edit a property's details: the update-able columns only (parseListingEdit). Never type, partner, institution,
 * moderation or the price unit. A published listing stays published; students see the change at once.
 */
export async function updateListingAction(_prev: OwnerListingState, form: FormData): Promise<OwnerListingState> {
  const session = await requireRole("owner", "/owner/listings");
  const values = valuesOf(form);
  const parsed = parseListingEdit(form);
  if (!parsed.ok) return { status: "error", message: parsed.errors.form ?? "Check the highlighted fields.", fieldErrors: parsed.errors, values };
  const { listingId, row } = parsed.data;
  try {
    const supabase = await createClient();
    if (!(await ownListing(supabase, session.userId, listingId))) return refused("NOT_ALLOWED", values);
    const { error } = await supabase.from("listings").update(row).eq("id", listingId);
    if (error) return failed("update listing", error, values);
    refresh(listingId);
    return { status: "success", message: "Details saved." };
  } catch (err) {
    unstable_rethrow(err);
    return failed("update listing", err, values);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Submit a draft for review: submit_listing_for_moderation with the owner's own session. Checked first: the listing is
 * the owner's, it is a draft that state_transitions lets move to awaiting_moderation, and it has at least one room.
 */
export async function submitForReviewAction(_prev: OwnerListingState, form: FormData): Promise<OwnerListingState> {
  const session = await requireRole("owner", "/owner/listings");
  const raw = form.get("listing_id");
  const listingId = typeof raw === "string" ? raw.trim() : "";
  if (!UUID.test(listingId)) return refused("BAD_INPUT");
  try {
    const supabase = await createClient();
    const listing = await ownListing(supabase, session.userId, listingId);
    if (!listing) return refused("NOT_ALLOWED");
    const check = canSubmitForReview(await transitionsFor(supabase, "listing"), listing.moderation, listing.roomCount);
    if (!check.ok) return refused(check.code);
    const { error } = await supabase.rpc("submit_listing_for_moderation", { p_listing: listingId });
    if (error) return failed("submit listing for review", error);
    refresh(listingId);
    return { status: "success", message: "Submitted for review. The system administrator reviews it. Students see it once it is published." };
  } catch (err) {
    unstable_rethrow(err);
    return failed("submit listing for review", err);
  }
}
