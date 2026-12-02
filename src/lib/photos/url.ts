/**
 * Where a property photo lives on the web. No imports, so next.config.ts can use it too.
 * The bucket is public: a photo's address is the project URL, the bucket name and the storage path.
 */
export const PHOTO_BUCKET = "listing-photos";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** <listing id>/<random id>.<ext>, exactly as photoPath builds it. */
export const PHOTO_PATH = new RegExp(`^${UUID}/${UUID}\\.(jpg|png|webp)$`, "i");

function baseUrl(projectUrl: string | null | undefined): URL | null {
  if (!projectUrl) return null;
  try {
    const u = new URL(projectUrl.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u : null;
  } catch {
    return null;
  }
}

/** The public address of one photo, or null when the project URL is missing or the path is not a photo path. */
export function publicPhotoUrl(projectUrl: string | null | undefined, path: string): string | null {
  const base = baseUrl(projectUrl);
  if (!base || !PHOTO_PATH.test(path)) return null;
  return `${base.origin}/storage/v1/object/public/${PHOTO_BUCKET}/${path}`;
}

/**
 * The one remote image pattern next/image allows: the project's own host, the public photo bucket only, no query
 * string. Null when the project URL is missing, so no remote image is allowed at all.
 */
export function photoRemotePattern(projectUrl: string | null | undefined): {
  protocol: "https" | "http";
  hostname: string;
  port: string;
  pathname: string;
  search: string;
} | null {
  const base = baseUrl(projectUrl);
  if (!base) return null;
  return {
    protocol: base.protocol === "http:" ? "http" : "https",
    hostname: base.hostname,
    port: base.port,
    pathname: `/storage/v1/object/public/${PHOTO_BUCKET}/**`,
    search: "",
  };
}
