import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, redirectTarget, type Call, type Reply } from "@/test/fake-supabase";
import type { Role } from "@/lib/auth/roles";
import { LISTING_EDIT_COLUMNS, LISTING_INSERT_COLUMNS, ROOM_INSERT_COLUMNS, createMessage } from "@/lib/listings/create";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import { addRoomAction, createListingAction, submitForReviewAction, updateListingAction } from "./owner-listings";

const NEW_ID = "77777777-7777-4777-8777-777777777777";
const BIZ = "88888888-8888-4888-8888-888888888888";
const BIZ2 = "89898989-8989-4989-8989-898989898989";
const OTHER_BIZ = "86868686-8686-4686-8686-868686868686";

type Setup = {
  businesses?: string[];
  insertError?: unknown;
  found?: boolean;
  /** The listing read before a write: whose business it belongs to, its state and rooms. */
  listing?: { partner_id?: string; moderation?: string; rooms?: number } | null;
  roomError?: unknown;
  updateError?: unknown;
  /** state_transitions rows for listing; default: draft to awaiting_moderation. */
  moves?: { from_state: string; to_state: string }[];
  rpcError?: unknown;
  over?: (c: Call) => Reply | undefined;
};

function signIn(role: Role | null, s: Setup = {}) {
  const fake = fakeSupabase(role, (c) => {
    const o = s.over?.(c);
    if (o) return o;
    if (c.table === "partners") return { data: (s.businesses ?? [BIZ]).map((id, i) => ({ id, business_name: `Demo Lettings ${i + 1}` })) };
    if (c.table === "listings" && c.op === "insert") return s.insertError ? { error: s.insertError } : { data: null };
    if (c.table === "listings" && c.op === "select" && c.columns === "id, partner_id, moderation, rooms(id)") {
      if (s.listing === null) return { data: null };
      const l = s.listing ?? {};
      return { data: { id: NEW_ID, partner_id: l.partner_id ?? BIZ, moderation: l.moderation ?? "draft", rooms: Array.from({ length: l.rooms ?? 0 }, (_, i) => ({ id: `r${i}` })) } };
    }
    if (c.table === "listings" && c.op === "select") return { data: s.found === false ? [] : [{ id: NEW_ID }] };
    if (c.table === "state_transitions") return { data: (s.moves ?? [{ from_state: "draft", to_state: "awaiting_moderation" }]).map((m) => ({ machine: "listing", ...m })) };
    if (c.rpc === "submit_listing_for_moderation") return s.rpcError ? { error: s.rpcError } : { data: null };
    if (c.table === "listings" && c.op === "update") return s.updateError ? { error: s.updateError } : { data: null };
    if (c.table === "rooms" && c.op === "insert") return s.roomError ? { error: s.roomError } : { data: null };
    return undefined;
  });
  current.client = fake.client;
  return fake;
}

function form(fields: Record<string, string | string[]>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of ([] as string[]).concat(v)) fd.append(k, x);
  return fd;
}

