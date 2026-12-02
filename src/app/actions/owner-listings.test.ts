import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, redirectTarget, type Call, type Reply } from "@/test/fake-supabase";
import type { Role } from "@/lib/auth/roles";
import { LISTING_INSERT_COLUMNS, createMessage } from "@/lib/listings/create";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import { createListingAction } from "./owner-listings";

const NEW_ID = "77777777-7777-4777-8777-777777777777";
const BIZ = "88888888-8888-4888-8888-888888888888";
const BIZ2 = "89898989-8989-4989-8989-898989898989";
const OTHER_BIZ = "86868686-8686-4686-8686-868686868686";

type Setup = { businesses?: string[]; insertError?: unknown; found?: boolean; over?: (c: Call) => Reply | undefined };

function signIn(role: Role | null, s: Setup = {}) {
  const fake = fakeSupabase(role, (c) => {
    const o = s.over?.(c);
    if (o) return o;
    if (c.table === "partners") return { data: (s.businesses ?? [BIZ]).map((id, i) => ({ id, business_name: `Demo Lettings ${i + 1}` })) };
    if (c.table === "listings" && c.op === "insert") return s.insertError ? { error: s.insertError } : { data: null };
    if (c.table === "listings" && c.op === "select") return { data: s.found === false ? [] : [{ id: NEW_ID }] };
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
