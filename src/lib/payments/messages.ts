/** What a person sees when a payment step stops. Pure and unit tested. */
import { MESSAGES } from "@/lib/errors";

const GENERIC = "Something went wrong. Please try again.";

/** The student's wording on the pay page. */
export function payMessage(code: string): string {
  switch (code) {
    case "ALREADY_PAID":
      return "This deposit is already paid. Your receipt is in Payments.";
    case "HOLD_EXPIRED":
      return "The time to pay has passed, so the bed is no longer held for you. Nothing was paid.";
    case "NO_QUOTE":
      return "There is no deposit to pay on this application.";
    case "NOT_ALLOWED":
    case "42501":
      return "You can only pay for your own applications.";
    case "APPLICATION_NOT_FOUND":
      return MESSAGES.APPLICATION_NOT_FOUND;
    case "BED_UNAVAILABLE":
    case "23P01":
      return "That bed is no longer free. Nothing was paid.";
    default:
      return MESSAGES[code] ?? GENERIC;
  }
}

/** The owner's wording for Mark received and Mark failed. */
export function ownerPaymentMessage(code: string): string {
  switch (code) {
    case "NOT_ALLOWED":
    case "42501":
      return "You can only update payments on your own properties.";
    case "INVALID_TRANSITION":
      return "That change is not possible from the payment's current status. Refresh the page to see the latest status.";
    case "STATE_CHANGED":
      return "This payment changed while you were looking. Refresh the page and try again.";
    case "PAYMENT_NOT_FOUND":
      return "We could not find that payment.";
    case "NOTE_REQUIRED":
      return "Give a reason why the payment failed.";
    default:
      return MESSAGES[code] ?? GENERIC;
  }
}
