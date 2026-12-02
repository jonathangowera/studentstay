import { describe, expect, it } from "vitest";
import { toFriendlyError } from "@/lib/errors";
import {
  CAPTION_MAX,
  PHOTO_LIMIT,
  PHOTO_MAX_BYTES,
  afterDelete,
  canAddPhoto,
  checkCaption,
  checkPhoto,
  checkPhotoBytes,
  inOrder,
  makeCover,
  moveDown,
  moveUp,
  normalise,
  pathInListing,
  photoAlt,
  photoMessage,
  photoPath,
  positionChanges,
  sniffImage,
  type Placement,
  type Positioned,
} from "./photos";
import { PHOTO_BUCKET, photoRemotePattern, publicPhotoUrl } from "./url";

const LISTING = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PHOTO = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0, 0, 0, 0]);
const RIFF_WAVE = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45]);

describe("checkPhoto", () => {
  it("accepts JPEG, PNG and WebP when the extension and type agree", () => {
    expect(checkPhoto({ name: "front.jpg", type: "image/jpeg", size: 10 })).toEqual({ ok: true, mime: "image/jpeg" });
    expect(checkPhoto({ name: "front.JPEG", type: "image/jpeg", size: 10 })).toEqual({ ok: true, mime: "image/jpeg" });
    expect(checkPhoto({ name: "room.png", type: "image/png", size: 10 })).toEqual({ ok: true, mime: "image/png" });
    expect(checkPhoto({ name: "yard.webp", type: "image/webp", size: 10 })).toEqual({ ok: true, mime: "image/webp" });
  });

  it("refuses a missing, empty, too large or wrongly typed file", () => {
    expect(checkPhoto(null)).toEqual({ ok: false, code: "FILE_MISSING" });
    expect(checkPhoto({ name: "a.jpg", type: "image/jpeg", size: 0 })).toEqual({
      ok: false,
      code: "FILE_EMPTY",
    });
    expect(checkPhoto({ name: "a.jpg", type: "image/jpeg", size: PHOTO_MAX_BYTES })).toEqual({ ok: true, mime: "image/jpeg" });
    expect(
      checkPhoto({
        name: "a.jpg",
        type: "image/jpeg",
        size: PHOTO_MAX_BYTES + 1,
      }),
    ).toEqual({ ok: false, code: "FILE_TOO_LARGE" });
    expect(checkPhoto({ name: "a.pdf", type: "application/pdf", size: 10 })).toEqual({ ok: false, code: "FILE_TYPE" });
    expect(checkPhoto({ name: "a.gif", type: "image/gif", size: 10 })).toEqual({
      ok: false,
      code: "FILE_TYPE",
    });
    expect(checkPhoto({ name: "a.jpg", type: "image/png", size: 10 })).toEqual({
      ok: false,
      code: "FILE_TYPE",
    });
    expect(checkPhoto({ name: "a", type: "image/png", size: 10 })).toEqual({
      ok: false,
      code: "FILE_TYPE",
    });
    expect(
      checkPhoto({
        name: `${"a".repeat(200)}.jpg`,
        type: "image/jpeg",
        size: 10,
      }),
    ).toEqual({ ok: false, code: "FILE_NAME_TOO_LONG" });
  });
});

describe("sniffImage and checkPhotoBytes", () => {
  it("reads the type from the first bytes", () => {
    expect(sniffImage(JPEG)).toBe("image/jpeg");
    expect(sniffImage(PNG)).toBe("image/png");
    expect(sniffImage(WEBP)).toBe("image/webp");
    expect(sniffImage(PDF)).toBeNull();
    expect(sniffImage(RIFF_WAVE)).toBeNull();
    expect(sniffImage(new Uint8Array([0x52, 0x49, 0x46, 0x46]))).toBeNull();
    expect(sniffImage(new Uint8Array())).toBeNull();
  });

  it("refuses a file whose first bytes do not match its name and type", () => {
    const file = { name: "front.jpg", type: "image/jpeg", size: 12 };
    expect(checkPhotoBytes(file, JPEG)).toEqual({
      ok: true,
      mime: "image/jpeg",
    });
    expect(checkPhotoBytes(file, PNG)).toEqual({
      ok: false,
      code: "FILE_TYPE",
    });
    expect(checkPhotoBytes(file, PDF)).toEqual({
      ok: false,
      code: "FILE_TYPE",
    });
    expect(checkPhotoBytes({ name: "yard.webp", type: "image/webp", size: 12 }, RIFF_WAVE)).toEqual({ ok: false, code: "FILE_TYPE" });
  });

  it("refuses more than 4 MB even when the reported size is smaller", () => {
    const big = new Uint8Array(PHOTO_MAX_BYTES + 1);
    big.set(JPEG);
    expect(checkPhotoBytes({ name: "front.jpg", type: "image/jpeg", size: 100 }, big)).toEqual({ ok: false, code: "FILE_TOO_LARGE" });
  });
});

