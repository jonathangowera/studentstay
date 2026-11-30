"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { payDepositAction, type PaymentState } from "@/app/actions/payments";
import { ErrorNotice } from "@/components/ui/Callout";
import { FieldError } from "@/components/ui/FieldError";
import { Icon } from "@/components/ui/Icon";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { DEMO_NOTICE, PAYMENT_METHODS, type PaymentMethodKey } from "@/lib/payments/labels";

const KEYS = Object.keys(PAYMENT_METHODS) as PaymentMethodKey[];

/**
 * Pick Mobile money or Card, press Pay, confirm in a native <dialog> (Escape closes it, focus returns to Pay).
 * There are no number fields. The amount shown comes from the server; the action reads the quote again.
 */
export function PayForm({ reference, amountText }: { reference: string; amountText: string }) {
  const [state, action] = useActionState<PaymentState, FormData>(payDepositAction, { status: "idle" });
  const [method, setMethod] = useState<PaymentMethodKey | null>(null);
  const [missing, setMissing] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  // A refusal closes the dialog, so the message on the page is read and focus is back on Pay.
  useEffect(() => {
    if (state.status === "error") dialog.current?.close();
  }, [state]);

  const methodError = missing ? "Choose Mobile money or Card." : state.status === "error" ? state.fieldErrors?.method : undefined;

  function openConfirm() {
    if (!method) {
      setMissing(true);
      document.getElementById(`pm-${KEYS[0]}`)?.focus();
      return;
    }
    dialog.current?.showModal();
  }

  return (
    <form action={action} className="stack">
      <input type="hidden" name="reference" value={reference} />
      <fieldset className="field" aria-describedby="pm-err">
        <legend>How do you want to pay?</legend>
        <div className="opts">
          {KEYS.map((k) => (
            <label className="opt" key={k}>
              <input
                id={`pm-${k}`}
                type="radio"
                name="method"
                value={k}
                checked={method === k}
                onChange={() => {
                  setMethod(k);
                  setMissing(false);
                }}
              />
              <span>
                <b>{PAYMENT_METHODS[k].label}</b>
                <small>{PAYMENT_METHODS[k].hint}</small>
              </span>
            </label>
          ))}
        </div>
        <FieldError id="pm-err" message={methodError} />
      </fieldset>

      {state.status === "error" && state.message && !state.fieldErrors?.method ? (
        <ErrorNotice message={state.message} reference={state.errorRef} />
      ) : null}

      <div className="row">
        <button ref={opener} className="btn primary" type="button" aria-haspopup="dialog" onClick={openConfirm}>
          <Icon name="check-c" />
          <span>Pay {amountText}</span>
        </button>
      </div>

      <dialog ref={dialog} className="dlg" aria-labelledby="pay-h" aria-describedby="pay-d" onClose={() => opener.current?.focus()}>
        <div className="dlg-h">
          <h2 id="pay-h">Confirm demonstration payment</h2>
          <button className="btn ghost sm icon" type="button" onClick={() => dialog.current?.close()} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <div className="dlg-b">
          <p id="pay-d">
            Pay the deposit of <b>{amountText}</b> by {method ? PAYMENT_METHODS[method].label.toLowerCase() : "the method you chose"} for
            application <span className="ref">{reference}</span>.
          </p>
          <p className="muted small">{DEMO_NOTICE}</p>
        </div>
        <div className="dlg-f">
          <button className="btn" type="button" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <SubmitButton pendingText="Recording payment…">Confirm payment</SubmitButton>
        </div>
      </dialog>
    </form>
  );
}
