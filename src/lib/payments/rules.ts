/**
 * Rules for simulated payments. Pure and unit tested.
 * The deposit amount always comes from deposit_quote on the server, never from a form or the URL.
 */
import { isApplicationReference } from "@/lib/applications/rules";
import { allowedMoves, type TransitionRow } from "@/lib/transitions";
import type { Parsed } from "@/lib/validation";
import { isPaymentMethodKey, isPaymentReference, type PaymentMethodKey, type PaymentStatus } from "./labels";

/** One row of deposit_quote(p_app), in app shape. */
export type Quote = {
  listingName: string;
  roomNumber: string;
  bedLabel: string;
  amount: number;
  rentUnit: string | null;
  /** The 48 hour hold on an accepted private application. Null for an approved university booking. */
  holdExpiresAt: string | null;
};

type QuoteRow = {
  listing_name: string | null;
  room_number: string | null;
  bed_label: string | null;
  amount_zmw: number | string | null;
  rent_unit: string | null;
  hold_expires_at: string | null;
};

/** The first quote row, or null when there is nothing to pay or the amount is not a usable number. */
export function quoteFromRows(rows: readonly QuoteRow[] | null | undefined): Quote | null {
  const r = rows?.[0];
  if (!r) return null;
  const amount = Number(r.amount_zmw);
  if (r.amount_zmw === null || !Number.isFinite(amount) || amount <= 0) return null;
  return {
    listingName: r.listing_name ?? "The place",
    roomNumber: r.room_number ?? "",
    bedLabel: r.bed_label ?? "",
    amount,
    rentUnit: r.rent_unit,
    holdExpiresAt: r.hold_expires_at ?? null,
  };
}

export type PayCode = "ALREADY_PAID" | "NO_QUOTE" | "HOLD_EXPIRED";
export type PayCheck = { ok: true; quote: Quote } | { ok: false; code: PayCode };

/**
 * Can the student pay the deposit now? The database does not refuse a second deposit or an expired hold,
 * so the app checks both before calling record_simulated_payment.
 * Order: already paid first (after paying an accepted application, the quote is empty), then no quote, then expiry.
 */
export function checkDepositPayable(
  quote: Quote | null,
  deposits: readonly { status: PaymentStatus }[],
  now: Date = new Date(),
): PayCheck {
  if (deposits.some((d) => d.status === "successful")) return { ok: false, code: "ALREADY_PAID" };
  if (!quote) return { ok: false, code: "NO_QUOTE" };
  if (quote.holdExpiresAt) {
    const until = Date.parse(quote.holdExpiresAt);
    if (Number.isFinite(until) && until <= now.getTime()) return { ok: false, code: "HOLD_EXPIRED" };
  }
  return { ok: true, quote };
}

type FormLike = { get(name: string): unknown };

function text(form: FormLike, name: string): string {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
}

export type PayInput = { reference: string; method: PaymentMethodKey };

/** The pay form has only the application reference and a method. Any amount sent along is ignored. */
export function parsePayForm(form: FormLike): Parsed<PayInput> {
  const reference = text(form, "reference");
  const method = text(form, "method");
  if (!isApplicationReference(reference)) return { ok: false, errors: { form: "Something went wrong. Refresh the page and try again." } };
  if (!isPaymentMethodKey(method)) return { ok: false, errors: { method: "Choose Mobile money or Card." } };
  return { ok: true, data: { reference, method } };
}

// ---------------------------------------------------------------- owner

/** What an owner may do to a payment: Mark received (successful) or Mark failed. */
export const OWNER_PAYMENT_MOVES = ["successful", "failed"] as const;
export type OwnerPaymentMove = (typeof OWNER_PAYMENT_MOVES)[number];

export const OWNER_MOVE: Record<OwnerPaymentMove, { label: string; title: string; done: string }> = {
  successful: { label: "Mark received", title: "Mark this payment received?", done: "Marked as received." },
  failed: { label: "Mark failed", title: "Mark this payment failed?", done: "Marked as failed." },
};

/** The database's allowed moves for payments from the current status, narrowed to the owner's two moves. */
export function ownerPaymentMoves(rows: readonly TransitionRow[], status: PaymentStatus): OwnerPaymentMove[] {
  const allowed = allowedMoves(rows, "payment", status);
  return OWNER_PAYMENT_MOVES.filter((m) => allowed.includes(m));
}

export const REASON_MAX = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type OwnerMoveInput = { paymentId: string; reference: string; to: OwnerPaymentMove; reason: string | null };

/** Mark received needs nothing more. Mark failed needs a reason. */
export function parseOwnerPaymentMove(form: FormLike): Parsed<OwnerMoveInput> {
  const paymentId = text(form, "payment_id");
  const reference = text(form, "reference");
  const to = text(form, "to");
  const reason = text(form, "reason");
  if (!UUID.test(paymentId) || !isPaymentReference(reference) || (to !== "successful" && to !== "failed")) {
    return { ok: false, errors: { form: "Something went wrong. Refresh the page and try again." } };
  }
  if (reason.length > REASON_MAX) return { ok: false, errors: { reason: `Use ${REASON_MAX} characters or fewer.` } };
  if (to === "failed") {
    if (!reason) return { ok: false, errors: { reason: "Give a reason why the payment failed." } };
    return { ok: true, data: { paymentId, reference, to, reason } };
  }
  return { ok: true, data: { paymentId, reference, to, reason: null } };
}
