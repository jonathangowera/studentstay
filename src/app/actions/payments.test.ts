import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, formOf, redirectTarget, type Call, type Reply } from "@/test/fake-supabase";
import type { Role } from "@/lib/auth/roles";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import { markPaymentAction, payDepositAction } from "./payments";

const APP_ID = "66666666-6666-4666-8666-666666666666";
const APP = { id: APP_ID, reference: "APP-2026-0412", status: "accepted", budget_zmw: 1500 };
const FUTURE = new Date(Date.now() + 3_600_000).toISOString();
const PAST = new Date(Date.now() - 60_000).toISOString();
const QUOTE = { listing_name: "Olympia Park Rooms", room_number: "4", bed_label: "A", amount_zmw: 1350, rent_unit: "month", hold_expires_at: FUTURE };

type Setup = { app?: unknown; quote?: unknown[]; deposits?: unknown[]; record?: Reply };

function signIn(role: Role | null, s: Setup = {}) {
  const fake = fakeSupabase(role, (c: Call) => {
    if (c.table === "applications") return { data: "app" in s ? s.app : APP };
    if (c.rpc === "deposit_quote") return { data: s.quote ?? [QUOTE] };
    if (c.table === "payments") return { data: s.deposits ?? [] };
    if (c.rpc === "record_simulated_payment") return s.record ?? { data: { reference: "SIM-30901", amount_zmw: 1350 } };
    return undefined;
  });
  current.client = fake.client;
  return fake;
}

