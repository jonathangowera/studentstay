import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, formOf, redirectTarget, type Call } from "@/test/fake-supabase";
import type { Role } from "@/lib/auth/roles";
import { bookingMessage } from "@/lib/bookings/rules";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import { cancelBookingAction, checkInAction, checkOutAction } from "./bookings";

const BOOKING = "55555555-5555-4555-8555-555555555555";
const BED = "66666666-6666-4666-8666-666666666666";
const LISTING = "77777777-7777-4777-8777-777777777777";
const BIZ = "88888888-8888-4888-8888-888888888888";
const OTHER_BIZ = "86868686-8686-4686-8686-868686868686";
const INST = "44444444-4444-4444-8444-444444444444";
const OTHER_INST = "45454545-4545-4545-8545-454545454545";

const BED_ROWS = [
  ["reserved", "available"],
  ["reserved", "blocked_for_maintenance"],
  ["reserved", "occupied"],
  ["occupied", "available"],
].map(([from_state, to_state]) => ({ machine: "bed", from_state, to_state }));

type Setup = {
  state?: string;
  bedState?: string;
  partnerId?: string;
  institutionId?: string | null;
  found?: boolean;
  other?: { start_date: string; end_date: string } | null;
  updated?: boolean;
  updateError?: unknown;
  rows?: typeof BED_ROWS;
};

function signIn(role: Role | null, s: Setup = {}, profile: Record<string, unknown> = {}) {
  const fake = fakeSupabase(
    role,
    (c: Call) => {
      if (c.table === "partners") return { data: [{ id: BIZ, business_name: "Demo Lettings" }] };
      if (c.table === "bookings" && c.filters.some((f) => f.startsWith(`eq:"id"`))) {
        if (s.found === false) return { data: null };
        return {
          data: {
            id: BOOKING,
            state: s.state ?? "reserved",
            start_date: "2027-01-12",
            end_date: "2027-06-30",
            beds: {
              id: BED,
              state: s.bedState ?? s.state ?? "reserved",
              rooms: { listing_id: LISTING, listings: { institution_id: s.institutionId === undefined ? null : s.institutionId, partner_id: s.partnerId ?? BIZ } },
            },
          },
        };
      }
      if (c.table === "bookings") return { data: s.other ? [{ id: "other", ...s.other }] : [] };
      if (c.table === "state_transitions") return { data: s.rows ?? BED_ROWS };
      if (c.table === "beds" && c.op === "update") return s.updateError ? { error: s.updateError } : { data: s.updated === false ? [] : [{ id: BED }] };
      return undefined;
    },
    profile,
  );
  current.client = fake.client;
  return fake;
}

const idle = { status: "idle" as const };
const ACTIONS = {
  check_in: () => checkInAction(idle, formOf({ booking_id: BOOKING })),
  check_out: () => checkOutAction(idle, formOf({ booking_id: BOOKING })),
  cancel: () => cancelBookingAction(idle, formOf({ booking_id: BOOKING, note: "Student did not arrive" })),
};
const bedUpdate = (fake: ReturnType<typeof signIn>) => fake.calls.find((c) => c.table === "beds" && c.op === "update");

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("booking actions refuse other roles", () => {
  it.each<Role>(["student", "technician", "system_admin"])("refuses a %s before any data is read", async (role) => {
    for (const act of Object.values(ACTIONS)) {
      const fake = signIn(role);
      expect(redirectTarget(await act().catch((e) => e))).toBe("/no-access");
      expect(fake.dataCalls()).toEqual([]);
    }
  });

  it("sends a signed-out visitor to sign in before any data is read", async () => {
    for (const act of Object.values(ACTIONS)) {
      const fake = signIn(null);
      expect(redirectTarget(await act().catch((e) => e))).toMatch(/^\/sign-in\?next=/);
      expect(fake.dataCalls()).toEqual([]);
    }
  });
});

describe("each action changes the bed, guarded on its state", () => {
  it("Check in: reserved to occupied", async () => {
    const fake = signIn("owner");
    expect(await ACTIONS.check_in()).toEqual({ status: "success", message: "Checked in. The bed is now occupied." });
    const u = bedUpdate(fake);
    expect(u?.payload).toEqual({ state: "occupied", state_note: null });
    expect(u?.filters).toEqual([`eq:"id","${BED}"`, `eq:"state","reserved"`]);
    // Never a write to bookings.
    expect(fake.calls.some((c) => c.table === "bookings" && c.op !== "select")).toBe(false);
  });

  it("Check out: occupied to available", async () => {
    const fake = signIn("owner", { state: "occupied" });
    expect((await ACTIONS.check_out()).status).toBe("success");
    const u = bedUpdate(fake);
    expect(u?.payload).toEqual({ state: "available", state_note: null });
    expect(u?.filters).toEqual([`eq:"id","${BED}"`, `eq:"state","occupied"`]);
  });

  it("Cancel: reserved to available, with the reason in the bed's note", async () => {
    const fake = signIn("owner");
    expect((await ACTIONS.cancel()).status).toBe("success");
    const u = bedUpdate(fake);
    expect(u?.payload).toEqual({ state: "available", state_note: "Student did not arrive" });
    expect(u?.filters).toEqual([`eq:"id","${BED}"`, `eq:"state","reserved"`]);
  });

  it("Cancel needs a reason, checked before anything is read", async () => {
    const fake = signIn("owner");
    const out = await cancelBookingAction(idle, formOf({ booking_id: BOOKING }));
    expect(out.fieldErrors?.note).toBe("Give a reason for cancelling.");
    expect(fake.dataCalls()).toEqual([]);
  });
});

