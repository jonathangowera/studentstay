/**
 * Property photos: checks on an uploaded photo, its storage path, alt text, the order of a property's photos and
 * friendly messages. Pure and unit tested.
 *
 * The bucket allows 4 MB. Uploads go through a server action and Vercel accepts about 4.5 MB per request, so the app
 * also allows 4 MB. The type must agree three ways: the extension, the MIME type and the file's first bytes.
 */
import { MESSAGES } from "@/lib/errors";
import { PHOTO_PATH } from "./url";

export const PHOTO_MAX_BYTES = 4 * 1024 * 1024;
export const PHOTO_MAX_LABEL = "4 MB";
/** The database refuses an 11th photo with PHOTO_LIMIT. The app checks first so nothing is uploaded. */
export const PHOTO_LIMIT = 10;
export const CAPTION_MAX = 140;
export const PHOTO_NAME_MAX = 200;

export type PhotoMime = "image/jpeg" | "image/png" | "image/webp";

const BY_EXTENSION: Record<string, PhotoMime> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

/** The extension used in the storage path for each type. */
export const PHOTO_EXTENSION: Record<PhotoMime, "jpg" | "png" | "webp"> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export const PHOTO_ACCEPT = ".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp";
export const PHOTO_ALLOWED_TEXT = `JPEG, PNG or WebP, up to ${PHOTO_MAX_LABEL}`;

export type PhotoFileCode = "FILE_MISSING" | "FILE_EMPTY" | "FILE_TOO_LARGE" | "FILE_TYPE" | "FILE_NAME_TOO_LONG";

function extensionOf(name: string): string {
  const m = /\.([A-Za-z0-9]+)$/.exec(name.trim());
  return m ? m[1].toLowerCase() : "";
}

/** Name, size and type. The extension and the MIME type must both be allowed and must agree. */
export function checkPhoto(
  file: { name: string; type: string; size: number } | null | undefined,
): { ok: true; mime: PhotoMime } | { ok: false; code: PhotoFileCode } {
  if (!file || !file.name) return { ok: false, code: "FILE_MISSING" };
  if (file.size <= 0) return { ok: false, code: "FILE_EMPTY" };
  if (file.size > PHOTO_MAX_BYTES) return { ok: false, code: "FILE_TOO_LARGE" };
  if (file.name.length > PHOTO_NAME_MAX) return { ok: false, code: "FILE_NAME_TOO_LONG" };
  const byExt = BY_EXTENSION[extensionOf(file.name)];
  if (!byExt || byExt !== file.type) return { ok: false, code: "FILE_TYPE" };
  return { ok: true, mime: byExt };
}

/** What the first bytes show: JPEG (FF D8 FF), PNG (89 50 4E 47) or WebP ("RIFF" then "WEBP" at byte 8). */
export function sniffImage(bytes: Uint8Array): PhotoMime | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  )
    return "image/webp";
  return null;
}

/** The whole check on the server: name, size, type, and the first bytes must show the same type. */
export function checkPhotoBytes(
  file: { name: string; type: string; size: number },
  bytes: Uint8Array,
): { ok: true; mime: PhotoMime } | { ok: false; code: PhotoFileCode } {
  const checked = checkPhoto(file);
  if (!checked.ok) return checked;
  if (bytes.length > PHOTO_MAX_BYTES) return { ok: false, code: "FILE_TOO_LARGE" };
  if (sniffImage(bytes) !== checked.mime) return { ok: false, code: "FILE_TYPE" };
  return checked;
}

/** An optional caption: trimmed, at most 140 characters. Empty means no caption. */
export function checkCaption(raw: unknown): { ok: true; value: string | null } | { ok: false; code: "CAPTION_TOO_LONG" } {
  const s = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (s.length > CAPTION_MAX) return { ok: false, code: "CAPTION_TOO_LONG" };
  return { ok: true, value: s || null };
}

