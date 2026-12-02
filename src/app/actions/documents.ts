"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { reportError } from "@/lib/errors";
import type { FieldErrors } from "@/lib/validation";
import { CLOSED_STATUSES } from "@/lib/applications/status";
import { checkFile, sniffMime, storagePath } from "@/lib/documents/files";
import { DECISION_CHOICE, REVIEW_NOTE_MAX, decisionBadge, isDocumentKind, isReviewDecision, kindsFor, type ReviewDecision } from "@/lib/documents/labels";
import { documentMessage, storageErrorCode } from "@/lib/documents/messages";
import { signedDocumentUrl } from "@/server/documents";
import { ownerListingIds } from "@/server/owner";
import { requireRole } from "@/server/session";
import { managedListings } from "@/server/tickets";

/**
 * Uploading and viewing documents. The browser never writes to storage: the file comes to this server action, is
 * checked again (type by extension, MIME and first bytes; at most 4 MB), and is uploaded with the person's own session
 * under <their id>/<uuid>-<safe name>. Then the documents row is inserted. Nobody can delete or replace a file, so a
 * failed insert leaves the uploaded file private and unused, and the message says so.
 */
export type DocumentState = {
  status: "idle" | "success" | "error";
  message?: string;
  code?: string;
  errorRef?: string;
  fieldErrors?: FieldErrors;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function refused(code: string, field?: string): DocumentState {
  const message = documentMessage(code);
  return { status: "error", code, message, fieldErrors: field ? { [field]: message } : undefined };
}

function text(form: FormData, name: string): string {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
}

export async function uploadDocumentAction(_prev: DocumentState, form: FormData): Promise<DocumentState> {
  const session = await requireRole(["student", "owner"], sessionPath(form));

  // 1. The form and the file, before anything is read or uploaded.
  const kind = text(form, "kind");
  if (!isDocumentKind(kind) || !kindsFor(session.role).includes(kind)) return refused("KIND_NOT_ALLOWED", "kind");
  const applicationId = text(form, "application_id");
  const listingId = text(form, "listing_id");
  if (session.role === "student" ? !UUID.test(applicationId) || listingId : !UUID.test(listingId) || applicationId) return refused("BAD_INPUT");
  const file = form.get("file");
  const checked = checkFile(file instanceof File ? file : null);
  if (!checked.ok) return refused(checked.code, "file");
  const upload = file as File;
  const bytes = new Uint8Array(await upload.arrayBuffer());
  if (sniffMime(bytes) !== checked.mime) return refused("FILE_TYPE", "file");

  let path: string;
  try {
    const supabase = await createClient();
    // 2. The application or listing must be the person's own, read with their session.
    if (session.role === "student") {
      const { data, error } = await supabase.from("applications").select("id, status").eq("id", applicationId).eq("student_id", session.userId).maybeSingle();
      if (error) throw error;
      if (!data) return refused("NOT_ALLOWED");
      if (CLOSED_STATUSES.includes(data.status)) return refused("APPLICATION_CLOSED");
    } else if (!(await ownerListingIds(supabase, session.userId)).includes(listingId)) {
      return refused("NOT_ALLOWED");
    }

    // 3. Storage first, under the person's own folder.
    path = storagePath(session.userId, randomUUID(), upload.name);
    const stored = await supabase.storage.from("documents").upload(path, bytes, { contentType: checked.mime, upsert: false });
    if (stored.error) {
      const code = storageErrorCode(stored.error);
      const f = reportError("upload document file", stored.error);
      return { status: "error", code, message: documentMessage(code), errorRef: f.reference };
    }

    // 4. Then the row. Only the insertable columns; the review columns keep their defaults.
    const { error: insertError } = await supabase.from("documents").insert({
      uploader_id: session.userId,
      application_id: session.role === "student" ? applicationId : null,
      listing_id: session.role === "owner" ? listingId : null,
      kind,
      storage_path: path,
      original_name: upload.name.slice(0, 200),
      mime_type: checked.mime,
      size_bytes: upload.size,
    });
    if (insertError) {
      const f = reportError("record uploaded document", insertError);
      return { status: "error", code: "SAVED_FILE_UNUSED", message: documentMessage("SAVED_FILE_UNUSED"), errorRef: f.reference };
    }
  } catch (err) {
    unstable_rethrow(err);
    const f = reportError("upload document", err);
    return { status: "error", code: f.code, message: documentMessage(f.code), errorRef: f.reference };
  }
  revalidatePath(session.role === "student" ? "/student" : "/owner", "layout");
  revalidatePath("/admin/documents");
  return { status: "success", message: "Uploaded. It waits for review by the accommodation office." };
}

/** Where a signed-out uploader is sent back to after signing in. */
function sessionPath(form: FormData): string {
  return text(form, "listing_id") ? "/owner/listings" : "/student/documents";
}

export type ViewResult = { ok: true; url: string } | { ok: false; message: string; errorRef?: string };

/**
 * A 60-second signed link to one document. Students and owners: their own uploads only. University administrators:
 * the documents doc_read lets them read. The row is always read first with the person's own session.
 */
export async function viewDocumentAction(documentId: string): Promise<ViewResult> {
  const session = await requireRole(["student", "owner", "university_admin"], "/");
  if (typeof documentId !== "string" || !UUID.test(documentId)) return { ok: false, message: documentMessage("BAD_INPUT") };
  try {
    const supabase = await createClient();
    const link = await signedDocumentUrl(supabase, documentId, session.role === "university_admin" ? null : session.userId);
    if (!link) return { ok: false, message: documentMessage("DOCUMENT_NOT_FOUND") };
    return { ok: true, url: link.url };
  } catch (err) {
    unstable_rethrow(err);
    const f = reportError("view document", err);
    return { ok: false, message: documentMessage("VIEW_FAILED"), errorRef: f.reference };
  }
}


/**
 * Review one document: only review_decision and reviewer_note, guarded on the decision that was read, so a review
 * made in the meantime is never overwritten. University administrators only, and only documents of their
 * institution's applications or ownership proofs on its hostels and partnered listings. The database sets the
 * reviewer and time; verifying an ownership proof also sets the property's public badge (sync_listing_verification).
 */
export async function reviewDocumentAction(_prev: DocumentState, form: FormData): Promise<DocumentState> {
  const session = await requireRole("university_admin", "/admin/documents");
  const documentId = text(form, "document_id");
  const decision = text(form, "decision");
  const note = text(form, "note");
  if (!UUID.test(documentId) || !isReviewDecision(decision)) return refused("BAD_INPUT");
  if (note.length > REVIEW_NOTE_MAX) return { status: "error", message: `Use ${REVIEW_NOTE_MAX} characters or fewer.`, fieldErrors: { note: `Use ${REVIEW_NOTE_MAX} characters or fewer.` } };
  if (DECISION_CHOICE[decision].note === "required" && !note) return refused("NOTE_REQUIRED", "note");
  const institutionId = session.profile.institution_id;
  if (!institutionId) return refused("REVIEW_NOT_ALLOWED");
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("documents")
      .select("id, kind, review_decision, listing_id, applications(institution_id)")
      .eq("id", documentId)
      .maybeSingle();
    if (error) throw error;
    const doc = data as unknown as {
      id: string;
      kind: string;
      review_decision: ReviewDecision;
      listing_id: string | null;
      applications: { institution_id: string | null } | null;
    } | null;
    if (!doc) return refused("DOCUMENT_NOT_FOUND");
    const onApplication = doc.applications?.institution_id === institutionId;
    const onProperty =
      doc.kind === "ownership_proof" &&
      !!doc.listing_id &&
      (await managedListings(supabase, { role: "university_admin", userId: session.userId, institutionId })).some((l) => l.id === doc.listing_id);
    if (!onApplication && !onProperty) return refused("REVIEW_NOT_ALLOWED");

    const { data: updated, error: updateError } = await supabase
      .from("documents")
      .update({ review_decision: decision, reviewer_note: note || null })
      .eq("id", doc.id)
      .eq("review_decision", doc.review_decision)
      .select("id");
    if (updateError) {
      const f = reportError("review document", updateError);
      return { status: "error", code: f.code, message: documentMessage(f.code), errorRef: f.reference };
    }
    if (!updated?.length) return refused("STATE_CHANGED");
  } catch (err) {
    unstable_rethrow(err);
    const f = reportError("review document", err);
    return { status: "error", code: f.code, message: documentMessage(f.code), errorRef: f.reference };
  }
  revalidatePath("/admin/documents");
  revalidatePath("/student", "layout");
  revalidatePath("/owner", "layout");
  return { status: "success", message: `Saved: ${decisionBadge(decision).label}.` };
}
