"use client";

import { useActionState, useEffect, useRef } from "react";
import { submitForReviewAction, type OwnerListingState } from "@/app/actions/owner-listings";
import { Callout, ErrorNotice } from "@/components/ui/Callout";
import { Icon } from "@/components/ui/Icon";
import { SubmitButton } from "@/components/ui/SubmitButton";

/** "Submit for review" with a native <dialog>. The page offers it only for a draft with at least one room. */
export function SubmitForReview({ listingId, name, roomCount }: { listingId: string; name: string; roomCount: number }) {
  const [state, action] = useActionState<OwnerListingState, FormData>(submitForReviewAction, { status: "idle" });
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (state.status !== "idle") dialog.current?.close();
  }, [state]);

  return (
    <div className="stack-s">
      {state.status === "success" && state.message ? <Callout tone="ok" title={state.message} role="status" /> : null}
      {state.status === "error" && state.message ? <ErrorNotice message={state.message} reference={state.errorRef} /> : null}
      <div className="row">
        <button ref={opener} type="button" className="btn primary" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
          <Icon name="arrow-r" />
          <span>Submit for review</span>
        </button>
      </div>
      <dialog ref={dialog} className="dlg" aria-labelledby="submit-h" onClose={() => opener.current?.focus()}>
        <form action={action}>
          <input type="hidden" name="listing_id" value={listingId} />
          <div className="dlg-h">
            <h2 id="submit-h">
              Submit for review?
              <small className="dlg-sub">{name}</small>
            </h2>
            <button className="btn ghost sm icon" type="button" onClick={() => dialog.current?.close()} aria-label="Close">
              <Icon name="x" />
            </button>
          </div>
          <div className="dlg-b">
            <p>
              The property goes to the system administrator for review, with {roomCount === 1 ? "1 room" : `${roomCount} rooms`}. Students see it only
              once it is published.
            </p>
            <p>You can still add rooms and edit the details while it waits.</p>
          </div>
          <div className="dlg-f">
            <button className="btn" type="button" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <SubmitButton className="btn primary" pendingText="Submitting…">
              Submit for review
            </SubmitButton>
          </div>
        </form>
      </dialog>
    </div>
  );
}