describe("checkCaption and canAddPhoto", () => {
  it("trims, allows empty and refuses more than 140 characters", () => {
    expect(checkCaption("  Shared kitchen  ")).toEqual({
      ok: true,
      value: "Shared kitchen",
    });
    expect(checkCaption("")).toEqual({ ok: true, value: null });
    expect(checkCaption(null)).toEqual({ ok: true, value: null });
    expect(checkCaption("a".repeat(CAPTION_MAX))).toEqual({
      ok: true,
      value: "a".repeat(CAPTION_MAX),
    });
    expect(checkCaption("a".repeat(CAPTION_MAX + 1))).toEqual({
      ok: false,
      code: "CAPTION_TOO_LONG",
    });
  });

  it("allows at most 10 photos", () => {
    expect(PHOTO_LIMIT).toBe(10);
    expect(canAddPhoto(0)).toBe(true);
    expect(canAddPhoto(9)).toBe(true);
    expect(canAddPhoto(10)).toBe(false);
    expect(canAddPhoto(11)).toBe(false);
  });
});

describe("photoPath", () => {
  it("always starts with the listing id", () => {
    for (const mime of ["image/jpeg", "image/png", "image/webp"] as const) {
      const p = photoPath(LISTING, PHOTO, mime);
      expect(p.startsWith(`${LISTING}/`)).toBe(true);
      expect(pathInListing(p, LISTING)).toBe(true);
    }
    expect(photoPath(LISTING, PHOTO, "image/jpeg")).toBe(`${LISTING}/${PHOTO}.jpg`);
    expect(photoPath(LISTING.toUpperCase(), PHOTO, "image/webp")).toBe(`${LISTING}/${PHOTO}.webp`);
  });

  it("refuses anything that is not a UUID, so nothing typed can change the folder", () => {
    expect(() => photoPath("../other", PHOTO, "image/jpeg")).toThrow();
    expect(() => photoPath(LISTING, "../../x", "image/jpeg")).toThrow();
    expect(() => photoPath(`${LISTING}/x`, PHOTO, "image/jpeg")).toThrow();
    expect(() => photoPath(LISTING, PHOTO, "image/gif" as never)).toThrow();
  });

  it("knows when a path is outside the listing's folder", () => {
    expect(pathInListing(`${PHOTO}/${PHOTO}.jpg`, LISTING)).toBe(false);
    expect(pathInListing(`${LISTING}/x.jpg`, LISTING)).toBe(false);
  });
});

describe("publicPhotoUrl and photoRemotePattern", () => {
  const path = `${LISTING}/${PHOTO}.png`;

  it("builds the public address from the project URL and bucket", () => {
    expect(publicPhotoUrl("https://demo.supabase.co", path)).toBe(`https://demo.supabase.co/storage/v1/object/public/${PHOTO_BUCKET}/${path}`);
    expect(publicPhotoUrl("https://demo.supabase.co/", path)).toBe(`https://demo.supabase.co/storage/v1/object/public/listing-photos/${path}`);
  });

  it("gives nothing for a missing URL or a path that is not a photo path", () => {
    expect(publicPhotoUrl(undefined, path)).toBeNull();
    expect(publicPhotoUrl("not a url", path)).toBeNull();
    expect(publicPhotoUrl("https://demo.supabase.co", "../secret.png")).toBeNull();
    expect(publicPhotoUrl("https://demo.supabase.co", `${LISTING}/${PHOTO}.png?x=1`)).toBeNull();
  });

  it("allows only the public photo bucket on the project host", () => {
    expect(photoRemotePattern("https://demo.supabase.co")).toEqual({
      protocol: "https",
      hostname: "demo.supabase.co",
      port: "",
      pathname: "/storage/v1/object/public/listing-photos/**",
      search: "",
    });
    expect(photoRemotePattern(undefined)).toBeNull();
  });
});

describe("photoAlt", () => {
  it("uses the caption, or a numbered fallback", () => {
    expect(photoAlt("Shared kitchen", 0, "Riverside Hall")).toBe("Shared kitchen");
    expect(photoAlt(null, 1, "Riverside Hall")).toBe("Photo 2 of Riverside Hall");
    expect(photoAlt("   ", 0, "Riverside Hall")).toBe("Photo 1 of Riverside Hall");
  });
});

/** One cover (position 0) and positions 0 to n-1 with no gaps. */
function wellFormed(order: Placement[]) {
  expect(order.map((p) => p.position)).toEqual(order.map((_, i) => i));
  expect(order.filter((p) => p.position === 0)).toHaveLength(order.length ? 1 : 0);
  expect(new Set(order.map((p) => p.id)).size).toBe(order.length);
}

