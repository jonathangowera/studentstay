"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { reviewDocumentAction, type DocumentState } from "@/app/actions/documents";
import { Callout, ErrorNotice } from "@/components/ui/Callout";
import { FieldError } from "@/components/ui/FieldError";
import { Icon } from "@/components/ui/Icon";
import { StatusPill } from "@/components/ui/StatusPill";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { formatBytes } from "@/lib/documents/files";
import { DECISION_CHOICE, KIND_LABEL, REVIEW_DECISIONS, REVIEW_NOTE_MAX, decisionBadge, type DocumentKind, type ReviewDecision } from "@/lib/documents/labels";
import { ViewButton } from "./DocumentsPanel";

export type QueueItem = {
  id: string;
  kind: DocumentKind;
  uploaderName: string;
  about: string;
  originalName: string | null;
  sizeBytes: number;
  decision: ReviewDecision;
  reviewerNote: string | null;
  uploadedText: string;
};

/** The administrator's queue, with one native <dialog> to review a document. Escape closes it; focus returns. */
export function ReviewQueue({ items }: { items: QueueItem[] }) {
  const [state, action] = useActionState<DocumentState, FormData>(reviewDocumentAction, { status: "idle" });
  const [target, setTarget] = useState<QueueItem | null>(null);
  const [choice, setChoice] = useState<ReviewDecision>("verified");
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (state.status === "success" || (state.status === "error" && !state.fieldErrors?.note)) dialog.current?.close();
  }, [state]);

  function open(item: QueueItem, el: HTMLButtonElement) {
    opener.current = el;
    setTarget(item);
    setChoice(item.decision === "pending" ? "verified" : item.decision);
    if (!dialog.current?.open) dialog.current?.showModal();
  }

  const noteError = state.status === "error" ? state.fieldErrors?.note : undefined;
  const ownership = target?.kind === "ownership_proof";

  return (
    <div className="stack">
      {state.status === "success" && state.message ? <Callout tone="ok" title={state.message} role="status" /> : null}
      {state.status === "error" && state.message && !noteError ? <ErrorNotice message={state.message} reference={state.errorRef} /> : null}
      <ul className="docs">
        {items.map((d) => {
          const b = decisionBadge(d.decision);
          const name = d.originalName ?? KIND_LABEL[d.kind];
          return (
            <li key={d.id} className="doc">
              <div className="doc-h">
                <div>
                  <b>{KIND_LABEL[d.kind]}</b>
                  <span className="muted small block">
                    {d.uploaderName} · {d.about}
                  </span>
                  <span className="muted small block">
                    {name} · {formatBytes(d.sizeBytes)} · Uploaded {d.uploadedText}
                  </span>
                </div>
                <StatusPill tone={b.tone} icon={b.icon} label={b.label} />
              </div>
              {d.reviewerNote ? (
                <p className="small">
                  <b>Note:</b> {d.reviewerNote}
                </p>
              ) : null}
              <div className="row">
                <ViewButton documentId={d.id} name={name} />
                <button type="button" className="btn sm primary" aria-haspopup="dialog" onClick={(e) => open(d, e.currentTarget)}>
                  Review<span className="sr-only"> {KIND_LABEL[d.kind]} from {d.uploaderName}</span>
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <dialog
        ref={dialog}
        className="dlg"
        aria-labelledby="rev-h"
        onClose={() => {
          setTarget(null);
          opener.current?.focus();
        }}
      >
        {target ? (
          <form action={action} key={target.id}>
            <input type="hidden" name="document_id" value={target.id} />
            <div className="dlg-h">
              <h2 id="rev-h">
                Review {KIND_LABEL[target.kind].toLowerCase()}
                <small className="dlg-sub">
                  {target.uploaderName} · {target.about}
                </small>
              </h2>
              <button className="btn ghost sm icon" type="button" onClick={() => dialog.current?.close()} aria-label="Close">
                <Icon name="x" />
              </button>
            </div>
            <div className="dlg-b">
              <div className="row">
                <ViewButton documentId={target.id} name={target.originalName ?? KIND_LABEL[target.kind]} />
                <span className="muted small">The link works for 60 seconds.</span>
              </div>
              {ownership ? (
                <Callout tone="warn" title="This sets the property's public badge">
                  Verifying this proof of ownership shows Verified listing information on the property for everyone. Any other decision changes the badge
                  to match. Not a guarantee.
                </Callout>
              ) : null}
              <fieldset className="field">
                <legend>Decision</legend>
                <div className="stack-s">
                  {REVIEW_DECISIONS.map((d) => (
                    <label className="check" key={d}>
                      <input type="radio" name="decision" value={d} checked={choice === d} onChange={() => setChoice(d)} />
                      <span>
                        <b>{DECISION_CHOICE[d].label}</b> <span className="muted small">{DECISION_CHOICE[d].hint}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="field">
                <label htmlFor="rev-note">{DECISION_CHOICE[choice].note === "required" ? "Note to the uploader" : "Note to the uploader (optional)"}</label>
                <textarea
                  id="rev-note"
                  name="note"
                  rows={3}
                  maxLength={REVIEW_NOTE_MAX}
                  defaultValue={target.reviewerNote ?? ""}
                  required={DECISION_CHOICE[choice].note === "required"}
                  aria-invalid={noteError ? true : undefined}
                  aria-describedby={noteError ? "rev-note-err" : undefined}
                />
                <FieldError id="rev-note-err" message={noteError} />
              </div>
            </div>
            <div className="dlg-f">
              <button className="btn" type="button" onClick={() => dialog.current?.close()}>
                Cancel
              </button>
              <SubmitButton className="btn primary" pendingText="Saving…">
                Save decision
              </SubmitButton>
            </div>
          </form>
        ) : null}
      </dialog>
    </div>
  );
}
