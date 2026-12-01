import { describe, expect, it, vi } from "vitest";
import { USER_ID, fakeSupabase, type Call } from "@/test/fake-supabase";
import type { Client } from "@/server/applications";

vi.mock("server-only", () => ({}));

import { depositCard, myPayments, myReceipt, ownerPayments, paymentCounts } from "./payments";

const APP = "66666666-6666-4666-8666-666666666666";
const QUOTE = { listing_name: "Olympia Park Rooms", room_number: "4", bed_label: "A", amount_zmw: 1350, rent_unit: "month", hold_expires_at: "2026-12-01T10:00:00Z" };

function client(reply: (c: Call) => { data?: unknown } | undefined) {
  const fake = fakeSupabase("student", reply);
  return { fake, supabase: fake.client as unknown as Client };
}

describe("depositCard", () => {
  it("reads nothing for an application that is not accepted or approved", async () => {
    const { fake, supabase } = client(() => undefined);
    expect(await depositCard(supabase, USER_ID, { id: APP, status: "submitted" })).toBeNull();
    expect(fake.calls).toEqual([]);
  });

  it("uses the quote's hold as the deadline on an accepted application", async () => {
    const { fake, supabase } = client((c) => (c.rpc === "deposit_quote" ? { data: [QUOTE] } : { data: [] }));
    const out = await depositCard(supabase, USER_ID, { id: APP, status: "accepted" });
    expect(out).toEqual({
      quote: { listingName: "Olympia Park Rooms", roomNumber: "4", bedLabel: "A", amount: 1350, rentUnit: "month", holdExpiresAt: "2026-12-01T10:00:00Z" },
      paid: null,
      deadline: "2026-12-01T10:00:00Z",
    });
    expect(fake.calls.find((c) => c.rpc)?.payload).toEqual({ p_app: APP });
    // only the student's own deposits are read
    const pay = fake.calls.find((c) => c.table === "payments");
    expect(pay?.filters).toContain(`eq:"payer_id","${USER_ID}"`);
    expect(fake.calls.some((c) => c.table === "bookings")).toBe(false);
  });

  it("uses the booking's deposit date on an approved application and reports a paid deposit", async () => {
    const { supabase } = client((c) => {
      if (c.rpc === "deposit_quote") return { data: [{ ...QUOTE, hold_expires_at: null }] };
      if (c.table === "payments") return { data: [{ reference: "SIM-30901", status: "successful", created_at: "2026-11-30T08:00:00Z" }] };
      if (c.table === "bookings") return { data: { deposit_due_at: "2026-12-02T08:00:00Z" } };
      return undefined;
    });
    const out = await depositCard(supabase, USER_ID, { id: APP, status: "approved" });
    expect(out?.deadline).toBe("2026-12-02T08:00:00Z");
    expect(out?.paid).toEqual({ reference: "SIM-30901", at: "2026-11-30T08:00:00Z" });
  });
});

describe("myPayments", () => {
  it("reads only the student's own payments, newest first, and adds the application reference", async () => {
    const { fake, supabase } = client((c) => {
      if (c.table === "payments")
        return {
          data: [
            { id: "p1", reference: "SIM-30901", application_id: APP, booking_id: null, purpose: "deposit", amount_zmw: "1350.00", status: "successful", method: "Card (simulated)", created_at: "2026-11-30T08:00:00Z" },
          ],
        };
      if (c.table === "applications") return { data: [{ id: APP, reference: "APP-2026-0412" }] };
      return undefined;
    });
    const out = await myPayments(supabase, USER_ID);
    expect(out[0].amount_zmw).toBe(1350);
    expect(out[0].applicationReference).toBe("APP-2026-0412");
    const pay = fake.calls.find((c) => c.table === "payments");
    expect(pay?.filters).toContain(`eq:"payer_id","${USER_ID}"`);
    expect(pay?.filters).toContain(`order:"created_at",{"ascending":false}`);
  });

  it("shows an empty list without a second query", async () => {
    const { fake, supabase } = client(() => ({ data: [] }));
    expect(await myPayments(supabase, USER_ID)).toEqual([]);
    expect(fake.calls.some((c) => c.table === "applications")).toBe(false);
  });
});

