"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { isApplicationReference } from "@/lib/applications/rules";
import { reportError } from "@/lib/errors";
import { PAYMENT_METHODS } from "@/lib/payments/labels";
import { payMessage } from "@/lib/payments/messages";
import { checkDepositPayable, parsePayForm } from "@/lib/payments/rules";
import { createClient } from "@/lib/supabase/server";
import type { FieldErrors } from "@/lib/validation";
import { applicationByReference } from "@/server/applications";
import { depositQuote, myDeposits } from "@/server/payments";
import { requireRole } from "@/server/session";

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
