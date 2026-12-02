"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { reportError } from "@/lib/errors";
import type { FieldErrors } from "@/lib/validation";
import { createMessage, parseNewListing } from "@/lib/listings/create";
import { newestDraftId, ownerBusinesses } from "@/server/owner";
import { requireRole } from "@/server/session";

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
