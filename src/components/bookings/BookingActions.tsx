"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { cancelBookingAction, checkInAction, checkOutAction, type BookingActionState } from "@/app/actions/bookings";
import { Callout, ErrorNotice } from "@/components/ui/Callout";
import { FieldError } from "@/components/ui/FieldError";
import { Icon } from "@/components/ui/Icon";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { BOOKING_MOVE, CANCEL_REASON_MAX, MOVE_WARNINGS, type BookingMove } from "@/lib/bookings/rules";

export type ActionBooking = { id: string; studentName: string; place: string; dates: string; earlyNotice: string | null };

const IDLE: BookingActionState = { status: "idle" };

/**
 * The Check in, Check out and Cancel buttons for one booking, with one native <dialog>. Escape closes it and focus
 * returns to the button that opened it. The dialog shows the dates, and for Cancel a reason and the warnings.
 */
export function BookingActions({ booking, moves }: { booking: ActionBooking; moves: BookingMove[] }) {
  const [checkIn, checkInDo] = useActionState(checkInAction, IDLE);
  const [checkOut, checkOutDo] = useActionState(checkOutAction, IDLE);
  const [cancel, cancelDo] = useActionState(cancelBookingAction, IDLE);
  const [target, setTarget] = useState<BookingMove | null>(null);
  const [last, setLast] = useState<BookingMove | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);

  const states: Record<BookingMove, BookingActionState> = { check_in: checkIn, check_out: checkOut, cancel };
  const doers = { check_in: checkInDo, check_out: checkOutDo, cancel: cancelDo };
  const shown = last ? states[last] : IDLE;

  useEffect(() => {
    // Close once the server has answered, except for a missing reason, which shows in the dialog.
    if (shown.status === "success" || (shown.status === "error" && !shown.fieldErrors?.note)) dialog.current?.close();
  }, [shown]);

  if (!moves.length) return <span className="muted small">No actions</span>;

  function open(move: BookingMove, el: HTMLButtonElement) {
    opener.current = el;
    setTarget(move);
    setLast(move);
    if (!dialog.current?.open) dialog.current?.showModal();
  }

  const info = target ? BOOKING_MOVE[target] : null;
  const noteError = target && last === target ? states[target].fieldErrors?.note : undefined;
  const id = `bk-${booking.id}`;

  return (
    <div className="stack-s">
      <div className="row">
        {moves.map((m) => (
          <button
            key={m}
            type="button"
            aria-haspopup="dialog"
            className={`btn sm${m === "cancel" ? " danger" : " primary"}`}
            onClick={(e) => open(m, e.currentTarget)}
          >
            {BOOKING_MOVE[m].label}
            <span className="sr-only"> for {booking.studentName}</span>
          </button>
        ))}
      </div>
      {shown.status === "success" && shown.message ? <Callout tone="ok" title={shown.message} role="status" /> : null}
      {shown.status === "error" && shown.message && !shown.fieldErrors?.note ? <ErrorNotice message={shown.message} reference={shown.errorRef} /> : null}

      <dialog
        ref={dialog}
        className="dlg"
        aria-labelledby={`${id}-h`}
        onClose={() => {
          setTarget(null);
          opener.current?.focus();
        }}
      >
        {target && info ? (
          <form action={doers[target]} key={target}>
            <input type="hidden" name="booking_id" value={booking.id} />
            <div className="dlg-h">
              <h2 id={`${id}-h`}>
                {info.title}
                <small className="dlg-sub">
                  {booking.studentName} · {booking.place}
                </small>
              </h2>
              <button className="btn ghost sm icon" type="button" onClick={() => dialog.current?.close()} aria-label="Close">
                <Icon name="x" />
              </button>
            </div>
            <div className="dlg-b">
              <p>
                <b>Dates:</b> {booking.dates}
              </p>
              {target === "check_in" && booking.earlyNotice ? <Callout tone="warn" title="Early check-in">{booking.earlyNotice}</Callout> : null}
              <ul className="stack-s">
                {MOVE_WARNINGS[target].map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
              {info.note === "required" ? (
                <div className="field">
                  <label htmlFor={`${id}-note`}>Reason for cancelling</label>
                  <textarea
                    id={`${id}-note`}
                    name="note"
                    rows={3}
                    maxLength={CANCEL_REASON_MAX}
                    required
                    aria-invalid={noteError ? true : undefined}
                    aria-describedby={`${id}-note-hint${noteError ? ` ${id}-note-err` : ""}`}
                  />
                  <small className="hint" id={`${id}-note-hint`}>
                    Saved with the bed. At most {CANCEL_REASON_MAX} characters.
                  </small>
                  <FieldError id={`${id}-note-err`} message={noteError} />
                </div>
              ) : null}
            </div>
            <div className="dlg-f">
              <button className="btn" type="button" onClick={() => dialog.current?.close()}>
                Go back
              </button>
              <SubmitButton className={target === "cancel" ? "btn danger solid" : "btn primary"} pendingText="Saving…">
                {info.label}
              </SubmitButton>
            </div>
          </form>
        ) : null}
      </dialog>
    </div>
  );
}
