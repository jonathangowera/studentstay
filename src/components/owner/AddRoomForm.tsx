"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { addRoomAction, type OwnerListingState } from "@/app/actions/owner-listings";
import { Callout, ErrorNotice } from "@/components/ui/Callout";
import { FieldError } from "@/components/ui/FieldError";
import { Icon } from "@/components/ui/Icon";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { formatKwacha } from "@/lib/format";
import { LIMITS, bedLabels } from "@/lib/listings/create";
import { GENDERS, GENDER_LABEL, ROOM_TYPES, ROOM_TYPE_LABEL, type RoomType } from "@/lib/listings/labels";

function bedsText(type: RoomType): string {
  const labels = bedLabels(type);
  return labels.length === 1 ? "1 bed (A)" : `${labels.length} beds (${labels.join(", ")})`;
}

type Summary = { number: string; type: RoomType; price: string };

/**
 * "Add a room". The number of beds comes from the room type and is shown before saving; the confirmation is a native
 * <dialog>. Room type and capacity cannot be changed after the room exists.
 */
export function AddRoomForm({ listingId, unitLabel }: { listingId: string; unitLabel: string }) {
  const [state, action] = useActionState<OwnerListingState, FormData>(addRoomAction, { status: "idle" });
  const [roomType, setRoomType] = useState<RoomType>("single");
  const [summary, setSummary] = useState<Summary | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  // A saved room clears the form, so the room type goes back to Single too (state adjusted while rendering).
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    setSeen(state);
    if (state.status === "success") setRoomType("single");
  }

  useEffect(() => {
    // Close the confirmation once the server has answered. Errors show on the form.
    if (state.status !== "idle") dialog.current?.close();
  }, [state]);

  const values = state.status === "error" ? (state.values ?? {}) : {};
  const v = (name: string) => (typeof values[name] === "string" ? (values[name] as string) : "");
  const e = state.status === "error" ? (state.fieldErrors ?? {}) : {};

  function confirm() {
    const form = formRef.current;
    if (!form) return;
    const fd = new FormData(form);
    const price = String(fd.get("price") ?? "").replace(/,/g, "").replace(/^K/i, "");
    setSummary({
      number: String(fd.get("room_number") ?? "").trim(),
      type: roomType,
      price: /^\d+(\.\d{1,2})?$/.test(price) ? `${formatKwacha(Number(price))} ${unitLabel}` : "not valid yet",
    });
    dialog.current?.showModal();
  }

  const field = (name: string, extra?: string) => ({
    id: `room-${name}`,
    name,
    "aria-invalid": e[name] ? (true as const) : undefined,
    "aria-describedby": [extra, e[name] ? `room-${name}-err` : null].filter(Boolean).join(" ") || undefined,
  });

  return (
    <section className="card" aria-labelledby="add-room-h">
      <div className="card-h">
        <div>
          <h2 id="add-room-h">Add a room</h2>
          <p className="sub">The beds are created from the room type. Room type and number of beds cannot be changed later.</p>
        </div>
      </div>
      <form ref={formRef} action={action} className="card-b stack" noValidate>
        {state.status === "success" && state.message ? <Callout tone="ok" title={state.message} role="status" /> : null}
        {state.status === "error" && state.message ? <ErrorNotice message={state.message} reference={state.errorRef} /> : null}
        <input type="hidden" name="listing_id" value={listingId} />
        <div className="form-grid">
          <div className="field">
            <label htmlFor="room-room_number">Room number</label>
            <input type="text" maxLength={LIMITS.room_number} required defaultValue={v("room_number")} {...field("room_number")} />
            <FieldError id="room-room_number-err" message={e.room_number} />
          </div>
          <div className="field">
            <label htmlFor="room-room_type">Room type</label>
            <select value={roomType} onChange={(ev) => setRoomType(ev.target.value as RoomType)} {...field("room_type", "room-beds")}>
              {ROOM_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ROOM_TYPE_LABEL[t]}
                </option>
              ))}
            </select>
            <small className="hint" id="room-beds">
              <Icon name="bed" /> This creates {bedsText(roomType)}.
            </small>
            <FieldError id="room-room_type-err" message={e.room_type} />
          </div>
          <div className="field">
            <label htmlFor="room-floor">Floor (optional)</label>
            <input type="text" inputMode="numeric" maxLength={4} defaultValue={v("floor")} {...field("floor", "room-floor-hint")} />
            <small className="hint" id="room-floor-hint">
              0 for the ground floor.
            </small>
            <FieldError id="room-floor-err" message={e.floor} />
          </div>
          <div className="field">
            <label htmlFor="room-wing">Wing or block (optional)</label>
            <input type="text" maxLength={LIMITS.wing} defaultValue={v("wing")} {...field("wing")} />
            <FieldError id="room-wing-err" message={e.wing} />
          </div>
          <div className="field">
            <label htmlFor="room-gender">Who can stay in this room</label>
            <select defaultValue={v("gender")} {...field("gender")}>
              <option value="">Same as the property</option>
              {GENDERS.map((g) => (
                <option key={g} value={g}>
                  {GENDER_LABEL[g]}
                </option>
              ))}
            </select>
            <FieldError id="room-gender-err" message={e.gender} />
          </div>
          <div className="field">
            <label htmlFor="room-price">Price in kwacha, {unitLabel}</label>
            <input type="text" inputMode="decimal" maxLength={12} required defaultValue={v("price")} {...field("price", "room-price-hint")} />
            <small className="hint" id="room-price-hint">
              For example 1350.
            </small>
            <FieldError id="room-price-err" message={e.price} />
          </div>
        </div>
        <div className="row">
          <button ref={opener} type="button" className="btn primary" aria-haspopup="dialog" onClick={confirm}>
            <Icon name="plus" />
            <span>Add room</span>
          </button>
        </div>

        <dialog ref={dialog} className="dlg" aria-labelledby="room-dlg-h" onClose={() => opener.current?.focus()}>
          <div className="dlg-h">
            <h2 id="room-dlg-h">Add this room?</h2>
            <button className="btn ghost sm icon" type="button" onClick={() => dialog.current?.close()} aria-label="Close">
              <Icon name="x" />
            </button>
          </div>
          {summary ? (
            <div className="dlg-b">
              <ul className="stack-s">
                <li>Room number: {summary.number || "not entered yet"}</li>
                <li>Room type: {ROOM_TYPE_LABEL[summary.type]}</li>
                <li>Price: {summary.price}</li>
              </ul>
              <Callout tone="info" title={`This creates ${bedsText(summary.type)}.`}>
                Room type and number of beds cannot be changed later. If you need a different type, add a new room and block the old one for maintenance.
              </Callout>
            </div>
          ) : null}
          <div className="dlg-f">
            <button className="btn" type="button" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <SubmitButton className="btn primary" pendingText="Saving…">
              Add room
            </SubmitButton>
          </div>
        </dialog>
      </form>
    </section>
  );
}
