/**
 * Words, icons and tones for simulated payments. Pure and unit tested.
 * Payments are simulated: no card, bank or mobile-money number is ever asked for or stored.
 */
import type { Database } from "@/lib/database.types";

export type PaymentStatus = Database["public"]["Enums"]["payment_status"];
export type PaymentPurpose = Database["public"]["Enums"]["payment_purpose"];

/** Shown on every payment screen and receipt. */
export const DEMO_NOTICE = "Demonstration payment. No real money moves.";

type PillTone = "ok" | "warn" | "bad" | "info" | "mute";
type PillIcon = "check-c" | "clock" | "x-c" | "arrow-l";

/** Status is never colour alone: each one has an icon and a label too. */
export const PAYMENT_STATUS: Record<PaymentStatus, { label: string; tone: PillTone; icon: PillIcon }> = {
  pending: { label: "Pending", tone: "warn", icon: "clock" },
  successful: { label: "Successful", tone: "ok", icon: "check-c" },
  failed: { label: "Failed", tone: "bad", icon: "x-c" },
  refunded: { label: "Refunded", tone: "mute", icon: "arrow-l" },
};

export const PAYMENT_STATUSES = Object.keys(PAYMENT_STATUS) as PaymentStatus[];

export const PURPOSE_LABEL: Record<PaymentPurpose, string> = {
  application_fee: "Application fee",
  deposit: "Deposit",
  rent: "Rent",
};

/**
 * The two methods a student can pick. The form sends the key; the server stores the text.
 * Nothing else is collected: no number, no account, no card details.
 */
export const PAYMENT_METHODS = {
  mobile_money: { label: "Mobile money", hint: "Simulated. No phone number is asked for.", stored: "Mobile money (simulated)" },
  card: { label: "Card", hint: "Simulated. No card number is asked for.", stored: "Card (simulated)" },
} as const;

export type PaymentMethodKey = keyof typeof PAYMENT_METHODS;

export function isPaymentMethodKey(value: unknown): value is PaymentMethodKey {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(PAYMENT_METHODS, value);
}

const PAYMENT_REF = /^SIM-\d{1,9}$/;

/** Payment references look like SIM-30871. */
export function isPaymentReference(value: string): boolean {
  return PAYMENT_REF.test(value);
}

export function isPaymentStatus(value: unknown): value is PaymentStatus {
  return typeof value === "string" && (PAYMENT_STATUSES as string[]).includes(value);
}