describe("myReceipt", () => {
  const BOOKING = "12121212-1212-4212-8212-121212121212";
  const BED = "13131313-1313-4313-8313-131313131313";
  const ROOM = "14141414-1414-4414-8414-141414141414";
  const LISTING = "15151515-1515-4515-8515-151515151515";

  it("finds the student's own payment by reference and the bed it confirmed", async () => {
    const { fake, supabase } = client((c) => {
      if (c.table === "payments")
        return {
          data: { id: "p1", reference: "SIM-30901", application_id: APP, booking_id: BOOKING, purpose: "deposit", amount_zmw: 1350, status: "successful", method: "Mobile money (simulated)", created_at: "2026-11-30T08:00:00Z" },
        };
      if (c.table === "applications") return { data: [{ id: APP, reference: "APP-2026-0412" }] };
      if (c.table === "bookings") return { data: { bed_id: BED } };
      if (c.table === "beds" && c.filters.some((f) => f.includes("room_id"))) return { data: { id: BED, room_id: ROOM } };
      if (c.table === "beds") return { data: { id: BED, label: "A" } };
      if (c.table === "rooms") return { data: { id: ROOM, room_number: "4", room_type: "single", price_zmw: 1350, wing: null, listing_id: LISTING } };
      if (c.table === "listings") return { data: { id: LISTING, name: "Olympia Park Rooms", rent_unit: "month" } };
      return undefined;
    });
    const out = await myReceipt(supabase, USER_ID, "SIM-30901");
    expect(out?.place).toMatchObject({ listingName: "Olympia Park Rooms", roomNumber: "4", bedLabel: "A" });
    expect(out?.applicationReference).toBe("APP-2026-0412");
    const pay = fake.calls.find((c) => c.table === "payments");
    expect(pay?.filters).toEqual(expect.arrayContaining([`eq:"payer_id","${USER_ID}"`, `eq:"reference","SIM-30901"`]));
  });

  it("is null for a payment that is not the student's", async () => {
    const { fake, supabase } = client(() => undefined);
    expect(await myReceipt(supabase, USER_ID, "SIM-1")).toBeNull();
    expect(fake.calls).toHaveLength(1);
  });
});

describe("paymentCounts", () => {
  it("counts each status with head requests, so the row limit never cuts a total short", async () => {
    const { fake, supabase } = client((c) => {
      const status = c.filters.find((f) => f.startsWith('eq:"status"'));
      return { count: status?.includes("successful") ? 3 : status?.includes("pending") ? 1 : 0 } as { data?: unknown };
    });
    expect(await paymentCounts(supabase)).toEqual({ pending: 1, successful: 3, failed: 0, refunded: 0 });
    expect(fake.calls.filter((c) => c.table === "payments")).toHaveLength(4);
  });
});

describe("ownerPayments", () => {
  const LISTING = "77777777-7777-4777-8777-777777777777";
  const ROOM = "14141414-1414-4414-8414-141414141414";
  const BED = "13131313-1313-4313-8313-131313131313";
  const BOOKING = "12121212-1212-4212-8212-121212121212";
  const ROW = { id: "p-1", reference: "SIM-30905", application_id: APP, booking_id: BOOKING, purpose: "deposit", amount_zmw: "1350", status: "failed", method: "Card (simulated)", created_at: "2026-11-30T08:00:00Z", status_reason: "Not received by the owner" };

  it("reads the saved reason by name and returns it with the payment", async () => {
    const { fake, supabase } = client((c) => {
      if (c.table === "partners") return { data: [{ id: "p-1" }] };
      if (c.table === "listings") return { data: [{ id: LISTING, name: "Olympia Park Rooms" }] };
      if (c.table === "payments") return { data: [ROW] };
      if (c.table === "bookings") return { data: [{ id: BOOKING, bed_id: BED }] };
      if (c.table === "private_application_inbox") return { data: [] };
      if (c.table === "beds") return { data: [{ id: BED, label: "A", room_id: ROOM }] };
      if (c.table === "rooms") return { data: [{ id: ROOM, room_number: "4", listing_id: LISTING }] };
      return undefined;
    });
    const rows = await ownerPayments(supabase, USER_ID);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ reference: "SIM-30905", status: "failed", status_reason: "Not received by the owner", amount_zmw: 1350 });
    const columns = fake.calls.find((c) => c.table === "payments")?.columns ?? "";
    expect(columns).not.toContain("*");
    expect(columns.split(", ")).toContain("status_reason");
  });
});
