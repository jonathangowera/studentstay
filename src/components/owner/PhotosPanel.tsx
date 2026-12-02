"use client";

import Image from "next/image";
import { useActionState, useEffect, useRef, useState } from "react";
import { captionPhotoAction, deletePhotoAction, movePhotoAction, uploadPhotoAction, type PhotoState } from "@/app/actions/photos";
import { Callout, ErrorNotice } from "@/components/ui/Callout";
import { FieldError } from "@/components/ui/FieldError";
import { Icon } from "@/components/ui/Icon";
import { StatusPill } from "@/components/ui/StatusPill";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { CAPTION_MAX, PHOTO_ACCEPT, PHOTO_ALLOWED_TEXT, PHOTO_LIMIT, checkPhoto, photoAlt, photoMessage, sniffImage } from "@/lib/photos/photos";

export type PanelPhoto = {
  id: string;
  url: string | null;
  caption: string | null;
};

const idle: PhotoState = { status: "idle" };

function Result({ state }: { state: PhotoState }) {
  if (state.status === "success" && state.message) return <Callout tone={state.code === "FILE_LEFT" ? "info" : "ok"} title={state.message} role="status" />;
  if (state.status === "error" && state.message && !state.fieldErrors) return <ErrorNotice message={state.message} reference={state.errorRef} />;
  return null;
}

function UploadForm({ listingId, count }: { listingId: string; count: number }) {
  const [state, action] = useActionState(uploadPhotoAction, idle);
  const [clientError, setClientError] = useState<string | null>(null);
  const [firstBytesOk, setFirstBytesOk] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const e = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  const fileError = clientError ?? e.file;

  useEffect(() => {
    if (state.status === "success") formRef.current?.reset();
  }, [state]);

  /** Reads the first bytes as soon as a file is chosen, so a renamed file is refused before it is sent. */
  async function chosen() {
    setClientError(null);
    const f = fileRef.current?.files?.[0];
    if (!f) return setFirstBytesOk(true);
    const c = checkPhoto({ name: f.name, type: f.type, size: f.size });
    if (!c.ok) return setFirstBytesOk(true);
    const head = new Uint8Array(await f.slice(0, 12).arrayBuffer());
    setFirstBytesOk(sniffImage(head) === c.mime);
  }

  return (
    <form
      ref={formRef}
      action={action}
      className="stack upload"
      noValidate
      aria-label="Add a photo"
      onSubmit={(ev) => {
        const f = fileRef.current?.files?.[0];
        const c = checkPhoto(f ? { name: f.name, type: f.type, size: f.size } : null);
        const code = !c.ok ? c.code : !firstBytesOk ? "FILE_TYPE" : null;
        if (code) {
          ev.preventDefault();
          setClientError(photoMessage(code));
          fileRef.current?.focus();
        } else setClientError(null);
      }}
    >
      <input type="hidden" name="listing_id" value={listingId} />
      <h3>Add a photo</h3>
      <Result state={state} />
      <div className="form-grid">
        <div className="field">
          <label htmlFor="photo-file">Photo</label>
          <input
            ref={fileRef}
            id="photo-file"
            name="file"
            type="file"
            accept={PHOTO_ACCEPT}
            required
            onChange={chosen}
            aria-invalid={fileError ? true : undefined}
            aria-describedby={`photo-file-hint${fileError ? " photo-file-err" : ""}`}
          />
          <small className="hint" id="photo-file-hint">
            {PHOTO_ALLOWED_TEXT}. One photo at a time. Use photos of the property, not of people. Photos are public once the property is published.
          </small>
          <FieldError id="photo-file-err" message={fileError ?? undefined} />
        </div>
        <div className="field">
          <label htmlFor="photo-caption">Caption (optional)</label>
          <input
            id="photo-caption"
            name="caption"
            type="text"
            maxLength={CAPTION_MAX}
            aria-invalid={e.caption ? true : undefined}
            aria-describedby={`photo-caption-hint${e.caption ? " photo-caption-err" : ""}`}
          />
          <small className="hint" id="photo-caption-hint">
            Up to {CAPTION_MAX} characters, for example Shared kitchen. Screen readers read it out.
          </small>
          <FieldError id="photo-caption-err" message={e.caption} />
        </div>
      </div>
      <p className="muted small">
        {count} of {PHOTO_LIMIT} photos.
      </p>
      <div className="row">
        <SubmitButton className="btn primary" pendingText="Uploading…">
          Upload photo
        </SubmitButton>
      </div>
    </form>
  );
}

