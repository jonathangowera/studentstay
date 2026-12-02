import { beforeEach, describe, expect, it, vi } from "vitest";
import { USER_ID, fakeSupabase, redirectTarget, type Call } from "@/test/fake-supabase";
import type { Role } from "@/lib/auth/roles";
import { PHOTO_MAX_BYTES, photoMessage } from "@/lib/photos/photos";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import { captionPhotoAction, deletePhotoAction, movePhotoAction, uploadPhotoAction } from "./photos";

const LISTING = "77777777-7777-4777-8777-777777777777";
const OTHER_BIZ = "66666666-6666-4666-8666-666666666666";
const BIZ = "88888888-8888-4888-8888-888888888888";
const pid = (n: number) => `${n}${n}${n}${n}${n}${n}${n}${n}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`;
const photo = (n: number, position: number) => ({
  id: pid(n),
  listing_id: LISTING,
  storage_path: `${LISTING}/${pid(n)}.jpg`,
  caption: null,
  position,
  created_at: `2026-12-01T0${n}:00:00Z`,
});
const THREE = [photo(1, 0), photo(2, 1), photo(3, 2)];

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

type Setup = {
  partner?: string;
  photos?: ReturnType<typeof photo>[];
  uploadError?: unknown;
  insertError?: unknown;
  removed?: unknown[] | null;
  removeError?: unknown;
  deleted?: unknown[];
  updated?: unknown[];
};

function signIn(role: Role | null, s: Setup = {}) {
  const fake = fakeSupabase(role, (c: Call) => {
    if (c.table === "partners") return { data: [{ id: BIZ, business_name: "Demo Lettings" }] };
    if (c.table === "listings") return { data: { id: LISTING, partner_id: s.partner ?? BIZ, moderation: "draft", rooms: [] } };
    if (c.table === "listing_photos" && c.op === "select") return { data: s.photos ?? THREE };
    if (c.table === "listing_photos" && c.op === "insert") return s.insertError ? { error: s.insertError } : {};
    if (c.table === "listing_photos" && c.op === "update") return { data: s.updated ?? [{ id: "x" }] };
    if (c.table === "listing_photos" && c.op === "delete") return { data: s.deleted ?? [{ id: "x" }] };
    if (c.storage && c.op === "upload") return s.uploadError ? { error: s.uploadError } : { data: { path: "x" } };
    if (c.storage && c.op === "remove") return s.removeError ? { error: s.removeError } : { data: s.removed === undefined ? [{ name: "x" }] : s.removed };
    return undefined;
  });
  current.client = fake.client;
  return fake;
}

function form(fields: Record<string, string>, file?: { name: string; type: string; bytes?: Uint8Array; size?: number } | null) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  if (file) {
    const body = new Uint8Array(file.size ?? (file.bytes ?? JPEG).length);
    body.set(file.bytes ?? JPEG);
    fd.set("file", new File([body as Uint8Array<ArrayBuffer>], file.name, { type: file.type }));
  }
  return fd;
}

const idle = { status: "idle" as const };
const catchIt = (p: Promise<unknown>) => p.catch((e: unknown) => e);
const upload = (fields: Record<string, string> = {}, file: Parameters<typeof form>[1] = { name: "Front.jpg", type: "image/jpeg" }) =>
  catchIt(uploadPhotoAction(idle, form({ listing_id: LISTING, caption: "Front of the building", ...fields }, file)));
const caption = (fields: Record<string, string> = {}) =>
  catchIt(captionPhotoAction(idle, form({ listing_id: LISTING, photo_id: pid(2), caption: "Shared kitchen", ...fields })));
const move = (m: string, id = pid(2)) => catchIt(movePhotoAction(idle, form({ listing_id: LISTING, photo_id: id, move: m })));
const remove = (id = pid(1)) => catchIt(deletePhotoAction(idle, form({ listing_id: LISTING, photo_id: id })));

