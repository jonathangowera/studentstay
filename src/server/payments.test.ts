import { describe, expect, it, vi } from "vitest";
import { USER_ID, fakeSupabase, type Call } from "@/test/fake-supabase";
import type { Client } from "@/server/applications";

vi.mock("server-only", () => ({}));

import { depositCard, myPayments } from "./payments";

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