const GOOD = {
  name: "Kabulonga Garden Rooms",
  type: "private_rental",
  area: "Kabulonga",
  gender: "mixed",
  rent_unit: "month",
  facilities: ["wifi", "water"],
};
const idle = { status: "idle" as const };
const run = (fields: Record<string, string | string[]> = GOOD) => createListingAction(idle, form(fields)).catch((e: unknown) => e);

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("createListingAction refuses everyone but an owner", () => {
  it.each<Role>(["student", "university_admin", "technician", "system_admin"])("refuses a %s before any data is read", async (role) => {
    const fake = signIn(role);
    expect(redirectTarget(await run())).toBe("/no-access");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("sends a signed-out visitor to sign in before any data is read", async () => {
    const fake = signIn(null);
    expect(redirectTarget(await run())).toMatch(/^\/sign-in\?next=%2Fowner%2Flistings%2Fnew/);
    expect(fake.dataCalls()).toEqual([]);
  });
});

describe("createListingAction", () => {
  it("inserts a draft without RETURNING, looks up the newest draft and opens it", async () => {
    const fake = signIn("owner");
    expect(redirectTarget(await run())).toBe(`/owner/listings/${NEW_ID}?created=1`);
    const insert = fake.calls.find((c) => c.op === "insert");
    expect(insert?.table).toBe("listings");
    const payload = insert?.payload as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual([...LISTING_INSERT_COLUMNS].sort());
    expect(payload).not.toHaveProperty("moderation");
    expect(payload).not.toHaveProperty("institution_id");
    expect(payload).not.toHaveProperty("verification");
    expect(payload.partner_id).toBe(BIZ);
    const lookup = fake.calls.filter((c) => c.table === "listings" && c.op === "select").at(-1);
    expect(lookup?.columns).toBe("id");
    expect(lookup?.filters).toEqual([
      `eq:"partner_id","${BIZ}"`,
      `eq:"name","Kabulonga Garden Rooms"`,
      `eq:"moderation","draft"`,
      `order:"created_at",{"ascending":false}`,
      "limit:1",
    ]);
  });

  it("never sends moderation, verification or institution_id from the form", async () => {
    const fake = signIn("owner");
    await run({ ...GOOD, moderation: "published", verification: "verified", institution_id: BIZ });
    const payload = fake.calls.find((c) => c.op === "insert")?.payload as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual([...LISTING_INSERT_COLUMNS].sort());
  });

  it("sends an owner with no business to set one up, without inserting", async () => {
    const fake = signIn("owner", { businesses: [] });
    expect(redirectTarget(await run())).toBe("/owner/setup");
    expect(fake.calls.some((c) => c.op === "insert")).toBe(false);
  });

  it("refuses another owner's business when the owner has more than one", async () => {
    const fake = signIn("owner", { businesses: [BIZ, BIZ2] });
    const out = (await run({ ...GOOD, partner_id: OTHER_BIZ })) as { status: string; fieldErrors?: Record<string, string> };
    expect(out.status).toBe("error");
    expect(out.fieldErrors?.partner_id).toBe("Choose the business that runs this property.");
    expect(fake.calls.some((c) => c.op === "insert")).toBe(false);
  });

  it("keeps what was typed when the form has errors, and does not insert", async () => {
    const fake = signIn("owner");
    const out = (await run({ ...GOOD, name: "" })) as { values?: Record<string, unknown>; fieldErrors?: Record<string, string> };
    expect(out.fieldErrors?.name).toBe("Enter the property name.");
    expect(out.values?.area).toBe("Kabulonga");
    expect(out.values?.facilities).toEqual(["wifi", "water"]);
    expect(fake.calls.some((c) => c.op === "insert")).toBe(false);
  });

  it("shows a friendly message with a reference when the database refuses", async () => {
    signIn("owner", { insertError: { code: "42501", message: "new row violates row-level security policy" } });
    const out = (await run()) as { message?: string; errorRef?: string };
    expect(out.message).toBe(createMessage("NOT_ALLOWED"));
    expect(out.errorRef).toMatch(/^REF-/);
  });

  it("says the property may be saved when the new draft cannot be found", async () => {
    signIn("owner", { found: false });
    const out = (await run()) as { code?: string; message?: string };
    expect(out.code).toBe("SAVED_NOT_FOUND");
    expect(out.message).toBe(createMessage("SAVED_NOT_FOUND"));
  });
});

const ROOM = { listing_id: NEW_ID, room_number: "B-12", room_type: "double", floor: "1", wing: "", gender: "", price: "1350" };
const addRoom = (fields: Record<string, string> = ROOM) => addRoomAction(idle, form(fields)).catch((e: unknown) => e);

describe("addRoomAction", () => {
  it.each<Role>(["student", "university_admin", "technician", "system_admin"])("refuses a %s before any data is read", async (role) => {
    const fake = signIn(role);
    expect(redirectTarget(await addRoom())).toBe("/no-access");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("sends a signed-out visitor to sign in before any data is read", async () => {
    const fake = signIn(null);
    expect(redirectTarget(await addRoom())).toMatch(/^\/sign-in/);
    expect(fake.dataCalls()).toEqual([]);
  });

  it("inserts the room with capacity from the room type and never inserts beds", async () => {
    const fake = signIn("owner");
    const out = (await addRoom({ ...ROOM, capacity: "9" })) as { status: string; message?: string };
    expect(out).toEqual({ status: "success", message: "Room B-12 added: double room with 2 beds (A, B)." });
    const insert = fake.calls.find((c) => c.op === "insert");
    expect(insert?.table).toBe("rooms");
    expect(Object.keys(insert?.payload as object).sort()).toEqual([...ROOM_INSERT_COLUMNS].sort());
    expect((insert?.payload as { capacity: number }).capacity).toBe(2);
    expect(fake.calls.some((c) => c.table === "beds")).toBe(false);
  });

  it("checks the listing is the owner's own before the insert", async () => {
    const fake = signIn("owner");
    await addRoom();
    const order = fake.dataCalls().map((c) => `${c.table}:${c.op}`);
    expect(order).toEqual(["partners:select", "listings:select", "rooms:insert"]);
  });

  it("refuses another owner's listing without writing", async () => {
    const fake = signIn("owner", { listing: { partner_id: OTHER_BIZ } });
    const out = (await addRoom()) as { code?: string; message?: string };
    expect(out.code).toBe("NOT_ALLOWED");
    expect(out.message).toBe(createMessage("NOT_ALLOWED"));
    expect(fake.calls.some((c) => c.op === "insert")).toBe(false);
  });

  it("refuses a listing it cannot read", async () => {
    const fake = signIn("owner", { listing: null });
    expect(((await addRoom()) as { code?: string }).code).toBe("NOT_ALLOWED");
    expect(fake.calls.some((c) => c.op === "insert")).toBe(false);
  });

  it("shows a duplicate room number on the room number field", async () => {
    signIn("owner", { roomError: { code: "23505", message: 'duplicate key value violates unique constraint "rooms_listing_id_room_number_key"' } });
    const out = (await addRoom()) as { code?: string; fieldErrors?: Record<string, string>; errorRef?: string };
    expect(out.code).toBe("ROOM_NUMBER_TAKEN");
    expect(out.fieldErrors?.room_number).toBe(createMessage("ROOM_NUMBER_TAKEN"));
    expect(out.errorRef).toMatch(/^REF-/);
  });

  it("checks the form before reading anything", async () => {
    const fake = signIn("owner");
    const out = (await addRoom({ ...ROOM, price: "0" })) as { fieldErrors?: Record<string, string> };
    expect(out.fieldErrors?.price).toBe("Enter an amount greater than K0.");
    expect(fake.dataCalls()).toEqual([]);
  });
});

const EDIT = { ...GOOD, listing_id: NEW_ID };
const edit = (fields: Record<string, string | string[]> = EDIT) => updateListingAction(idle, form(fields)).catch((e: unknown) => e);

describe("updateListingAction", () => {
  it.each<Role>(["student", "university_admin", "technician", "system_admin"])("refuses a %s before any data is read", async (role) => {
    const fake = signIn(role);
    expect(redirectTarget(await edit())).toBe("/no-access");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("sends a signed-out visitor to sign in before any data is read", async () => {
    const fake = signIn(null);
    expect(redirectTarget(await edit())).toMatch(/^\/sign-in/);
    expect(fake.dataCalls()).toEqual([]);
  });

  it("updates only the update-able columns, never type, partner, moderation or the price unit", async () => {
    const fake = signIn("owner", { listing: { moderation: "published" } });
    const out = await edit({ ...EDIT, type: "university_hostel", partner_id: OTHER_BIZ, moderation: "draft", rent_unit: "term", institution_id: BIZ });
    expect(out).toEqual({ status: "success", message: "Details saved." });
    const update = fake.calls.find((c) => c.op === "update");
    expect(update?.table).toBe("listings");
    expect(Object.keys(update?.payload as object).sort()).toEqual([...LISTING_EDIT_COLUMNS].sort());
    expect(update?.filters).toEqual([`eq:"id","${NEW_ID}"`]);
  });

  it("refuses another owner's listing without writing", async () => {
    const fake = signIn("owner", { listing: { partner_id: OTHER_BIZ } });
    expect(((await edit()) as { code?: string }).code).toBe("NOT_ALLOWED");
    expect(fake.calls.some((c) => c.op === "update")).toBe(false);
  });

  it("shows a friendly message with a reference when the database refuses", async () => {
    signIn("owner", { updateError: { code: "23514", message: "check constraint" } });
    const out = (await edit()) as { message?: string; errorRef?: string };
    expect(out.message).toBe(createMessage("23514"));
    expect(out.errorRef).toMatch(/^REF-/);
  });
});

const submit = (id = NEW_ID) => submitForReviewAction(idle, form({ listing_id: id })).catch((e: unknown) => e);
const rpcCalled = (fake: ReturnType<typeof signIn>) => fake.calls.some((c) => c.rpc === "submit_listing_for_moderation");

describe("submitForReviewAction", () => {
  it.each<Role>(["student", "university_admin", "technician", "system_admin"])("refuses a %s before any data is read", async (role) => {
    const fake = signIn(role);
    expect(redirectTarget(await submit())).toBe("/no-access");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("sends a signed-out visitor to sign in before any data is read", async () => {
    const fake = signIn(null);
    expect(redirectTarget(await submit())).toMatch(/^\/sign-in/);
    expect(fake.dataCalls()).toEqual([]);
  });

  it("submits the owner's draft with rooms through submit_listing_for_moderation", async () => {
    const fake = signIn("owner", { listing: { rooms: 2 } });
    const out = (await submit()) as { status: string; message?: string };
    expect(out.status).toBe("success");
    expect(out.message).toMatch(/^Submitted for review/);
    expect(fake.calls.find((c) => c.rpc)?.payload).toEqual({ p_listing: NEW_ID });
    // The owner's own listing and the allowed move are checked before the call.
    expect(fake.dataCalls().map((c) => c.table ?? c.rpc)).toEqual(["partners", "listings", "state_transitions", "submit_listing_for_moderation"]);
  });

  it("refuses a draft with no rooms", async () => {
    const fake = signIn("owner", { listing: { rooms: 0 } });
    const out = (await submit()) as { code?: string; message?: string };
    expect(out.code).toBe("NO_ROOMS");
    expect(out.message).toBe(createMessage("NO_ROOMS"));
    expect(rpcCalled(fake)).toBe(false);
  });

  it("refuses when state_transitions does not allow the move", async () => {
    const fake = signIn("owner", { listing: { rooms: 2 }, moves: [] });
    expect(((await submit()) as { code?: string }).code).toBe("INVALID_TRANSITION");
    expect(rpcCalled(fake)).toBe(false);
  });

  it("refuses a listing that is not a draft", async () => {
    const fake = signIn("owner", { listing: { rooms: 2, moderation: "awaiting_moderation" } });
    expect(((await submit()) as { code?: string }).code).toBe("INVALID_TRANSITION");
    expect(rpcCalled(fake)).toBe(false);
  });

  it("refuses another owner's listing without calling the database function", async () => {
    const fake = signIn("owner", { listing: { rooms: 2, partner_id: OTHER_BIZ } });
    expect(((await submit()) as { code?: string }).code).toBe("NOT_ALLOWED");
    expect(rpcCalled(fake)).toBe(false);
  });

  it("maps a refusal from the database function", async () => {
    signIn("owner", { listing: { rooms: 2 }, rpcError: { code: "42501", message: "NOT_ALLOWED" } });
    const out = (await submit()) as { code?: string; message?: string; errorRef?: string };
    expect(out.code).toBe("NOT_ALLOWED");
    expect(out.message).toBe(createMessage("NOT_ALLOWED"));
    expect(out.errorRef).toMatch(/^REF-/);
  });

  it("refuses a bad listing id before reading anything", async () => {
    const fake = signIn("owner");
    expect(((await submit("nope")) as { code?: string }).code).toBe("BAD_INPUT");
    expect(fake.dataCalls()).toEqual([]);
  });
});