const idle = { status: "idle" as const };
const pay = (extra: Record<string, string> = {}) => formOf({ reference: "APP-2026-0412", method: "mobile_money", ...extra });
const recorded = (fake: ReturnType<typeof signIn>) => fake.calls.find((c) => c.rpc === "record_simulated_payment");

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe("payDepositAction", () => {
  it.each<Role>(["owner", "university_admin", "technician", "system_admin"])("refuses a %s before any data is read", async (role) => {
    const fake = signIn(role);
    const err = await payDepositAction(idle, pay()).catch((e) => e);
    expect(redirectTarget(err)).toBe("/no-access");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("sends a signed-out visitor to sign in before any data is read", async () => {
    const fake = signIn(null);
    const err = await payDepositAction(idle, pay()).catch((e) => e);
    expect(redirectTarget(err)).toMatch(/^\/sign-in\?next=/);
    expect(fake.dataCalls()).toEqual([]);
  });

  it("pays the QUOTED amount, never one from the form, and opens the receipt", async () => {
    const fake = signIn("student");
    const err = await payDepositAction(idle, pay({ amount: "1", p_amount: "1", method: "card" })).catch((e) => e);
    expect(redirectTarget(err)).toBe("/student/payments/SIM-30901?paid=1");
    expect(recorded(fake)?.payload).toEqual({ p_app: APP_ID, p_purpose: "deposit", p_amount: 1350, p_method: "Card (simulated)" });
    // the quote is read before paying
    const order = fake.dataCalls().map((c) => c.rpc ?? c.table);
    expect(order.indexOf("deposit_quote")).toBeLessThan(order.indexOf("record_simulated_payment"));
  });

  it("reads only the student's own application", async () => {
    const fake = signIn("student");
    await payDepositAction(idle, pay()).catch((e) => e);
    const app = fake.calls.find((c) => c.table === "applications");
    expect(app?.filters.some((f) => f.startsWith('eq:"student_id"'))).toBe(true);
  });

  it("needs a method from the list and reads nothing without one", async () => {
    const fake = signIn("student");
    const out = await payDepositAction(idle, pay({ method: "bank_transfer" }));
    expect(out.fieldErrors?.method).toBe("Choose Mobile money or Card.");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("refuses a second deposit", async () => {
    const fake = signIn("student", { deposits: [{ reference: "SIM-30900", status: "successful", created_at: PAST }] });
    const out = await payDepositAction(idle, pay());
    expect(out.code).toBe("ALREADY_PAID");
    expect(out.message).toMatch(/already paid/);
    expect(recorded(fake)).toBeUndefined();
  });

  it("refuses once the hold has expired", async () => {
    const fake = signIn("student", { quote: [{ ...QUOTE, hold_expires_at: PAST }] });
    const out = await payDepositAction(idle, pay());
    expect(out.code).toBe("HOLD_EXPIRED");
    expect(recorded(fake)).toBeUndefined();
  });

  it("refuses when there is nothing to pay", async () => {
    const fake = signIn("student", { quote: [] });
    expect((await payDepositAction(idle, pay())).code).toBe("NO_QUOTE");
    expect(recorded(fake)).toBeUndefined();
  });

  it("says when the application is not the student's", async () => {
    const fake = signIn("student", { app: null });
    expect((await payDepositAction(idle, pay())).code).toBe("APPLICATION_NOT_FOUND");
    expect(fake.calls.some((c) => c.rpc)).toBe(false);
  });

  it("maps a database refusal to a friendly message with a reference", async () => {
    signIn("student", { record: { error: { message: "BED_UNAVAILABLE: this bed is no longer free", code: "P0001" } } });
    const out = await payDepositAction(idle, pay());
    expect(out.code).toBe("BED_UNAVAILABLE");
    expect(out.message).toBe("That bed is no longer free. Nothing was paid.");
    expect(out.errorRef).toMatch(/^REF-/);
  });

  it.each([
    ["ALREADY_PAID raised by record_simulated_payment", { message: "ALREADY_PAID", code: "P0001" }],
    [
      "a unique violation on the one-successful-deposit index",
      { message: 'duplicate key value violates unique constraint "payments_one_successful_deposit"', code: "23505", details: "Key (application_id)=(...) already exists." },
    ],
  ])("maps %s to the already paid message", async (_name, error) => {
    // The app-level check passes (no deposit seen yet), and the database refuses the second deposit.
    const fake = signIn("student", { record: { error } });
    const out = await payDepositAction(idle, pay());
    expect(fake.calls.find((c) => c.table === "payments")).toBeDefined();
    expect(out.code).toBe("ALREADY_PAID");
    expect(out.message).toBe("This deposit is already paid. Your receipt is in Payments.");
    expect(out.errorRef).toMatch(/^REF-/);
  });

  it("keeps the general message for a unique violation on anything else", async () => {
    signIn("student", { record: { error: { message: 'duplicate key value violates unique constraint "bookings_pkey"', code: "23505" } } });
    const out = await payDepositAction(idle, pay());
    expect(out.code).toBe("23505");
    expect(out.message).not.toMatch(/already paid/);
  });

  it("maps NOT_ALLOWED from the database", async () => {
    signIn("student", { record: { error: { message: "NOT_ALLOWED", code: "42501" } } });
    const out = await payDepositAction(idle, pay());
    expect(out.message).toBe("You can only pay for your own applications.");
  });
});

describe("markPaymentAction", () => {
  const PAY_ID = "55555555-5555-4555-8555-555555555555";
  const BOOKING = "12121212-1212-4212-8212-121212121212";
  const BED = "13131313-1313-4313-8313-131313131313";
  const ROOM = "14141414-1414-4414-8414-141414141414";
  const MINE = "77777777-7777-4777-8777-777777777777";
  const OTHER = "78787878-7878-4878-8878-787878787878";
  const PAYMENT = { id: PAY_ID, reference: "SIM-30905", application_id: APP_ID, booking_id: BOOKING, purpose: "deposit", amount_zmw: 1350, status: "pending", method: "Card (simulated)", created_at: PAST };
  const T = [
    { machine: "payment", from_state: "pending", to_state: "successful" },
    { machine: "payment", from_state: "pending", to_state: "failed" },
    { machine: "payment", from_state: "failed", to_state: "pending" },
  ];

  type OwnerSetup = { payment?: unknown; listingOfRoom?: string; updated?: Reply };
  function owner(role: Role | null, s: OwnerSetup = {}) {
    const fake = fakeSupabase(role, (c: Call) => {
      if (c.table === "payments" && c.op === "update") return s.updated ?? { data: [{ id: PAY_ID }] };
      if (c.table === "payments") return { data: "payment" in s ? s.payment : PAYMENT };
      if (c.table === "partners") return { data: [{ id: "p-1" }] };
      if (c.table === "listings") return { data: [{ id: MINE, name: "Olympia Park Rooms" }] };
      if (c.table === "bookings") return { data: [{ id: BOOKING, bed_id: BED }] };
      if (c.table === "private_application_inbox") return { data: [] };
      if (c.table === "beds") return { data: [{ id: BED, label: "A", room_id: ROOM }] };
      if (c.table === "rooms") return { data: [{ id: ROOM, room_number: "4", listing_id: s.listingOfRoom ?? MINE }] };
      if (c.table === "state_transitions") return { data: T };
      return undefined;
    });
    current.client = fake.client;
    return fake;
  }
  const mark = (to: string, reason?: string) => formOf({ payment_id: PAY_ID, reference: "SIM-30905", to, ...(reason ? { reason } : {}) });
  const update = (fake: ReturnType<typeof owner>) => fake.calls.find((c) => c.table === "payments" && c.op === "update");

  it.each<Role>(["student", "university_admin", "technician", "system_admin"])("refuses a %s before any data is read", async (role) => {
    const fake = owner(role);
    const err = await markPaymentAction(idle, mark("successful")).catch((e) => e);
    expect(redirectTarget(err)).toBe("/no-access");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("sends a signed-out visitor to sign in before any data is read", async () => {
    const fake = owner(null);
    const err = await markPaymentAction(idle, mark("successful")).catch((e) => e);
    expect(redirectTarget(err)).toMatch(/^\/sign-in\?next=/);
    expect(fake.dataCalls()).toEqual([]);
  });

  it("marks a pending payment received, guarded on its current status", async () => {
    const fake = owner("owner");
    const out = await markPaymentAction(idle, mark("successful"));
    expect(out).toEqual({ status: "success", message: "SIM-30905: Marked as received." });
    // Mark received clears any earlier reason, in the same update.
    expect(update(fake)?.payload).toEqual({ status: "successful", status_reason: null });
    expect(update(fake)?.filters).toEqual([`eq:"id","${PAY_ID}"`, `eq:"status","pending"`]);
  });

  it("needs a reason to mark failed, and reads nothing without one", async () => {
    const fake = owner("owner");
    const out = await markPaymentAction(idle, mark("failed"));
    expect(out.fieldErrors?.reason).toBe("Give a reason why the payment failed.");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("saves the reason with the status in one update, guarded on the current status", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const fake = owner("owner");
    const out = await markPaymentAction(idle, mark("failed", "Not received by the owner"));
    expect(out).toEqual({ status: "success", message: "SIM-30905: Marked as failed." });
    const updates = fake.calls.filter((c) => c.table === "payments" && c.op === "update");
    expect(updates).toHaveLength(1);
    expect(updates[0].payload).toEqual({ status: "failed", status_reason: "Not received by the owner" });
    expect(updates[0].filters).toEqual([`eq:"id","${PAY_ID}"`, `eq:"status","pending"`]);
    // The reason is stored, not written to the server log.
    expect(info).not.toHaveBeenCalled();
  });

  it("does not save a reason when the payment changed in the meantime", async () => {
    const fake = owner("owner", { updated: { data: [] } });
    const out = await markPaymentAction(idle, mark("failed", "Late"));
    expect(out.code).toBe("STATE_CHANGED");
    expect(update(fake)?.filters).toContain(`eq:"status","pending"`);
  });

  it("refuses a reason that is too long, before any data is read", async () => {
    const fake = owner("owner");
    const out = await markPaymentAction(idle, mark("failed", "x".repeat(501)));
    expect(out.fieldErrors?.reason).toMatch(/500 characters or fewer/);
    expect(fake.dataCalls()).toEqual([]);
  });

  it("refuses a move the table does not allow from the current status", async () => {
    const fake = owner("owner", { payment: { ...PAYMENT, status: "successful" } });
    const out = await markPaymentAction(idle, mark("failed", "Late"));
    expect(out.code).toBe("INVALID_TRANSITION");
    expect(update(fake)).toBeUndefined();
  });

  it("refuses a payment on someone else's property", async () => {
    const fake = owner("owner", { listingOfRoom: OTHER });
    const out = await markPaymentAction(idle, mark("successful"));
    expect(out.code).toBe("NOT_ALLOWED");
    expect(out.message).toBe("You can only update payments on your own properties.");
    expect(update(fake)).toBeUndefined();
  });

  it("says when the payment cannot be found", async () => {
    owner("owner", { payment: null });
    expect((await markPaymentAction(idle, mark("successful"))).code).toBe("PAYMENT_NOT_FOUND");
  });

  it("does not overwrite a payment changed in the meantime", async () => {
    owner("owner", { updated: { data: [] } });
    const out = await markPaymentAction(idle, mark("successful"));
    expect(out.code).toBe("STATE_CHANGED");
    expect(out.message).toMatch(/Refresh the page/);
  });

  it("maps a database refusal to a friendly message with a reference", async () => {
    owner("owner", { updated: { error: { message: "INVALID_TRANSITION: payment cannot change from pending to successful", code: "P0001" } } });
    const out = await markPaymentAction(idle, mark("successful"));
    expect(out.code).toBe("INVALID_TRANSITION");
    expect(out.errorRef).toMatch(/^REF-/);
  });
});