describe("scope", () => {
  it("refuses another owner's booking without writing", async () => {
    const fake = signIn("owner", { partnerId: OTHER_BIZ });
    expect((await ACTIONS.check_in()).code).toBe("NOT_ALLOWED");
    expect(bedUpdate(fake)).toBeUndefined();
  });

  it("lets an administrator act on a hostel their institution runs", async () => {
    const fake = signIn("university_admin", { institutionId: INST }, { institution_id: INST });
    expect((await ACTIONS.check_in()).status).toBe("success");
    expect(bedUpdate(fake)).toBeDefined();
  });

  it("refuses an administrator a partnered private property or another institution's hostel", async () => {
    for (const institutionId of [null, OTHER_INST]) {
      const fake = signIn("university_admin", { institutionId }, { institution_id: INST });
      expect((await ACTIONS.check_in()).code).toBe("NOT_ALLOWED");
      expect(bedUpdate(fake)).toBeUndefined();
    }
  });

  it("refuses an administrator with no institution", async () => {
    const fake = signIn("university_admin", { institutionId: null }, { institution_id: null });
    expect((await ACTIONS.check_in()).code).toBe("NOT_ALLOWED");
    expect(bedUpdate(fake)).toBeUndefined();
  });

  it("says not found when the booking cannot be read", async () => {
    const fake = signIn("owner", { found: false });
    expect((await ACTIONS.check_in()).code).toBe("BOOKING_NOT_FOUND");
    expect(bedUpdate(fake)).toBeUndefined();
  });
});

describe("states", () => {
  it("refuses Check out on a reserved booking, and Check in on an occupied one", async () => {
    let fake = signIn("owner");
    expect((await ACTIONS.check_out()).code).toBe("INVALID_TRANSITION");
    expect(bedUpdate(fake)).toBeUndefined();
    fake = signIn("owner", { state: "occupied" });
    expect((await ACTIONS.check_in()).code).toBe("INVALID_TRANSITION");
    expect(bedUpdate(fake)).toBeUndefined();
  });

  it("refuses when the bed does not match the booking", async () => {
    const fake = signIn("owner", { state: "reserved", bedState: "blocked_for_maintenance" });
    expect((await ACTIONS.check_in()).code).toBe("INVALID_TRANSITION");
    expect(bedUpdate(fake)).toBeUndefined();
  });

  it("refuses when state_transitions does not allow the bed move", async () => {
    const fake = signIn("owner", { rows: [] });
    expect((await ACTIONS.check_in()).code).toBe("INVALID_TRANSITION");
    expect(bedUpdate(fake)).toBeUndefined();
  });

  it("reports a bed that changed in the meantime", async () => {
    signIn("owner", { updated: false });
    const out = await ACTIONS.check_in();
    expect(out.code).toBe("STATE_CHANGED");
    expect(out.message).toBe(bookingMessage("STATE_CHANGED"));
  });

  it("maps a database refusal with a reference", async () => {
    signIn("owner", { updateError: { code: "P0001", message: "INVALID_TRANSITION: reserved -> occupied" } });
    const out = await ACTIONS.check_in();
    expect(out.code).toBe("INVALID_TRANSITION");
    expect(out.errorRef).toMatch(/^REF-/);
  });
});

describe("another live booking on the same bed", () => {
  const other = { start_date: "2027-07-01", end_date: "2027-12-31" };

  it.each(["check_in", "cancel"] as const)("refuses %s and names the other booking's dates only", async (move) => {
    const fake = signIn("owner", { other });
    const out = await ACTIONS[move]();
    expect(out.code).toBe("BED_HAS_OTHER_BOOKING");
    expect(out.message).toBe("This bed has another live booking (1 Jul 2027 to 31 Dec 2027). Changing the bed would change that booking too, so nothing was saved.");
    expect(bedUpdate(fake)).toBeUndefined();
    const q = fake.calls.filter((c) => c.table === "bookings").at(-1);
    expect(q?.filters).toEqual([`eq:"bed_id","${BED}"`, `in:"state",["reserved","occupied"]`, `neq:"id","${BOOKING}"`, `order:"start_date",{"ascending":true}`, "limit:1"]);
  });

  it("does not block Check out", async () => {
    const fake = signIn("owner", { state: "occupied", other });
    expect((await ACTIONS.check_out()).status).toBe("success");
    expect(bedUpdate(fake)).toBeDefined();
  });
});
