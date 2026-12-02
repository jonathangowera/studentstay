/**
 * Document kinds and review pills. Every pill has an icon, a text and a tone (CLAUDE.md rule 5).
 * Wording follows rule 4: "Verification pending", "Requires review"; never safe, secure, legal, guaranteed or genuine.
 */
import type { Database } from "@/lib/database.types";
import type { Role } from "@/lib/auth/roles";
import type { Badge } from "@/lib/listings/labels";

type Enums = Database["public"]["Enums"];
export type DocumentKind = Enums["document_kind"];
export type ReviewDecision = Enums["review_decision"];

export const DOCUMENT_KINDS: readonly DocumentKind[] = ["national_id", "proof_of_enrolment", "ownership_proof"];

export const KIND_LABEL: Record<DocumentKind, string> = {
  national_id: "National ID or passport",
  proof_of_enrolment: "Proof of enrolment",
  ownership_proof: "Proof of ownership",
};

/** What each role may upload (doc_insert). */
export const KINDS_FOR: Partial<Record<Role, readonly DocumentKind[]>> = {
  student: ["national_id", "proof_of_enrolment"],
  owner: ["national_id", "ownership_proof"],
};

export function kindsFor(role: Role): readonly DocumentKind[] {
  return KINDS_FOR[role] ?? [];
}

export const REVIEW_DECISIONS: readonly ReviewDecision[] = ["pending", "verified", "resubmission_required", "requires_review"];

const DECISION_BADGE: Record<ReviewDecision, Badge> = {
  pending: { label: "Verification pending", tone: "warn", icon: "clock" },
  verified: { label: "Verified", tone: "ok", icon: "shield-check" },
  resubmission_required: { label: "Resubmission required", tone: "bad", icon: "alert" },
  requires_review: { label: "Requires review", tone: "bad", icon: "alert" },
};

export function decisionBadge(d: ReviewDecision | string | null | undefined): Badge {
  return DECISION_BADGE[d as ReviewDecision] ?? DECISION_BADGE.pending;
}

/** The reviewer's note: at most this many characters. */
export const REVIEW_NOTE_MAX = 500;

/** The choices in the review dialog. A note is required for the last two. */
export const DECISION_CHOICE: Record<ReviewDecision, { label: string; hint: string; note: "optional" | "required" }> = {
  pending: { label: "Keep pending", hint: "Leave it for later.", note: "optional" },
  verified: { label: "Verified", hint: "The details match. Not a guarantee.", note: "optional" },
  resubmission_required: { label: "Ask to upload again", hint: "The uploader sees your note and an Upload again button.", note: "required" },
  requires_review: { label: "Requires review", hint: "Something needs a closer look. The uploader sees your note.", note: "required" },
};

export function isReviewDecision(v: unknown): v is ReviewDecision {
  return typeof v === "string" && (REVIEW_DECISIONS as readonly string[]).includes(v);
}

export function isDocumentKind(v: unknown): v is DocumentKind {
  return typeof v === "string" && (DOCUMENT_KINDS as readonly string[]).includes(v);
}
