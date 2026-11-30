import { describe, expect, it } from "vitest";
import { DEMO_NOTICE, PAYMENT_METHODS, PAYMENT_STATUS, isPaymentMethodKey, isPaymentReference, isPaymentStatus } from "./labels";

describe("payment labels", () => {
  it("gives every status an icon, a label and a tone", () => {
    for (const s of Object.values(PAYMENT_STATUS)) {
      expect(s.label).toBeTruthy();
      expect(s.icon).toBeTruthy();
      expect(s.tone).toBeTruthy();
    }
    expect(PAYMENT_STATUS.successful.label).toBe("Successful");
  });

  it("uses the agreed notice wording", () => {
    expect(DEMO_NOTICE).toBe("Demonstration payment. No real money moves.");
  });

  it("knows only the two simulated methods, and stores them as simulated", () => {
    expect(isPaymentMethodKey("mobile_money")).toBe(true);
    expect(isPaymentMethodKey("card")).toBe(true);
    expect(isPaymentMethodKey("bank")).toBe(false);
    expect(isPaymentMethodKey("toString")).toBe(false);
    expect(isPaymentMethodKey(undefined)).toBe(false);
    for (const m of Object.values(PAYMENT_METHODS)) expect(m.stored).toMatch(/\(simulated\)$/);
  });

  it("checks payment references and statuses", () => {
    expect(isPaymentReference("SIM-30871")).toBe(true);
    expect(isPaymentReference("SIM-")).toBe(false);
    expect(isPaymentReference("APP-2026-0412")).toBe(false);
    expect(isPaymentReference("SIM-1 OR 1=1")).toBe(false);
    expect(isPaymentStatus("pending")).toBe(true);
    expect(isPaymentStatus("paid")).toBe(false);
  });
});