/** True while the property has room for one more photo. */
export function canAddPhoto(count: number): boolean {
  return count < PHOTO_LIMIT;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * <listing id>/<random id>.<ext>. The storage policy and the table both require the first folder to be the listing id.
 * Throws unless both ids are UUIDs, so nothing typed by a person can reach the path.
 */
export function photoPath(listingId: string, id: string, mime: PhotoMime): string {
  if (!UUID.test(listingId) || !UUID.test(id)) throw new Error("photoPath: listing id and photo id must be UUIDs");
  const ext = PHOTO_EXTENSION[mime];
  if (!ext) throw new Error("photoPath: type not allowed");
  const path = `${listingId.toLowerCase()}/${id.toLowerCase()}.${ext}`;
  if (!PHOTO_PATH.test(path)) throw new Error("photoPath: bad path");
  return path;
}

/** True when the stored path belongs to this listing's folder. */
export function pathInListing(path: string, listingId: string): boolean {
  return PHOTO_PATH.test(path) && path.toLowerCase().startsWith(`${listingId.toLowerCase()}/`);
}

/** The caption, or "Photo 2 of Riverside Hall". index starts at 0. */
export function photoAlt(caption: string | null | undefined, index: number, listingName: string): string {
  const c = (caption ?? "").trim();
  return c || `Photo ${index + 1} of ${listingName}`;
}

// ---------------------------------------------------------------- order

export type Positioned = { id: string; position: number; created_at?: string };
export type Placement = { id: string; position: number };

/** The display order: position, then upload time, then id. Gaps and ties never change what is shown first. */
export function inOrder<T extends Positioned>(photos: readonly T[]): T[] {
  return [...photos].sort((a, b) => a.position - b.position || (a.created_at ?? "").localeCompare(b.created_at ?? "") || a.id.localeCompare(b.id));
}

/** Positions 0 to n-1 in display order: exactly one cover (position 0) and no gaps. */
export function normalise(photos: readonly Positioned[]): Placement[] {
  return inOrder(photos).map((p, i) => ({ id: p.id, position: i }));
}

function moveTo(photos: readonly Positioned[], id: string, to: (from: number, n: number) => number): Placement[] | null {
  const ids = normalise(photos).map((p) => p.id);
  const from = ids.indexOf(id);
  if (from < 0) return null;
  const target = Math.max(0, Math.min(ids.length - 1, to(from, ids.length)));
  ids.splice(target, 0, ...ids.splice(from, 1));
  return ids.map((pid, i) => ({ id: pid, position: i }));
}

/** One place earlier. The first photo stays where it is. Null when the photo is not in the list. */
export function moveUp(photos: readonly Positioned[], id: string): Placement[] | null {
  return moveTo(photos, id, (from) => from - 1);
}

/** One place later. The last photo stays where it is. */
export function moveDown(photos: readonly Positioned[], id: string): Placement[] | null {
  return moveTo(photos, id, (from) => from + 1);
}

/** The photo becomes the cover (position 0). The others keep their order after it. */
export function makeCover(photos: readonly Positioned[], id: string): Placement[] | null {
  return moveTo(photos, id, () => 0);
}

/** The order once a photo is removed: the rest close up, and the next one becomes the cover if needed. */
export function afterDelete(photos: readonly Positioned[], id: string): Placement[] {
  return normalise(photos.filter((p) => p.id !== id));
}

/** Only the rows whose position must change to go from `before` to `after`. */
export function positionChanges(before: readonly Positioned[], after: readonly Placement[]): Placement[] {
  const was = new Map(before.map((p) => [p.id, p.position]));
  return after.filter((p) => was.get(p.id) !== p.position);
}

// ---------------------------------------------------------------- messages

/**
 * Friendly wording for photo uploads and changes. Storage answers with HTTP status codes (413 too large, 415 wrong
 * type, 403 refused); the database answers with PHOTO_LIMIT or 42501.
 */
export function photoMessage(code: string): string {
  switch (code) {
    case "FILE_MISSING":
      return "Choose a photo to upload.";
    case "FILE_EMPTY":
      return "That file is empty. Choose another photo.";
    case "FILE_TOO_LARGE":
    case "413":
      return `That photo is too large. Use a ${PHOTO_ALLOWED_TEXT}.`;
    case "FILE_TYPE":
    case "415":
      return `That file is not a photo we can use. Use a ${PHOTO_ALLOWED_TEXT}.`;
    case "FILE_NAME_TOO_LONG":
      return `Use a file name of ${PHOTO_NAME_MAX} characters or fewer.`;
    case "CAPTION_TOO_LONG":
      return `Use a caption of ${CAPTION_MAX} characters or fewer.`;
    case "PHOTO_LIMIT":
      return `This property already has ${PHOTO_LIMIT} photos. Delete one before adding another.`;
    case "NOT_ALLOWED":
    case "403":
    case "42501":
      return "You can only change photos of your own properties.";
    case "UPLOAD_FAILED":
      return "The photo could not be uploaded. Nothing was saved. Please try again.";
    case "PHOTO_NOT_SAVED":
      return "The photo could not be saved. Nothing was added to the property. Please try again.";
    case "PHOTO_NOT_FOUND":
      return "We could not find that photo. Refresh the page to see the latest photos.";
    case "FILE_LEFT":
      return "The photo was removed from the property. Its file will be cleaned up later.";
    case "BAD_INPUT":
      return "Something went wrong. Refresh the page and try again.";
    default:
      return MESSAGES[code] ?? "Something went wrong. Please try again.";
  }
}
