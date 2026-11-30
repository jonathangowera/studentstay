import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, formOf, redirectTarget, type Call, type Reply } from "@/test/fake-supabase";
import type { Role } from "@/lib/auth/roles";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import { payDepositAction } from "./payments";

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

  it("maps NOT_ALLOWED from the database", async () => {
    signIn("student", { record: { error: { message: "NOT_ALLOWED", code: "42501" } } });
    const out = await payDepositAction(idle, pay());
    expect(out.message).toBe("You can only pay for your own applications.");
  });
});
