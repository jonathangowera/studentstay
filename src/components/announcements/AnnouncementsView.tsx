"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { publishAgainAction, sendAnnouncementAction, type AnnouncementState } from "@/app/actions/announcements";
import { Callout, ErrorNotice } from "@/components/ui/Callout";
import { EmptyState } from "@/components/ui/EmptyState";
import { FieldError } from "@/components/ui/FieldError";
import { Icon } from "@/components/ui/Icon";
import { StatusPill } from "@/components/ui/StatusPill";
import { SubmitButton } from "@/components/ui/SubmitButton";
import type { Role } from "@/lib/auth/roles";
import { AUDIENCE_CHOICE_LABEL, BODY, TITLE, audienceLabel, recipientText, roleChoiceLabel, type Audience } from "@/lib/announcements/audience";

export type ViewItem = { id: string; title: string; body: string; audienceText: string; sentText: string | null; recipientCount: number | null; createdText: string };

type Props = {
  audiences: readonly Audience[];
  roles: readonly Role[];
  institutions: { id: string; code: string; name: string }[];
  listings: { id: string; name: string }[];
  senderInstitutionCode: string | null;
  items: ViewItem[];
  noTargetText?: string;
};

/** Send again one announcement that was saved but not sent. */
function SendAgain({ id, title }: { id: string; title: string }) {
  const [state, action] = useActionState<AnnouncementState, FormData>(publishAgainAction, { status: "idle" });
  return (
    <form action={action} className="stack-s">
      <input type="hidden" name="announcement_id" value={id} />
      <SubmitButton className="btn sm primary" pendingText="Sending…">
        Send<span className="sr-only"> {title}</span>
      </SubmitButton>
      {state.status === "success" && state.message ? <Callout tone="ok" title={state.message} role="status" /> : null}
      {state.status === "error" && state.message ? <ErrorNotice message={state.message} reference={state.errorRef} /> : null}
    </form>
  );
}

/**
 * Announcements for owners, university administrators and system administrators: the form (audience, the property,
 * institution or role, title, body), a native <dialog> to confirm with the audience in words (the number of people is
 * known only after sending), and the person's own announcements. Titles and bodies are plain text, never HTML.
 */
