/**
 * Checks on an uploaded file, safe file names and the storage path. Pure and unit tested.
 * The bucket allows 5 MB, but uploads go through a server action and Vercel accepts at most about 4.5 MB per request,
 * so the app allows 4 MB.
 */
export const APP_MAX_BYTES = 4 * 1024 * 1024;
export const APP_MAX_LABEL = "4 MB";
export const NAME_MAX = 200;

export type AllowedMime = "application/pdf" | "image/jpeg" | "image/png";

const BY_EXTENSION: Record<string, AllowedMime> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};

export const ACCEPT = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";
export const ALLOWED_TEXT = `PDF, JPEG or PNG, up to ${APP_MAX_LABEL}`;

export type FileCode = "FILE_MISSING" | "FILE_EMPTY" | "FILE_TOO_LARGE" | "FILE_TYPE" | "FILE_NAME_TOO_LONG";

export function extensionOf(name: string): string {
  const m = /\.([A-Za-z0-9]+)$/.exec(name.trim());
  return m ? m[1].toLowerCase() : "";
}

/**
 * The type must be allowed by BOTH the extension and the MIME type, and they must agree. Size above 0 and at most
 * 4 MB. Name at most 200 characters.
 */
export function checkFile(file: { name: string; type: string; size: number } | null | undefined): { ok: true; mime: AllowedMime } | { ok: false; code: FileCode } {
  if (!file || !file.name) return { ok: false, code: "FILE_MISSING" };
  if (file.size <= 0) return { ok: false, code: "FILE_EMPTY" };
  if (file.size > APP_MAX_BYTES) return { ok: false, code: "FILE_TOO_LARGE" };
  if (file.name.length > NAME_MAX) return { ok: false, code: "FILE_NAME_TOO_LONG" };
  const byExt = BY_EXTENSION[extensionOf(file.name)];
  if (!byExt || byExt !== file.type) return { ok: false, code: "FILE_TYPE" };
  return { ok: true, mime: byExt };
}

/** The type the first bytes show: PDF (%PDF), PNG (89 50 4E 47) or JPEG (FF D8 FF). Null for anything else. */
export function sniffMime(bytes: Uint8Array): AllowedMime | null {
  if (bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return "application/pdf";
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

/**
 * A file name safe for a storage path: letters, numbers, dots, dashes and underscores only, accents removed, at most
 * 80 characters, the extension kept in lower case. "Mwalé ID (scan).PDF" -> "Mwale-ID-scan.pdf".
 */
export function safeFileName(name: string): string {
  const ext = extensionOf(name);
  const base = (ext ? name.trim().slice(0, -(ext.length + 1)) : name.trim())
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "");
  const keep = 80 - (ext ? ext.length + 1 : 0);
  const trimmed = (base || "document").slice(0, keep).replace(/[-.]+$/g, "") || "document";
  return ext ? `${trimmed}.${ext}` : trimmed;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** <user id>/<uuid>-<safe name>. The storage policy requires the first folder to be the uploader's own id. */
export function storagePath(userId: string, id: string, name: string): string {
  if (!UUID.test(userId) || !UUID.test(id)) throw new Error("storagePath: user id and file id must be UUIDs");
  return `${userId}/${id}-${safeFileName(name)}`;
}

/** "1.2 MB", "350 KB". */
export function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}