const ACTIONS = { upload: () => upload(), caption: () => caption(), move: () => move("up"), delete: () => remove() };
const writes = (f: ReturnType<typeof signIn>) => f.calls.filter((c) => (c.table === "listing_photos" && c.op !== "select") || c.storage);
const positions = (f: ReturnType<typeof signIn>) =>
  f.calls.filter((c) => c.table === "listing_photos" && c.op === "update").map((c) => [c.filters[0], (c.payload as { position: number }).position]);

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe.each(Object.entries(ACTIONS))("%s refuses everyone but an owner", (_name, run) => {
  it.each<Role>(["student", "university_admin", "technician", "system_admin"])("refuses a %s before any data is read", async (role) => {
    const fake = signIn(role);
    expect(redirectTarget(await run())).toBe("/no-access");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("sends a signed-out visitor to sign in before any data is read", async () => {
    const fake = signIn(null);
    expect(redirectTarget(await run())).toBe(`/sign-in?next=${encodeURIComponent(`/owner/listings/${LISTING}`)}`);
    expect(fake.dataCalls()).toEqual([]);
  });

  it("refuses another owner's listing and writes nothing", async () => {
    const fake = signIn("owner", { partner: OTHER_BIZ });
    expect(await run()).toMatchObject({ status: "error", code: "NOT_ALLOWED", message: photoMessage("NOT_ALLOWED") });
    expect(writes(fake)).toEqual([]);
  });
});

describe("uploadPhotoAction", () => {
  it("uploads into the listing's folder, then inserts the row last in the order", async () => {
    const fake = signIn("owner");
    expect(await upload()).toEqual({ status: "success", message: "Photo added." });
    const up = fake.calls.find((c) => c.storage && c.op === "upload")!;
    expect(up.storage).toBe("listing-photos");
    const path = (up.payload as { path: string }).path;
    expect(path.startsWith(`${LISTING}/`)).toBe(true);
    expect(path).toMatch(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/);
    expect(up.payload).toMatchObject({ options: { contentType: "image/jpeg", upsert: false } });
    const ins = fake.calls.find((c) => c.table === "listing_photos" && c.op === "insert")!;
    expect(ins.payload).toEqual({ listing_id: LISTING, storage_path: path, caption: "Front of the building", position: 3, created_by: USER_ID });
    expect(fake.calls.indexOf(up)).toBeLessThan(fake.calls.indexOf(ins));
  });

  it("makes the first photo the cover", async () => {
    const fake = signIn("owner", { photos: [] });
    expect(await upload({ caption: "" })).toEqual({ status: "success", message: "Photo added. It is the cover photo." });
    expect(fake.calls.find((c) => c.op === "insert")?.payload).toMatchObject({ position: 0, caption: null });
  });

  it("refuses an 11th photo before anything is uploaded", async () => {
    const ten = Array.from({ length: 10 }, (_, i) => photo(i, i));
    const fake = signIn("owner", { photos: ten });
    expect(await upload()).toMatchObject({ status: "error", code: "PHOTO_LIMIT" });
    expect(writes(fake)).toEqual([]);
  });

  it("refuses a file over 4 MB before anything is read or uploaded", async () => {
    const fake = signIn("owner");
    expect(await upload({}, { name: "big.jpg", type: "image/jpeg", size: PHOTO_MAX_BYTES + 1 })).toMatchObject({ status: "error", code: "FILE_TOO_LARGE" });
    expect(fake.dataCalls()).toEqual([]);
  });

  it("refuses wrong first bytes before anything is read or uploaded", async () => {
    const fake = signIn("owner");
    expect(await upload({}, { name: "front.jpg", type: "image/jpeg", bytes: PNG })).toMatchObject({ status: "error", code: "FILE_TYPE" });
    expect(await upload({}, { name: "notes.txt", type: "text/plain", bytes: new TextEncoder().encode("hello world!") })).toMatchObject({ code: "FILE_TYPE" });
    expect(fake.dataCalls()).toEqual([]);
  });

  it("refuses a missing file or a long caption", async () => {
    signIn("owner");
    expect(await upload({}, null)).toMatchObject({ status: "error", code: "FILE_MISSING" });
    expect(await upload({ caption: "a".repeat(141) })).toMatchObject({ status: "error", code: "CAPTION_TOO_LONG" });
  });

  it("reports a storage refusal with a reference and inserts nothing", async () => {
    const fake = signIn("owner", { uploadError: { statusCode: "413", message: "Payload too large" } });
    expect(await upload()).toMatchObject({ status: "error", code: "FILE_TOO_LARGE", errorRef: expect.stringMatching(/^REF-/) });
    expect(fake.calls.some((c) => c.op === "insert")).toBe(false);
  });

  it("removes the uploaded file when the row cannot be inserted", async () => {
    const fake = signIn("owner", { insertError: { message: "PHOTO_LIMIT", code: "P0001" } });
    expect(await upload()).toMatchObject({ status: "error", code: "PHOTO_LIMIT", errorRef: expect.stringMatching(/^REF-/) });
    const up = fake.calls.find((c) => c.op === "upload")!;
    const rm = fake.calls.find((c) => c.op === "remove")!;
    expect(rm.payload).toEqual({ paths: [(up.payload as { path: string }).path] });
  });

  it("still answers plainly when the leftover file cannot be removed", async () => {
    signIn("owner", { insertError: { message: "boom", code: "XX000" }, removed: [] });
    expect(await upload()).toMatchObject({ status: "error", code: "PHOTO_NOT_SAVED", message: photoMessage("PHOTO_NOT_SAVED") });
  });
});

describe("captionPhotoAction", () => {
  it("updates the caption only, inside the listing", async () => {
    const fake = signIn("owner");
    expect(await caption()).toEqual({ status: "success", message: "Caption saved." });
    const u = fake.calls.find((c) => c.op === "update")!;
    expect(u.payload).toEqual({ caption: "Shared kitchen" });
    expect(u.filters).toEqual([`eq:"id","${pid(2)}"`, `eq:"listing_id","${LISTING}"`]);
  });

  it("says when the photo is gone", async () => {
    signIn("owner", { updated: [] });
    expect(await caption({ caption: "" })).toMatchObject({ status: "error", code: "PHOTO_NOT_FOUND" });
  });
});

describe("movePhotoAction", () => {
  it("moves up by writing position only on the two rows that change", async () => {
    const fake = signIn("owner");
    expect(await move("up")).toEqual({ status: "success", message: "Photo moved up." });
    expect(positions(fake)).toEqual([
      [`eq:"id","${pid(2)}"`, 0],
      [`eq:"id","${pid(1)}"`, 1],
    ]);
    for (const c of fake.calls.filter((c) => c.op === "update")) expect(Object.keys(c.payload as object)).toEqual(["position"]);
  });

  it("makes a cover and leaves one cover with no gaps", async () => {
    const fake = signIn("owner");
    await move("cover", pid(3));
    expect(positions(fake)).toEqual([
      [`eq:"id","${pid(3)}"`, 0],
      [`eq:"id","${pid(1)}"`, 1],
      [`eq:"id","${pid(2)}"`, 2],
    ]);
  });

  it("writes nothing when the photo is already last", async () => {
    const fake = signIn("owner");
    expect(await move("down", pid(3))).toMatchObject({ status: "success" });
    expect(positions(fake)).toEqual([]);
  });

  it("refuses an unknown move or photo", async () => {
    signIn("owner");
    expect(await move("sideways")).toMatchObject({ status: "error", code: "BAD_INPUT" });
    expect(await move("up", pid(9))).toMatchObject({ status: "error", code: "PHOTO_NOT_FOUND" });
  });
});

describe("deletePhotoAction", () => {
  it("deletes the row, then the file, then closes the gap", async () => {
    const fake = signIn("owner");
    expect(await remove()).toEqual({ status: "success", message: "Photo deleted." });
    const del = fake.calls.find((c) => c.op === "delete")!;
    const rm = fake.calls.find((c) => c.op === "remove")!;
    expect(del.filters).toEqual([`eq:"id","${pid(1)}"`, `eq:"listing_id","${LISTING}"`]);
    expect(rm.payload).toEqual({ paths: [`${LISTING}/${pid(1)}.jpg`] });
    expect(fake.calls.indexOf(del)).toBeLessThan(fake.calls.indexOf(rm));
    // The next photo becomes the cover and nothing is left with a gap.
    expect(positions(fake)).toEqual([
      [`eq:"id","${pid(2)}"`, 0],
      [`eq:"id","${pid(3)}"`, 1],
    ]);
  });

  it("says the file will be cleaned up later when storage removes nothing", async () => {
    signIn("owner", { removed: [] });
    expect(await remove()).toEqual({ status: "success", code: "FILE_LEFT", message: photoMessage("FILE_LEFT") });
    signIn("owner", { removeError: { statusCode: "403", message: "Unauthorized" } });
    expect(await remove()).toMatchObject({ code: "FILE_LEFT" });
  });

  it("removes no file when the row was not deleted", async () => {
    const fake = signIn("owner", { deleted: [] });
    expect(await remove()).toMatchObject({ status: "error", code: "PHOTO_NOT_FOUND" });
    expect(fake.calls.some((c) => c.op === "remove")).toBe(false);
  });

  it("refuses a photo that is not on this listing", async () => {
    const fake = signIn("owner");
    expect(await remove(pid(9))).toMatchObject({ status: "error", code: "PHOTO_NOT_FOUND" });
    expect(writes(fake)).toEqual([]);
  });
});
