import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { shortName } from "@/lib/bookings/labels";
import type { DocumentKind, ReviewDecision } from "@/lib/documents/labels";
import { managedListings } from "./tickets";

/**
 * Document reads. Always the person's own session: doc_read decides the rows. Columns are named; the automated check
 * (auto_result, auto_checked_at) is not built and never read. storage_path is read only to make a signed link.
 */
type Client = SupabaseClient<Database>;

export type DocumentRow = {
  id: string;
  kind: DocumentKind;
  applicationId: string | null;
  listingId: string | null;
  originalName: string | null;
  mimeType: string;
  sizeBytes: number;
  decision: ReviewDecision;
  reviewerNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
};

export const DOCUMENT_COLUMNS =
  "id, kind, application_id, listing_id, original_name, mime_type, size_bytes, review_decision, reviewer_note, reviewed_at, created_at" as const;

type Raw = {
  id: string;
  kind: DocumentKind;
  application_id: string | null;
  listing_id: string | null;
  original_name: string | null;
  mime_type: string;
  size_bytes: number;
  review_decision: ReviewDecision;
  reviewer_note: string | null;
  reviewed_at: string | null;
  created_at: string;
};

function toRow(r: Raw): DocumentRow {
  return {
    id: r.id,
    kind: r.kind,
    applicationId: r.application_id,
    listingId: r.listing_id,
    originalName: r.original_name,
    mimeType: r.mime_type,
    sizeBytes: r.size_bytes,
    decision: r.review_decision,
    reviewerNote: r.reviewer_note,
    reviewedAt: r.reviewed_at,
    createdAt: r.created_at,
  };
}

/** The newest document of each kind (per application or listing) is current; older ones are history. */
export function groupCurrent<T extends { kind: DocumentKind; applicationId: string | null; listingId: string | null; createdAt: string }>(
  docs: readonly T[],
): { current: T[]; history: T[] } {
  const sorted = [...docs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const seen = new Set<string>();
  const current: T[] = [];
  const history: T[] = [];
  for (const d of sorted) {
    const key = `${d.kind}|${d.applicationId ?? ""}|${d.listingId ?? ""}`;
    if (seen.has(key)) history.push(d);
    else {
      seen.add(key);
      current.push(d);
    }
  }
  return { current, history };
}

export type StudentDocument = DocumentRow & { reference: string | null };

/** Every document the student uploaded, newest first, with the application reference. */
export async function studentDocuments(supabase: Client, userId: string): Promise<StudentDocument[]> {
  const { data, error } = await supabase
    .from("documents")
    .select(`${DOCUMENT_COLUMNS}, applications(reference)`)
    .eq("uploader_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as unknown as (Raw & { applications: { reference: string } | null })[]).map((r) => ({
    ...toRow(r),
    reference: r.applications?.reference ?? null,
  }));
}

/** The person's own documents on one application, newest first. */
export async function applicationDocuments(supabase: Client, userId: string, applicationId: string): Promise<DocumentRow[]> {
  const { data, error } = await supabase
    .from("documents")
    .select(DOCUMENT_COLUMNS)
    .eq("application_id", applicationId)
    .eq("uploader_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as Raw[]).map(toRow);
}

/** The owner's own documents on one listing, newest first. */
export async function listingDocuments(supabase: Client, userId: string, listingId: string): Promise<DocumentRow[]> {
  const { data, error } = await supabase
    .from("documents")
    .select(DOCUMENT_COLUMNS)
    .eq("listing_id", listingId)
    .eq("uploader_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as Raw[]).map(toRow);
}

export type QueueDocument = DocumentRow & { uploaderName: string; about: string };

export type QueueFilter = { decision: ReviewDecision | null; ownership: boolean };

/** Pending first, then newest first. */
export function queueOrder<T extends { decision: ReviewDecision; createdAt: string }>(docs: readonly T[]): T[] {
  return [...docs].sort((a, b) => Number(b.decision === "pending") - Number(a.decision === "pending") || b.createdAt.localeCompare(a.createdAt));
}

/**
 * The administrator's review queue.
 * - Applications: documents on applications of their institution (applications.institution_id).
 * - Property ownership: ownership proofs on hostels their institution runs and listings partnered with it
 *   (the listings doc_review allows). Verifying one sets the listing's public badge.
 * Names: first name and last initial of their own institution's students; owners' profiles are not readable, so
 * ownership proofs show "Property owner".
 */
export async function reviewQueue(supabase: Client, userId: string, institutionId: string | null, filter: QueueFilter): Promise<QueueDocument[]> {
  if (!institutionId) return [];
  const out: QueueDocument[] = [];

  if (filter.ownership) {
    const listings = await managedListings(supabase, { role: "university_admin", userId, institutionId });
    if (!listings.length) return [];
    const names = new Map(listings.map((l) => [l.id, l.name]));
    const { data, error } = await supabase
      .from("documents")
      .select(DOCUMENT_COLUMNS)
      .eq("kind", "ownership_proof")
      .in("listing_id", [...names.keys()])
      .order("created_at", { ascending: false });
    if (error) throw error;
    for (const r of (data ?? []) as Raw[]) {
      if (!r.listing_id || !names.has(r.listing_id)) continue;
      out.push({ ...toRow(r), uploaderName: "Property owner", about: `Property: ${names.get(r.listing_id)}` });
    }
    return queueOrder(out);
  }

  let q = supabase
    .from("documents")
    .select(`${DOCUMENT_COLUMNS}, uploader:profiles!documents_uploader_id_fkey(full_name), applications!inner(reference, institution_id)`)
    .eq("applications.institution_id", institutionId);
  if (filter.decision) q = q.eq("review_decision", filter.decision);
  const { data, error } = await q.order("created_at", { ascending: false });
  if (error) throw error;
  type AppRaw = Raw & { uploader: { full_name: string | null } | null; applications: { reference: string; institution_id: string } | null };
  for (const r of (data ?? []) as unknown as AppRaw[]) {
    // Only this institution's applications, even if the database returned more.
    if (r.applications?.institution_id !== institutionId) continue;
    out.push({ ...toRow(r), uploaderName: shortName(r.uploader?.full_name) ?? "Student", about: `Application ${r.applications.reference}` });
  }
  return queueOrder(out);
}

/**
 * A 60-second signed link to one document's file. The row is read first with the person's own session (doc_read
 * decides); only then is the link made, also with their session (the storage policy checks it again). Never a public URL.
 */
export async function signedDocumentUrl(
  supabase: Client,
  documentId: string,
  /** Students and owners: only their own uploads. Null for administrators (doc_read decides). */
  uploaderId: string | null = null,
): Promise<{ url: string; name: string | null } | null> {
  let q = supabase.from("documents").select("id, storage_path, original_name").eq("id", documentId);
  if (uploaderId) q = q.eq("uploader_id", uploaderId);
  const { data, error } = await q.maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const signed = await supabase.storage.from("documents").createSignedUrl(data.storage_path, 60);
  if (signed.error) throw signed.error;
  return { url: signed.data.signedUrl, name: data.original_name };
}
