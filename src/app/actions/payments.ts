"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { isApplicationReference } from "@/lib/applications/rules";
import { reportError } from "@/lib/errors";
import { PAYMENT_METHODS } from "@/lib/payments/labels";
import { ownerPaymentMessage, payMessage } from "@/lib/payments/messages";
import { OWNER_MOVE, checkDepositPayable, ownerPaymentMoves, parseOwnerPaymentMove, parsePayForm } from "@/lib/payments/rules";
import { createClient } from "@/lib/supabase/server";
import type { FieldErrors } from "@/lib/validation";
import { applicationByReference } from "@/server/applications";
import { depositQuote, myDeposits, ownerPaymentById } from "@/server/payments";
import { requireRole } from "@/server/session";
import { transitionsFor } from "@/server/tickets";

export type PaymentState = {
  status: "idle" | "success" | "error";
  message?: string;
  code?: string;
  errorRef?: string;
  fieldErrors?: FieldErrors;
};

const fail = (code: string): PaymentState => ({ status: "error", code, message: payMessage(code) });

/**
 * A student pays the demonstration deposit. Steps, in order:
 * the role, the form (reference and method only), the student's own application, a fresh deposit_quote and
 * the deposits already made, then record_simulated_payment with the QUOTED amount. Any amount in the form is ignored.
 * The database also refuses a second deposit (ALREADY_PAID, or the payments_one_successful_deposit index when two
 * presses race); src/lib/errors.ts maps both to ALREADY_PAID, so the student sees the same message as the app check.
 */
export async function payDepositAction(_prev: PaymentState, form: FormData): Promise<PaymentState> {
  const ref = form.get("reference");
  const reference = typeof ref === "string" && isApplicationReference(ref.trim()) ? ref.trim() : null;
  const session = await requireRole("student", reference ? `/student/pay/${reference}` : "/student/applications");

  const parsed = parsePayForm(form);
  if (!parsed.ok) return { status: "error", message: parsed.errors.form ?? parsed.errors.method, fieldErrors: parsed.errors };
  const input = parsed.data;

  let receipt: string;
  try {
    const supabase = await createClient();
    const app = await applicationByReference(supabase, session.userId, input.reference);
    if (!app) return fail("APPLICATION_NOT_FOUND");

    const [quote, deposits] = await Promise.all([depositQuote(supabase, app.id), myDeposits(supabase, session.userId, app.id)]);
    const check = checkDepositPayable(quote, deposits);
    if (!check.ok) return fail(check.code);

    const { data, error } = await supabase.rpc("record_simulated_payment", {
      p_app: app.id,
      p_purpose: "deposit",
      p_amount: check.quote.amount,
      p_method: PAYMENT_METHODS[input.method].stored,
    });
    if (error) {
      const f = reportError("record simulated payment", error);
      return { status: "error", code: f.code, message: payMessage(f.code), errorRef: f.reference };
    }
    if (!data?.reference) {
      const f = reportError("record simulated payment", new Error("PAYMENT_MISSING"));
      return { status: "error", code: f.code, message: payMessage(f.code), errorRef: f.reference };
    }
    receipt = data.reference;
    revalidatePath("/student", "layout");
  } catch (err) {
    unstable_rethrow(err);
    const f = reportError("pay deposit", err);
    return { status: "error", code: f.code, message: payMessage(f.code), errorRef: f.reference };
  }
  redirect(`/student/payments/${receipt}?paid=1`);
}

const ownerFail = (code: string): PaymentState => ({ status: "error", code, message: ownerPaymentMessage(code) });

/**
 * An owner marks a payment on their own property as received or failed. Steps, in order:
 * the role, the form (failed needs a reason), the payment and whether it is on the owner's property, the moves
 * state_transitions allows from its current status, then ONE update of the status and payments.status_reason, guarded
 * on the current status, so a payment changed in the meantime is not overwritten (STATE_CHANGED).
 * Mark failed saves the reason; Mark received clears any earlier one. The status trigger and the audit log run in the database.
 */
export async function markPaymentAction(_prev: PaymentState, form: FormData): Promise<PaymentState> {
  const session = await requireRole("owner", "/owner/payments");

  const parsed = parseOwnerPaymentMove(form);
  if (!parsed.ok) return { status: "error", message: parsed.errors.form ?? parsed.errors.reason, fieldErrors: parsed.errors };
  const input = parsed.data;

  try {
    const supabase = await createClient();
    const found = await ownerPaymentById(supabase, session.userId, input.paymentId);
    if (!found || found.payment.reference !== input.reference) return ownerFail("PAYMENT_NOT_FOUND");
    if (!found.inScope) return ownerFail("NOT_ALLOWED");
    const payment = found.payment;

    const moves = ownerPaymentMoves(await transitionsFor(supabase, "payment"), payment.status);
    if (!moves.includes(input.to)) return ownerFail("INVALID_TRANSITION");

    const { data, error } = await supabase
      .from("payments")
      .update({ status: input.to, status_reason: input.to === "failed" ? input.reason : null })
      .eq("id", payment.id)
      .eq("status", payment.status)
      .select("id");
    if (error) {
      const f = reportError("mark payment", error);
      return { status: "error", code: f.code, message: ownerPaymentMessage(f.code), errorRef: f.reference };
    }
    if (!data?.length) return ownerFail("STATE_CHANGED");

    revalidatePath("/owner/payments");
    return { status: "success", message: `${payment.reference}: ${OWNER_MOVE[input.to].done}` };
  } catch (err) {
    unstable_rethrow(err);
    const f = reportError("mark payment", err);
    return { status: "error", code: f.code, message: ownerPaymentMessage(f.code), errorRef: f.reference };
  }
}
