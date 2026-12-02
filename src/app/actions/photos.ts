"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { reportError } from "@/lib/errors";
import type { FieldErrors } from "@/lib/validation";
import { storageErrorCode } from "@/lib/documents/messages";
import {
  afterDelete,
  canAddPhoto,
  checkCaption,
  checkPhotoBytes,
  makeCover,
  moveDown,
  moveUp,
  pathInListing,
  photoMessage,
  photoPath,
  positionChanges,
  type Placement,
} from "@/lib/photos/photos";
import { PHOTO_BUCKET } from "@/lib/photos/url";
import { ownerBusinesses, ownerListingForWrite } from "@/server/owner";
import { listingPhotos } from "@/server/photos";
import { requireRole } from "@/server/session";

/**
 * The owner's photos of their own property. Every action: requireRole('owner') first, then the form is checked, then
 * the listing is read with the owner's own session and must belong to one of their businesses (drafts included).
 * No service role. Row-level security and the storage policies check the same thing again.
 *
 * Upload: the file comes to this action (at most 4 MB; type by extension, MIME and first bytes), is stored at
 * <listing id>/<random id>.<ext>, then the row is inserted. If the row cannot be inserted, the file is removed.
 * Delete: the row first (the photo leaves the site at once), then the file. If the file cannot be removed, the owner
 * is told it will be cleaned up later.
 */
