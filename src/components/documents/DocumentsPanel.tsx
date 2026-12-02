"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import { uploadDocumentAction, viewDocumentAction, type DocumentState } from "@/app/actions/documents";
import { Callout, ErrorNotice } from "@/components/ui/Callout";
import { FieldError } from "@/components/ui/FieldError";
import { Icon } from "@/components/ui/Icon";
import { StatusPill } from "@/components/ui/StatusPill";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { formatDateTimeCAT } from "@/lib/format";
import { ACCEPT, ALLOWED_TEXT, checkFile, formatBytes } from "@/lib/documents/files";
import { KIND_LABEL, decisionBadge, type DocumentKind, type ReviewDecision } from "@/lib/documents/labels";
import { documentMessage } from "@/lib/documents/messages";

export type PanelDocument = {
  id: string;
  kind: DocumentKind;
  originalName: string | null;
  sizeBytes: number;
  decision: ReviewDecision;
  reviewerNote: string | null;
  createdAt: string;
};

export type PanelTarget = { applicationId: string } | { listingId: string };

/** Opens the signed link in a new tab. The tab is opened on the click itself, so pop-up blockers allow it. */
export function ViewButton({ documentId, name }: { documentId: string; name: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<{ message: string; ref?: string } | null>(null);
  function view() {
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    setError(null);
    start(async () => {
      const res = await viewDocumentAction(documentId);
      if (res.ok) {
        if (tab) tab.location.href = res.url;
        else window.location.assign(res.url);
      } else {
        tab?.close();
        setError({ message: res.message, ref: res.errorRef });
      }
    });
  }
  return (
    <span className="stack-s">
      <button type="button" className="btn sm" onClick={view} disabled={pending} aria-disabled={pending}>
        <Icon name="file" />
        <span>{pending ? "Opening…" : "View"}</span>
        <span className="sr-only"> {name} (opens in a new tab)</span>
      </button>
      {error ? <ErrorNotice message={error.message} reference={error.ref} /> : null}
    </span>
  );
}

function DocItem({ doc, onUploadAgain, canUpload }: { doc: PanelDocument; onUploadAgain: (k: DocumentKind) => void; canUpload: boolean }) {
  const b = decisionBadge(doc.decision);
  const name = doc.originalName ?? KIND_LABEL[doc.kind];
  return (
    <li className="doc">
      <div className="doc-h">
        <div>
          <b>{KIND_LABEL[doc.kind]}</b>
          <span className="muted small block">
            {name} · {formatBytes(doc.sizeBytes)} · Uploaded {formatDateTimeCAT(doc.createdAt)}
          </span>
        </div>
        <StatusPill tone={b.tone} icon={b.icon} label={b.label} />
      </div>
      {doc.reviewerNote ? (
        <p className="small">
          <b>Note from the reviewer:</b> {doc.reviewerNote}
        </p>
      ) : null}
      <div className="row">
        <ViewButton documentId={doc.id} name={name} />
        {doc.decision === "resubmission_required" && canUpload ? (
          <button type="button" className="btn sm primary" onClick={() => onUploadAgain(doc.kind)}>
            Upload again<span className="sr-only"> {KIND_LABEL[doc.kind]}</span>
          </button>
        ) : null}
      </div>
    </li>
  );
}

/**
 * The person's own documents for one application or listing: the newest of each kind as current, older ones as
 * history, and an upload form. The file goes to a server action, never straight to storage.
 */
export function DocumentsPanel({
  id,
  title,
  intro,
  target,
  kinds,
  current,
  history,
  canUpload,
  closedText,
}: {
  id: string;
  title: string;
  intro: string;
  target: PanelTarget;
  kinds: readonly DocumentKind[];
  current: PanelDocument[];
  history: PanelDocument[];
  canUpload: boolean;
  closedText?: string;
}) {
  const [state, action] = useActionState<DocumentState, FormData>(uploadDocumentAction, { status: "idle" });
  const [kind, setKind] = useState<DocumentKind>(kinds[0]);
  const [clientError, setClientError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const e = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  const fileError = clientError ?? e.file;

  function uploadAgain(k: DocumentKind) {
    setKind(k);
    fileRef.current?.focus();
  }

  return (
    <section className="card" aria-labelledby={`${id}-h`}>
      <div className="card-h">
        <div>
          <h2 id={`${id}-h`}>{title}</h2>
          <p className="sub">{intro}</p>
        </div>
      </div>
      <div className="card-b stack">
        {current.length ? (
          <ul className="docs">
            {current.map((d) => (
              <DocItem key={d.id} doc={d} onUploadAgain={uploadAgain} canUpload={canUpload} />
            ))}
          </ul>
        ) : (
          <p className="muted">No documents uploaded yet.</p>
        )}
        {history.length ? (
          <details className="disclose">
            <summary>Earlier uploads ({history.length})</summary>
            <ul className="docs">
              {history.map((d) => (
                <DocItem key={d.id} doc={d} onUploadAgain={uploadAgain} canUpload={false} />
              ))}
            </ul>
          </details>
        ) : null}

        {canUpload ? (
          <form
            action={action}
            className="stack upload"
            noValidate
            aria-label={`Upload a document: ${title}`}
            onSubmit={(ev) => {
              const f = fileRef.current?.files?.[0];
              const c = checkFile(f ? { name: f.name, type: f.type, size: f.size } : null);
              if (!c.ok) {
                ev.preventDefault();
                setClientError(documentMessage(c.code));
                fileRef.current?.focus();
              } else setClientError(null);
            }}
          >
            {"applicationId" in target ? (
              <input type="hidden" name="application_id" value={target.applicationId} />
            ) : (
              <input type="hidden" name="listing_id" value={target.listingId} />
            )}
            {state.status === "success" && state.message ? <Callout tone="ok" title={state.message} role="status" /> : null}
            {state.status === "error" && state.message && !e.file && !e.kind ? <ErrorNotice message={state.message} reference={state.errorRef} /> : null}
            <div className="form-grid">
              <div className="field">
                <label htmlFor={`${id}-kind`}>Kind of document</label>
                <select
                  id={`${id}-kind`}
                  name="kind"
                  value={kind}
                  onChange={(ev) => setKind(ev.target.value as DocumentKind)}
                  aria-invalid={e.kind ? true : undefined}
                  aria-describedby={e.kind ? `${id}-kind-err` : undefined}
                >
                  {kinds.map((k) => (
                    <option key={k} value={k}>
                      {KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
                <FieldError id={`${id}-kind-err`} message={e.kind} />
              </div>
              <div className="field">
                <label htmlFor={`${id}-file`}>File</label>
                <input
                  ref={fileRef}
                  id={`${id}-file`}
                  name="file"
                  type="file"
                  accept={ACCEPT}
                  required
                  onChange={() => setClientError(null)}
                  aria-invalid={fileError ? true : undefined}
                  aria-describedby={`${id}-file-hint${fileError ? ` ${id}-file-err` : ""}`}
                />
                <small className="hint" id={`${id}-file-hint`}>
                  {ALLOWED_TEXT}. Files are private. Only you and the accommodation office reviewing it can open them.
                </small>
                <FieldError id={`${id}-file-err`} message={fileError ?? undefined} />
              </div>
            </div>
            <div className="row">
              <SubmitButton className="btn primary" pendingText="Uploading…">
                Upload
              </SubmitButton>
            </div>
          </form>
        ) : closedText ? (
          <p className="muted">{closedText}</p>
        ) : null}
      </div>
    </section>
  );
}