const photos: Positioned[] = [
  { id: "c", position: 4, created_at: "2026-12-01T10:00:00Z" },
  { id: "a", position: 0, created_at: "2026-12-01T08:00:00Z" },
  { id: "b", position: 2, created_at: "2026-12-01T09:00:00Z" },
  { id: "d", position: 4, created_at: "2026-12-01T11:00:00Z" },
];
const ids = (o: Placement[] | null) => o?.map((p) => p.id);

describe("order helpers", () => {
  it("orders by position, then upload time, and closes gaps", () => {
    expect(inOrder(photos).map((p) => p.id)).toEqual(["a", "b", "c", "d"]);
    const n = normalise(photos);
    expect(ids(n)).toEqual(["a", "b", "c", "d"]);
    wellFormed(n);
  });

  it("moves up and down by one, and stops at the ends", () => {
    expect(ids(moveUp(photos, "c"))).toEqual(["a", "c", "b", "d"]);
    expect(ids(moveDown(photos, "a"))).toEqual(["b", "a", "c", "d"]);
    expect(ids(moveUp(photos, "a"))).toEqual(["a", "b", "c", "d"]);
    expect(ids(moveDown(photos, "d"))).toEqual(["a", "b", "c", "d"]);
    expect(moveUp(photos, "zz")).toBeNull();
  });

  it("makes a photo the cover and keeps the rest in order", () => {
    expect(ids(makeCover(photos, "d"))).toEqual(["d", "a", "b", "c"]);
    expect(makeCover(photos, "d")![0]).toEqual({ id: "d", position: 0 });
  });

  it("closes up after a delete, and the next photo becomes the cover", () => {
    expect(ids(afterDelete(photos, "a"))).toEqual(["b", "c", "d"]);
    expect(afterDelete(photos, "a")[0]).toEqual({ id: "b", position: 0 });
    expect(afterDelete([{ id: "x", position: 0 }], "x")).toEqual([]);
  });

  it("always leaves one cover and no gaps, whatever the moves", () => {
    let current: Positioned[] = photos;
    const steps: ((p: Positioned[]) => Placement[] | null)[] = [
      (p) => moveDown(p, "a"),
      (p) => makeCover(p, "c"),
      (p) => afterDelete(p, "b"),
      (p) => moveUp(p, "d"),
      (p) => moveDown(p, "d"),
      (p) => afterDelete(p, "c"),
    ];
    for (const step of steps) {
      const next = step(current)!;
      wellFormed(next);
      current = next;
    }
    expect(ids(current as Placement[])).toEqual(["a", "d"]);
  });

  it("lists only the rows whose position changes", () => {
    const before: Positioned[] = [
      { id: "a", position: 0 },
      { id: "b", position: 1 },
      { id: "c", position: 2 },
    ];
    expect(positionChanges(before, moveDown(before, "a")!)).toEqual([
      { id: "b", position: 0 },
      { id: "a", position: 1 },
    ]);
    expect(positionChanges(before, normalise(before))).toEqual([]);
  });
});

describe("photoMessage", () => {
  it("has a plain message for the limit, sizes, types and refusals", () => {
    expect(photoMessage("PHOTO_LIMIT")).toContain("10 photos");
    expect(photoMessage("413")).toContain("too large");
    expect(photoMessage("FILE_TOO_LARGE")).toContain("4 MB");
    expect(photoMessage("415")).toContain("JPEG, PNG or WebP");
    expect(photoMessage("403")).toBe("You can only change photos of your own properties.");
    expect(photoMessage("42501")).toBe(photoMessage("403"));
    expect(photoMessage("FILE_LEFT")).toContain("cleaned up later");
    expect(photoMessage("SOMETHING_ELSE")).toBe("Something went wrong. Please try again.");
  });

  it("maps the database's PHOTO_LIMIT error", () => {
    expect(toFriendlyError({ message: "PHOTO_LIMIT", code: "P0001" }).code).toBe("PHOTO_LIMIT");
  });

  it("never uses an em dash or a word the project avoids", () => {
    const codes = [
      "FILE_MISSING",
      "FILE_EMPTY",
      "413",
      "415",
      "403",
      "CAPTION_TOO_LONG",
      "PHOTO_LIMIT",
      "UPLOAD_FAILED",
      "PHOTO_NOT_SAVED",
      "PHOTO_NOT_FOUND",
      "FILE_LEFT",
    ];
    for (const c of codes) expect(photoMessage(c)).not.toMatch(/—|\bsafe\b|\bsecure\b|\bguaranteed?\b|\bgenuine\b|\blegal\b/i);
  });
});