export type PhotoState = {
  status: "idle" | "success" | "error";
  message?: string;
  code?: string;
  errorRef?: string;
  fieldErrors?: FieldErrors;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Client = Awaited<ReturnType<typeof createClient>>;

function text(form: FormData, name: string): string {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
}

function refused(code: string, field?: string): PhotoState {
  const message = photoMessage(code);
  return {
    status: "error",
    code,
    message,
    fieldErrors: field ? { [field]: message } : undefined,
  };
}

function failed(context: string, err: unknown): PhotoState {
  const f = reportError(context, err);
  return {
    status: "error",
    code: f.code,
    message: photoMessage(f.code),
    errorRef: f.reference,
  };
}

/** Where a signed-out owner is sent back to after signing in. */
function backTo(form: FormData): string {
  const id = text(form, "listing_id");
  return UUID.test(id) ? `/owner/listings/${id}` : "/owner/listings";
}

function refresh(listingId: string) {
  revalidatePath(`/owner/listings/${listingId}`);
  revalidatePath(`/listings/${listingId}`);
  revalidatePath("/listings");
  revalidatePath("/system/listings");
  revalidatePath("/");
}

/** True only when the owner's own listing. Reads their businesses first, then the listing. */
async function ownsListing(supabase: Client, userId: string, listingId: string): Promise<boolean> {
  const businesses = await ownerBusinesses(supabase, userId);
  const listing = await ownerListingForWrite(
    supabase,
    businesses.map((b) => b.id),
    listingId,
  );
  return listing !== null;
}

/**
 * Removes one file from the bucket. True only when storage reports the file removed: an empty answer means the
 * storage policies did not let this session see or delete it, so nothing was removed.
 */
async function removeFile(supabase: Client, path: string): Promise<boolean> {
  const { data, error } = await supabase.storage.from(PHOTO_BUCKET).remove([path]);
  if (error) {
    reportError("remove listing photo file", error);
    return false;
  }
  return Array.isArray(data) && data.length > 0;
}

/** Writes the new positions, one row at a time, only for the rows that change. */
async function writeOrder(supabase: Client, listingId: string, changes: readonly Placement[]): Promise<void> {
  for (const c of changes) {
    const { error } = await supabase.from("listing_photos").update({ position: c.position }).eq("id", c.id).eq("listing_id", listingId);
    if (error) throw error;
  }
}

export async function uploadPhotoAction(_prev: PhotoState, form: FormData): Promise<PhotoState> {
  const session = await requireRole("owner", backTo(form));

  // 1. The form and the file, before anything is read or uploaded.
  const listingId = text(form, "listing_id");
  if (!UUID.test(listingId)) return refused("BAD_INPUT");
  const caption = checkCaption(form.get("caption"));
  if (!caption.ok) return refused(caption.code, "caption");
  const file = form.get("file");
  if (!(file instanceof File) || !file.name) return refused("FILE_MISSING", "file");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const checked = checkPhotoBytes({ name: file.name, type: file.type, size: file.size }, bytes);
  if (!checked.ok) return refused(checked.code, "file");

  let first = false;
  try {
    const supabase = await createClient();
    // 2. The property must be the owner's own, and have room for one more photo.
    if (!(await ownsListing(supabase, session.userId, listingId))) return refused("NOT_ALLOWED");
    const photos = await listingPhotos(supabase, listingId);
    if (!canAddPhoto(photos.length)) return refused("PHOTO_LIMIT", "file");
    first = photos.length === 0;

    // 3. Storage first, in the property's own folder, never overwriting.
    const path = photoPath(listingId, randomUUID(), checked.mime);
    const stored = await supabase.storage.from(PHOTO_BUCKET).upload(path, bytes, { contentType: checked.mime, upsert: false });
    if (stored.error) {
      const code = storageErrorCode(stored.error);
      const f = reportError("upload listing photo file", stored.error);
      return {
        status: "error",
        code,
        message: photoMessage(code),
        errorRef: f.reference,
      };
    }

    // 4. Then the row, last in the order. Inserted without RETURNING (photo_read cannot see a row made by the same
    //    statement). If it fails, the file is removed again.
    const position = photos.length ? Math.max(...photos.map((p) => p.position)) + 1 : 0;
    const { error: insertError } = await supabase.from("listing_photos").insert({
      listing_id: listingId,
      storage_path: path,
      caption: caption.value,
      position,
      created_by: session.userId,
    });
    if (insertError) {
      const f = reportError("record listing photo", insertError);
      if (!(await removeFile(supabase, path)))
        reportError("remove unused listing photo file", {
          message: `FILE_LEFT: ${path}`,
        });
      const code = f.code === "PHOTO_LIMIT" ? "PHOTO_LIMIT" : f.code === "42501" ? "42501" : "PHOTO_NOT_SAVED";
      return {
        status: "error",
        code,
        message: photoMessage(code),
        errorRef: f.reference,
      };
    }
  } catch (err) {
    unstable_rethrow(err);
    return failed("upload listing photo", err);
  }
  refresh(listingId);
  return {
    status: "success",
    message: first ? "Photo added. It is the cover photo." : "Photo added.",
  };
}

/** Change or clear one caption. Updates the caption column only. */
export async function captionPhotoAction(_prev: PhotoState, form: FormData): Promise<PhotoState> {
  const session = await requireRole("owner", backTo(form));
  const listingId = text(form, "listing_id");
  const photoId = text(form, "photo_id");
  if (!UUID.test(listingId) || !UUID.test(photoId)) return refused("BAD_INPUT");
  const caption = checkCaption(form.get("caption"));
  if (!caption.ok) return refused(caption.code, "caption");
  try {
    const supabase = await createClient();
    if (!(await ownsListing(supabase, session.userId, listingId))) return refused("NOT_ALLOWED");
    const { data, error } = await supabase.from("listing_photos").update({ caption: caption.value }).eq("id", photoId).eq("listing_id", listingId).select("id");
    if (error) return failed("caption listing photo", error);
    if (!data?.length) return refused("PHOTO_NOT_FOUND");
  } catch (err) {
    unstable_rethrow(err);
    return failed("caption listing photo", err);
  }
  refresh(listingId);
  return {
    status: "success",
    message: caption.value ? "Caption saved." : "Caption removed.",
  };
}

const MOVES = {
  up: { fn: moveUp, done: "Photo moved up." },
  down: { fn: moveDown, done: "Photo moved down." },
  cover: { fn: makeCover, done: "This photo is now the cover photo." },
} as const;
type Move = keyof typeof MOVES;

/** Move up, move down or make cover. Writes position only, on the rows that change. */
export async function movePhotoAction(_prev: PhotoState, form: FormData): Promise<PhotoState> {
  const session = await requireRole("owner", backTo(form));
  const listingId = text(form, "listing_id");
  const photoId = text(form, "photo_id");
  const move = text(form, "move");
  if (!UUID.test(listingId) || !UUID.test(photoId) || !Object.hasOwn(MOVES, move)) return refused("BAD_INPUT");
  const m = MOVES[move as Move];
  try {
    const supabase = await createClient();
    if (!(await ownsListing(supabase, session.userId, listingId))) return refused("NOT_ALLOWED");
    const photos = await listingPhotos(supabase, listingId);
    const next = m.fn(photos, photoId);
    if (!next) return refused("PHOTO_NOT_FOUND");
    await writeOrder(supabase, listingId, positionChanges(photos, next));
  } catch (err) {
    unstable_rethrow(err);
    return failed("move listing photo", err);
  }
  refresh(listingId);
  return { status: "success", message: m.done };
}

/** Delete one photo: the row first, then the file, then the others close up. */
export async function deletePhotoAction(_prev: PhotoState, form: FormData): Promise<PhotoState> {
  const session = await requireRole("owner", backTo(form));
  const listingId = text(form, "listing_id");
  const photoId = text(form, "photo_id");
  if (!UUID.test(listingId) || !UUID.test(photoId)) return refused("BAD_INPUT");
  let fileRemoved = false;
  try {
    const supabase = await createClient();
    if (!(await ownsListing(supabase, session.userId, listingId))) return refused("NOT_ALLOWED");
    const photos = await listingPhotos(supabase, listingId);
    const target = photos.find((p) => p.id === photoId);
    if (!target) return refused("PHOTO_NOT_FOUND");

    const { data, error } = await supabase.from("listing_photos").delete().eq("id", photoId).eq("listing_id", listingId).select("id");
    if (error) return failed("delete listing photo", error);
    if (!data?.length) return refused("PHOTO_NOT_FOUND");

    // The photo is off the site now. The file is removed only from this listing's own folder.
    fileRemoved = pathInListing(target.storage_path, listingId) && (await removeFile(supabase, target.storage_path));
    if (!fileRemoved)
      reportError("listing photo file left after delete", {
        message: `FILE_LEFT: ${target.storage_path}`,
      });

    // Close the gap. A failure here is logged only: pages always show photos in position order.
    try {
      await writeOrder(supabase, listingId, positionChanges(photos, afterDelete(photos, photoId)));
    } catch (err) {
      unstable_rethrow(err);
      reportError("renumber listing photos", err);
    }
  } catch (err) {
    unstable_rethrow(err);
    return failed("delete listing photo", err);
  }
  refresh(listingId);
  return fileRemoved
    ? { status: "success", message: "Photo deleted." }
    : {
        status: "success",
        code: "FILE_LEFT",
        message: photoMessage("FILE_LEFT"),
      };
}