function PhotoItem({
  listingId,
  listingName,
  photo,
  index,
  total,
  onDelete,
}: {
  listingId: string;
  listingName: string;
  photo: PanelPhoto;
  index: number;
  total: number;
  onDelete: (p: PanelPhoto, label: string, el: HTMLButtonElement) => void;
}) {
  const [moveState, move, moving] = useActionState(movePhotoAction, idle);
  const [capState, saveCaption] = useActionState(captionPhotoAction, idle);
  const label = `Photo ${index + 1} of ${total}`;
  const alt = photoAlt(photo.caption, index, listingName);
  const capError = capState.status === "error" ? capState.fieldErrors?.caption : undefined;
  const cid = `cap-${photo.id}`;

  return (
    <li className="doc photo-item">
      <div className="photo-row">
        <div className="photo-thumb">
          {photo.url ? <Image src={photo.url} alt={alt} fill sizes="10rem" /> : <span className="muted small">No preview</span>}
        </div>
        <div className="stack-s photo-info">
          <div className="doc-h">
            <b>{label}</b>
            {index === 0 ? <StatusPill tone="info" icon="check" label="Cover photo" /> : null}
          </div>
          <p className="small">{photo.caption ? photo.caption : <span className="muted">No caption</span>}</p>
        </div>
      </div>
      <Result state={moveState} />
      <Result state={capState} />
      <form action={move} className="row">
        <input type="hidden" name="listing_id" value={listingId} />
        <input type="hidden" name="photo_id" value={photo.id} />
        {index > 0 ? (
          <button className="btn sm" type="submit" name="move" value="up" disabled={moving}>
            Move up<span className="sr-only"> {label}</span>
          </button>
        ) : null}
        {index < total - 1 ? (
          <button className="btn sm" type="submit" name="move" value="down" disabled={moving}>
            Move down<span className="sr-only"> {label}</span>
          </button>
        ) : null}
        {index > 0 ? (
          <button className="btn sm" type="submit" name="move" value="cover" disabled={moving}>
            Make cover<span className="sr-only"> {label}</span>
          </button>
        ) : null}
        <button className="btn sm danger" type="button" aria-haspopup="dialog" onClick={(ev) => onDelete(photo, label, ev.currentTarget)}>
          <Icon name="trash" />
          <span>Delete</span>
          <span className="sr-only"> {label}</span>
        </button>
      </form>
      <details className="disclose">
        <summary>
          Edit caption<span className="sr-only"> of {label}</span>
        </summary>
        <form action={saveCaption} className="stack-s" noValidate>
          <input type="hidden" name="listing_id" value={listingId} />
          <input type="hidden" name="photo_id" value={photo.id} />
          <div className="field">
            <label htmlFor={cid}>Caption</label>
            <input
              id={cid}
              name="caption"
              type="text"
              maxLength={CAPTION_MAX}
              defaultValue={photo.caption ?? ""}
              aria-invalid={capError ? true : undefined}
              aria-describedby={`${cid}-hint${capError ? ` ${cid}-err` : ""}`}
            />
            <small className="hint" id={`${cid}-hint`}>
              Up to {CAPTION_MAX} characters. Leave it empty to remove the caption.
            </small>
            <FieldError id={`${cid}-err`} message={capError} />
          </div>
          <div className="row">
            <SubmitButton className="btn sm primary" pendingText="Saving…">
              Save caption
            </SubmitButton>
          </div>
        </form>
      </details>
    </li>
  );
}

/**
 * The owner's photos of one property: add one at a time, reorder, choose the cover, caption and delete.
 * Files go to a server action, never straight to storage. Works for drafts too.
 */
export function PhotosPanel({ listingId, listingName, photos }: { listingId: string; listingName: string; photos: PanelPhoto[] }) {
  const [delState, del] = useActionState(deletePhotoAction, idle);
  const [target, setTarget] = useState<{
    photo: PanelPhoto;
    label: string;
  } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (delState.status !== "idle") dialog.current?.close();
  }, [delState]);

  function askDelete(photo: PanelPhoto, label: string, el: HTMLButtonElement) {
    opener.current = el;
    setTarget({ photo, label });
    if (!dialog.current?.open) dialog.current?.showModal();
  }

  return (
    <section className="card" aria-labelledby="photos-h">
      <div className="card-h">
        <div>
          <h2 id="photos-h" tabIndex={-1}>
            Photos
          </h2>
          <p className="sub">
            Up to {PHOTO_LIMIT} photos. The first photo is the cover on listing cards. Students see the photos once the property is published.
          </p>
        </div>
      </div>
      <div className="card-b stack">
        <Result state={delState} />
        {photos.length ? (
          <ol className="docs photos-list">
            {photos.map((p, i) => (
              <PhotoItem key={p.id} listingId={listingId} listingName={listingName} photo={p} index={i} total={photos.length} onDelete={askDelete} />
            ))}
          </ol>
        ) : (
          <p className="muted">No photos yet. Listing cards show an illustration until you add one.</p>
        )}
        {photos.length < PHOTO_LIMIT ? (
          <UploadForm listingId={listingId} count={photos.length} />
        ) : (
          <p className="muted">This property has {PHOTO_LIMIT} photos, the most allowed. Delete one to add another.</p>
        )}
      </div>

      <dialog
        ref={dialog}
        className="dlg"
        aria-labelledby="photo-del-h"
        onClose={() => {
          setTarget(null);
          // The Delete button is gone after a delete, so focus returns to the section heading.
          if (opener.current?.isConnected) opener.current.focus();
          else document.getElementById("photos-h")?.focus();
        }}
      >
        {target ? (
          <form action={del} key={target.photo.id}>
            <input type="hidden" name="listing_id" value={listingId} />
            <input type="hidden" name="photo_id" value={target.photo.id} />
            <div className="dlg-h">
              <h2 id="photo-del-h">
                Delete this photo?
                <small className="dlg-sub">
                  {target.label}
                  {target.photo.caption ? `: ${target.photo.caption}` : ""}
                </small>
              </h2>
              <button className="btn ghost sm icon" type="button" onClick={() => dialog.current?.close()} aria-label="Close">
                <Icon name="x" />
              </button>
            </div>
            <div className="dlg-b">
              <p>The photo is removed from the property straight away. This cannot be undone.</p>
              {target.label.startsWith("Photo 1 ") ? <p>It is the cover photo. The next photo becomes the cover.</p> : null}
            </div>
            <div className="dlg-f">
              <button className="btn" type="button" onClick={() => dialog.current?.close()}>
                Cancel
              </button>
              <SubmitButton className="btn danger solid" pendingText="Deleting…">
                Delete photo
              </SubmitButton>
            </div>
          </form>
        ) : null}
      </dialog>
    </section>
  );
}