export function AnnouncementsView({ audiences, roles, institutions, listings, senderInstitutionCode, items, noTargetText }: Props) {
  const [state, action] = useActionState<AnnouncementState, FormData>(sendAnnouncementAction, { status: "idle" });
  const v = state.status === "error" ? (state.values ?? {}) : {};
  const [audience, setAudience] = useState<Audience>((v.audience as Audience) || audiences[0]);
  const [summary, setSummary] = useState<{ who: string; title: string; body: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const e = state.status === "error" ? (state.fieldErrors ?? {}) : {};

  useEffect(() => {
    if (state.status !== "idle") dialog.current?.close();
  }, [state]);

  const canSend = audiences.length > 0 && (audiences.some((a) => a !== "listing") || listings.length > 0);

  function review() {
    const f = formRef.current;
    if (!f) return;
    const fd = new FormData(f);
    const who = audienceLabel({
      audience,
      institutionCode: institutions.find((i) => i.id === fd.get("institution_id"))?.code,
      listingName: listings.find((l) => l.id === fd.get("listing_id"))?.name,
      role: String(fd.get("role") ?? ""),
      senderInstitutionCode,
    });
    setSummary({ who, title: String(fd.get("title") ?? "").trim(), body: String(fd.get("body") ?? "").trim() });
    dialog.current?.showModal();
  }

  const fieldProps = (name: string) => ({
    id: `ann-${name}`,
    name,
    "aria-invalid": e[name] ? (true as const) : undefined,
    "aria-describedby": e[name] ? `ann-${name}-err` : undefined,
  });

  return (
    <div className="stack">
      <section className="card" aria-labelledby="ann-new-h">
        <div className="card-h">
          <div>
            <h2 id="ann-new-h">New announcement</h2>
            <p className="sub">Each person gets it in their Notifications. Announcements cannot be edited or deleted after sending.</p>
          </div>
        </div>
        <div className="card-b">
          {!canSend ? (
            <p className="muted">{noTargetText ?? "There is nobody you can send an announcement to yet."}</p>
          ) : (
            <form ref={formRef} action={action} className="stack" noValidate>
              {state.status === "success" && state.message ? <Callout tone="ok" title={state.message} role="status" /> : null}
              {state.status === "error" && state.message && !Object.keys(e).length ? <ErrorNotice message={state.message} reference={state.errorRef} /> : null}
              <fieldset className="field">
                <legend>Who should receive it</legend>
                <div className="stack-s">
                  {audiences.map((a) => (
                    <label className="check" key={a}>
                      <input type="radio" name="audience" value={a} checked={audience === a} onChange={() => setAudience(a)} />
                      {AUDIENCE_CHOICE_LABEL[a]}
                    </label>
                  ))}
                </div>
                <FieldError id="ann-audience-err" message={e.audience} />
              </fieldset>
              {audience === "institution" ? (
                <div className="field">
                  <label htmlFor="ann-institution_id">Institution</label>
                  <select {...fieldProps("institution_id")} defaultValue={v.institution_id ?? institutions[0]?.id}>
                    {institutions.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} ({i.code})
                      </option>
                    ))}
                  </select>
                  <small className="hint">Everyone linked to it: students and staff.</small>
                  <FieldError id="ann-institution_id-err" message={e.institution_id} />
                </div>
              ) : null}
              {audience === "role" ? (
                <div className="field">
                  <label htmlFor="ann-role">Role</label>
                  <select {...fieldProps("role")} defaultValue={v.role ?? roles[0]}>
                    {roles.map((r) => (
                      <option key={r} value={r}>
                        {roleChoiceLabel(r)}
                        {senderInstitutionCode ? ` at ${senderInstitutionCode}` : ""}
                      </option>
                    ))}
                  </select>
                  <FieldError id="ann-role-err" message={e.role} />
                </div>
              ) : null}
              {audience === "listing" ? (
                <div className="field">
                  <label htmlFor="ann-listing_id">Property</label>
                  <select {...fieldProps("listing_id")} defaultValue={v.listing_id ?? listings[0]?.id}>
                    {listings.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                  <small className="hint">Students with a reserved or occupied booking there.</small>
                  <FieldError id="ann-listing_id-err" message={e.listing_id} />
                </div>
              ) : null}
              <div className="field">
                <label htmlFor="ann-title">Title</label>
                <input type="text" {...fieldProps("title")} maxLength={TITLE.max} defaultValue={v.title} required />
                <FieldError id="ann-title-err" message={e.title} />
              </div>
              <div className="field">
                <label htmlFor="ann-body">Message</label>
                <textarea {...fieldProps("body")} rows={5} maxLength={BODY.max} defaultValue={v.body} required />
                <small className="hint">
                  {BODY.min} to {BODY.max.toLocaleString("en")} characters. Plain text: links and formatting are not shown.
                </small>
                <FieldError id="ann-body-err" message={e.body} />
              </div>
              <div className="row">
                <button ref={opener} type="button" className="btn primary" aria-haspopup="dialog" onClick={review}>
                  <Icon name="mail" />
                  <span>Review and send</span>
                </button>
              </div>

              <dialog ref={dialog} className="dlg" aria-labelledby="ann-dlg-h" onClose={() => opener.current?.focus()}>
                <div className="dlg-h">
                  <h2 id="ann-dlg-h">Send this announcement?</h2>
                  <button className="btn ghost sm icon" type="button" onClick={() => dialog.current?.close()} aria-label="Close">
                    <Icon name="x" />
                  </button>
                </div>
                {summary ? (
                  <div className="dlg-b">
                    <p>
                      <b>To:</b> {summary.who}
                    </p>
                    <p className="muted small">The number of people is shown after sending. It cannot be edited or deleted afterwards.</p>
                    <div className="ann-preview">
                      <b>{summary.title || "No title yet"}</b>
                      <p className="plain">{summary.body || "No message yet"}</p>
                    </div>
                  </div>
                ) : null}
                <div className="dlg-f">
                  <button className="btn" type="button" onClick={() => dialog.current?.close()}>
                    Go back
                  </button>
                  <SubmitButton className="btn primary" pendingText="Sending…">
                    Send
                  </SubmitButton>
                </div>
              </dialog>
            </form>
          )}
        </div>
      </section>

      <section className="card" aria-labelledby="ann-list-h">
        <div className="card-h">
          <div>
            <h2 id="ann-list-h">Your announcements</h2>
            <p className="sub">Newest first. Times are Central Africa Time.</p>
          </div>
        </div>
        <div className="card-b">
          {items.length ? (
            <ul className="docs">
              {items.map((a) => (
                <li key={a.id} className="doc">
                  <div className="doc-h">
                    <div>
                      <b>{a.title}</b>
                      <span className="muted small block">To: {a.audienceText}</span>
                    </div>
                    {a.sentText ? <StatusPill tone="ok" icon="check-c" label="Sent" /> : <StatusPill tone="warn" icon="alert" label="Not sent" />}
                  </div>
                  <p className="plain small">{a.body}</p>
                  <p className="muted small">
                    {a.sentText ? `${recipientText(a.recipientCount)} · ${a.sentText}` : `Saved ${a.createdText}. Not sent yet.`}
                  </p>
                  {!a.sentText ? <SendAgain id={a.id} title={a.title} /> : null}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon="mail" title="No announcements yet." />
          )}
        </div>
      </section>
    </div>
  );
}
