import "server-only";

/**
 * Reads of property photos. Always the caller's OWN session (or the visitor's anonymous one): row-level security
 * (photo_read) shows the photos of any listing the person can see, so published listings are public and drafts are
 * visible only to the people who manage them. Columns named; created_by is not readable and never selected.
 *
 * The public address of a photo is built from NEXT_PUBLIC_SUPABASE_URL and the storage path. No key is read.
 */
import { unstable_rethrow } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { reportError } from "@/lib/errors";
import { PHOTO_LIMIT, inOrder } from "@/lib/photos/photos";
import { publicPhotoUrl } from "@/lib/photos/url";
import { createClient } from "@/lib/supabase/server";

type Client = SupabaseClient<Database>;

export const PHOTO_COLUMNS = "id, listing_id, storage_path, caption, position, created_at" as const;

export type PhotoRow = {
  id: string;
  listing_id: string;
  storage_path: string;
  caption: string | null;
  position: number;
  created_at: string;
};
export type ListingPhoto = PhotoRow & { url: string | null };
export type CoverPhoto = { url: string; caption: string | null };
export type PhotoSummary = { count: number; cover: CoverPhoto | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function withUrl(p: PhotoRow): ListingPhoto {
  return {
    ...p,
    url: publicPhotoUrl(process.env.NEXT_PUBLIC_SUPABASE_URL, p.storage_path),
  };
}

/** One listing's photos in display order: the cover first. Empty when the listing cannot be seen. */
export async function listingPhotos(supabase: Client, listingId: string): Promise<ListingPhoto[]> {
  if (!UUID.test(listingId)) return [];
  const { data, error } = await supabase
    .from("listing_photos")
    .select(PHOTO_COLUMNS)
    .eq("listing_id", listingId)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(PHOTO_LIMIT * 2);
  if (error) throw error;
  return inOrder((data ?? []) as PhotoRow[]).map(withUrl);
}

/**
 * The photo count and the cover for many listings with ONE query, never one per card. A listing with no photos is
 * left out of the map, so its card keeps the placeholder.
 */
export async function photoSummaries(supabase: Client, listingIds: readonly string[]): Promise<Map<string, PhotoSummary>> {
  const ids = [...new Set(listingIds.filter((id) => UUID.test(id)))];
  const out = new Map<string, PhotoSummary>();
  if (!ids.length) return out;
  const { data, error } = await supabase
    .from("listing_photos")
    .select(PHOTO_COLUMNS)
    .in("listing_id", ids)
    .order("position", { ascending: true })
    .limit(ids.length * PHOTO_LIMIT * 2);
  if (error) throw error;
  const byListing = new Map<string, PhotoRow[]>();
  for (const p of (data ?? []) as PhotoRow[]) byListing.set(p.listing_id, [...(byListing.get(p.listing_id) ?? []), p]);
  for (const [id, rows] of byListing) {
    const first = inOrder(rows)
      .map(withUrl)
      .find((p) => p.url);
    out.set(id, {
      count: rows.length,
      cover: first?.url ? { url: first.url, caption: first.caption } : null,
    });
  }
  return out;
}

/** Only the covers, for listing cards. */
export async function coverPhotos(supabase: Client, listingIds: readonly string[]): Promise<Map<string, CoverPhoto>> {
  const out = new Map<string, CoverPhoto>();
  for (const [id, s] of await photoSummaries(supabase, listingIds)) if (s.cover) out.set(id, s.cover);
  return out;
}

/**
 * Covers for the cards on a public page, with the visitor's own session. Never fails the page: if the photos
 * cannot be read, every card keeps its placeholder and the error is logged with a reference.
 */
export async function cardCovers(listingIds: readonly string[]): Promise<Map<string, CoverPhoto>> {
  try {
    return await coverPhotos(await createClient(), listingIds);
  } catch (err) {
    unstable_rethrow(err);
    reportError("load cover photos", err);
    return new Map();
  }
}

/** The public page's photos. Never fails the page: on an error the illustrations show instead. */
export async function publicListingPhotos(listingId: string): Promise<ListingPhoto[]> {
  try {
    return (await listingPhotos(await createClient(), listingId)).filter((p) => p.url);
  } catch (err) {
    unstable_rethrow(err);
    reportError("load listing photos", err);
    return [];
  }
}
