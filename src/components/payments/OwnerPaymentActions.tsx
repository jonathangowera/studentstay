"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { markPaymentAction, type PaymentState } from "@/app/actions/payments";
import { Callout, ErrorNotice } from "@/components/ui/Callout";
import { FieldError } from "@/components/ui/FieldError";
import { Icon } from "@/components/ui/Icon";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { DEMO_NOTICE } from "@/lib/payments/labels";
import { OWNER_MOVE, REASON_MAX, type OwnerPaymentMove } from "@/lib/payments/rules";

/**
 * Mark received or Mark failed for one payment, each through a native <dialog>. Only the moves the server worked out
 * from state_transitions are shown; the action checks them again. Mark failed needs a reason.
 */
export function OwnerPaymentActions({ paymentId, reference, moves }: { paymentId: string; reference: string; moves: OwnerPaymentMove[] }) {
  const [state, action] = useActionState<PaymentState, FormData>(markPaymentAction, { status: "idle" });
  const [move, setMove] = useState<OwnerPaymentMove | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const id = `pm-${reference}`;

  useEffect(() => {
    if (state.status === "success") dialog.current?.close();
  }, [state]);

  function open(m: OwnerPaymentMove, el: HTMLElement) {
    opener.current = el;
    setMove(m);
    if (!dialog.current?.open) dialog.current?.showModal();
  }

  if (state.status === "success" && state.message) return <Callout tone="ok" title={state.message} role="status" />;
  if (!moves.length) return <span className="muted small">No action</span>;

  return (
    <div className="row">
      {moves.map((m) => (
        <button
          key={m}
          className={`btn sm${m === "failed" ? " danger" : " soft"}`}
          type="button"
          aria-haspopup="dialog"
          onClick={(e) => open(m, e.currentTarget)}
        >
          <Icon name={m === "failed" ? "x-c" : "check-c"} />
          <span>
            {OWNER_MOVE[m].label}
            <span className="sr-only"> {reference}</span>
          </span>
        </button>
      ))}
      <dialog
        ref={dialog}
        className="dlg"
        aria-labelledby={`${id}-h`}
        onClose={() => {
          setMove(null);
          opener.current?.focus();
        }}
      >
        {move ? (
          <form action={action} key={move}>
            <input type="hidden" name="payment_id" value={paymentId} />
            <input type="hidden" name="reference" value={reference} />
            <input type="hidden" name="to" value={move} />
            <div className="dlg-h">
              <h2 id={`${id}-h`}>
                {OWNER_MOVE[move].title}
                <span className="dlg-sub">{reference}</span>
              </h2>
              <button className="btn ghost sm icon" type="button" onClick={() => dialog.current?.close()} aria-label="Close">
                <Icon name="x" />
              </button>
            </div>
            <div className="dlg-b">
              <p className="muted small">{DEMO_NOTICE}</p>
              {move === "failed" ? (
                <div className="field">
                  <label htmlFor={`${id}-reason`}>Reason</label>
                  <textarea
                    id={`${id}-reason`}
                    name="reason"
                    rows={3}
                    maxLength={REASON_MAX}
                    required
                    aria-invalid={state.fieldErrors?.reason ? true : undefined}
                    aria-describedby={`${id}-hint ${id}-err`}
                  />
                  <p className="hint" id={`${id}-hint`}>
                    Up to {REASON_MAX} characters. Kept in the server log with a reference code.
                  </p>
                  <FieldError id={`${id}-err`} message={state.status === "error" ? state.fieldErrors?.reason : undefined} />
                </div>
              ) : (
                <p>The payment is recorded as received.</p>
              )}
              {state.status === "error" && state.message && !state.fieldErrors?.reason ? (
                <ErrorNotice message={state.message} reference={state.errorRef} />
              ) : null}
            </div>
            <div className="dlg-f">
              <button className="btn" type="button" onClick={() => dialog.current?.close()}>
                Cancel
              </button>
              <SubmitButton className={move === "failed" ? "btn danger solid" : "btn primary"} pendingText="Saving…">
                {OWNER_MOVE[move].label}
              </SubmitButton>
            </div>
          </form>
        ) : null}
      </dialog>
    </div>
  );
}
