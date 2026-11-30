import { describe, expect, it } from "vitest";
import { formOf } from "@/test/fake-supabase";
import { ownerPaymentMessage, payMessage } from "./messages";
import { checkDepositPayable, ownerPaymentMoves, parseOwnerPaymentMove, parsePayForm, quoteFromRows, type Quote } from "./rules";

const ROW = { listing_name: "Olympia Park Rooms", room_number: "4", bed_label: "A", amount_zmw: 1350, rent_unit: "month", hold_expires_at: "2026-12-01T10:00:00Z" };
const NOW = new Date("2026-11-30T10:00:00Z");
const QUOTE: Quote = quoteFromRows([ROW])!;

describe("quoteFromRows", () => {
  it("maps the first row", () => {
    expect(QUOTE).toEqual({ listingName: "Olympia Park Rooms", roomNumber: "4", bedLabel: "A", amount: 1350, rentUnit: "month", holdExpiresAt: "2026-12-01T10:00:00Z" });
  });
  it("is null with no rows or no usable amount", () => {
    expect(quoteFromRows([])).toBeNull();
    expect(quoteFromRows(null)).toBeNull();
    expect(quoteFromRows([{ ...ROW, amount_zmw: null }])).toBeNull();
    expect(quoteFromRows([{ ...ROW, amount_zmw: 0 }])).toBeNull();
    expect(quoteFromRows([{ ...ROW, amount_zmw: "abc" }])).toBeNull();
  });
  it("reads a numeric string amount", () => {
    expect(quoteFromRows([{ ...ROW, amount_zmw: "1200.50" }])?.amount).toBe(1200.5);
  });
});

describe("checkDepositPayable", () => {
  it("allows a live quote with no earlier deposit", () => {
    expect(checkDepositPayable(QUOTE, [], NOW)).toEqual({ ok: true, quote: QUOTE });
  });
  it("allows again after a failed attempt", () => {
    expect(checkDepositPayable(QUOTE, [{ status: "failed" }], NOW).ok).toBe(true);
  });
  it("refuses when a deposit was already paid, even with no quote", () => {
    expect(checkDepositPayable(QUOTE, [{ status: "successful" }], NOW)).toEqual({ ok: false, code: "ALREADY_PAID" });
    expect(checkDepositPayable(null, [{ status: "successful" }], NOW)).toEqual({ ok: false, code: "ALREADY_PAID" });
  });
  it("refuses when there is no quote", () => {
    expect(checkDepositPayable(null, [], NOW)).toEqual({ ok: false, code: "NO_QUOTE" });
  });
  it("refuses once the hold has expired, including the exact moment", () => {
    expect(checkDepositPayable({ ...QUOTE, holdExpiresAt: "2026-11-30T09:59:59Z" }, [], NOW)).toEqual({ ok: false, code: "HOLD_EXPIRED" });
    expect(checkDepositPayable({ ...QUOTE, holdExpiresAt: "2026-11-30T10:00:00Z" }, [], NOW)).toEqual({ ok: false, code: "HOLD_EXPIRED" });
  });
  it("does not block an approved booking, which has no hold time", () => {
    expect(checkDepositPayable({ ...QUOTE, holdExpiresAt: null }, [], NOW).ok).toBe(true);
  });
});

describe("parsePayForm", () => {
  it("reads the reference and method, and ignores any amount", () => {
    const out = parsePayForm(formOf({ reference: "APP-2026-0412", method: "card", amount: "1" }));
    expect(out).toEqual({ ok: true, data: { reference: "APP-2026-0412", method: "card" } });
  });
  it("needs a method from the list", () => {
    expect(parsePayForm(formOf({ reference: "APP-2026-0412" }))).toEqual({ ok: false, errors: { method: "Choose Mobile money or Card." } });
    expect(parsePayForm(formOf({ reference: "APP-2026-0412", method: "bank" })).ok).toBe(false);
  });
  it("refuses a bad reference", () => {
    expect(parsePayForm(formOf({ reference: "nope", method: "card" })).ok).toBe(false);
  });
});

describe("ownerPaymentMoves", () => {
  const T = [
    { machine: "payment", from_state: "pending", to_state: "successful" },
    { machine: "payment", from_state: "pending", to_state: "failed" },
    { machine: "payment", from_state: "failed", to_state: "pending" },
    { machine: "ticket", from_state: "successful", to_state: "failed" },
  ];
  it("offers only the moves the table allows", () => {
    expect(ownerPaymentMoves(T, "pending")).toEqual(["successful", "failed"]);
    expect(ownerPaymentMoves(T, "failed")).toEqual([]);
    expect(ownerPaymentMoves(T, "successful")).toEqual([]);
    expect(ownerPaymentMoves([], "pending")).toEqual([]);
  });
});

describe("parseOwnerPaymentMove", () => {
  const ID = "55555555-5555-4555-8555-555555555555";
  it("needs a reason to mark failed", () => {
    expect(parseOwnerPaymentMove(formOf({ payment_id: ID, reference: "SIM-30871", to: "failed", reason: "  " }))).toEqual({
      ok: false,
      errors: { reason: "Give a reason why the payment failed." },
    });
    expect(parseOwnerPaymentMove(formOf({ payment_id: ID, reference: "SIM-30871", to: "failed", reason: "Not seen" }))).toEqual({
      ok: true,
      data: { paymentId: ID, reference: "SIM-30871", to: "failed", reason: "Not seen" },
    });
  });
  it("marks received without a reason", () => {
    expect(parseOwnerPaymentMove(formOf({ payment_id: ID, reference: "SIM-30871", to: "successful" }))).toEqual({
      ok: true,
      data: { paymentId: ID, reference: "SIM-30871", to: "successful", reason: null },
    });
  });
  it("refuses other moves and bad ids", () => {
    expect(parseOwnerPaymentMove(formOf({ payment_id: ID, reference: "SIM-30871", to: "refunded" })).ok).toBe(false);
    expect(parseOwnerPaymentMove(formOf({ payment_id: "x", reference: "SIM-30871", to: "successful" })).ok).toBe(false);
  });
  it("limits the reason length", () => {
    expect(parseOwnerPaymentMove(formOf({ payment_id: ID, reference: "SIM-30871", to: "failed", reason: "x".repeat(501) })).ok).toBe(false);
  });
});

describe("messages", () => {
  it("has friendly wording for each payment code", () => {
    expect(payMessage("ALREADY_PAID")).toMatch(/already paid/);
    expect(payMessage("HOLD_EXPIRED")).toMatch(/no longer held/);
    expect(payMessage("NO_QUOTE")).toMatch(/no deposit/);
    expect(payMessage("42501")).toMatch(/your own applications/);
    expect(payMessage("BED_UNAVAILABLE")).toMatch(/Nothing was paid/);
    expect(payMessage("WHATEVER")).toBe("Something went wrong. Please try again.");
    expect(ownerPaymentMessage("STATE_CHANGED")).toMatch(/Refresh/);
    expect(ownerPaymentMessage("NOT_ALLOWED")).toMatch(/your own properties/);
    expect(ownerPaymentMessage("INVALID_TRANSITION")).toMatch(/current status/);
  });
});
