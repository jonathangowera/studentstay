import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { ReviewQueue } from "@/components/documents/ReviewQueue";
import { ErrorNotice } from "@/components/ui/Callout";
import { EmptyState } from "@/components/ui/EmptyState";
import { REVIEW_DECISIONS, decisionBadge, isReviewDecision } from "@/lib/documents/labels";
import { reportError } from "@/lib/errors";
import { formatDateTimeCAT } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { reviewQueue, type QueueDocument, type QueueFilter } from "@/server/documents";
import { requireRole } from "@/server/session";

export const metadata: Metadata = { title: "Documents" };

/**
 * /admin/documents: documents on the institution's applications (filter by decision), and a separate Property
 * ownership filter for ownership proofs on its hostels and partnered listings. Pending first, then newest.
 */
export default async function AdminDocuments({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireRole("university_admin", "/admin/documents");
  const sp = await searchParams;
  const filter: QueueFilter = { decision: isReviewDecision(sp.decision) ? sp.decision : null, ownership: sp.show === "ownership" };
  const institutionId = session.profile.institution_id;

  let docs: QueueDocument[] = [];
  let errorRef: string | null = null;
  if (institutionId) {
    try {
      docs = await reviewQueue(await createClient(), session.userId, institutionId, filter);
    } catch (err) {
      unstable_rethrow(err);
      errorRef = reportError("load document queue", err).reference;
    }
  }

  const heading = filter.ownership ? "Property ownership" : filter.decision ? decisionBadge(filter.decision).label : "All application documents";
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Documents</h1>
          <p className="sub">Review IDs and proof of enrolment for your institution&apos;s applications, and proof of ownership for properties. Files are private.</p>
        </div>
      </div>
      {!institutionId ? <ErrorNotice message="Your account is not linked to an institution yet." /> : null}
      <ul className="tabs-links" aria-label="Show documents">
        <li>
          <Link href="/admin/documents" aria-current={!filter.decision && !filter.ownership ? "page" : undefined}>
            All
          </Link>
        </li>
        {REVIEW_DECISIONS.map((d) => (
          <li key={d}>
            <Link href={`/admin/documents?decision=${d}`} aria-current={!filter.ownership && filter.decision === d ? "page" : undefined}>
              {decisionBadge(d).label}
            </Link>
          </li>
        ))}
        <li>
          <Link href="/admin/documents?show=ownership" aria-current={filter.ownership ? "page" : undefined}>
            Property ownership
          </Link>
        </li>
      </ul>
      {errorRef ? <ErrorNotice message="We could not load documents just now. Please try again." reference={errorRef} /> : null}
      {institutionId && !errorRef ? (
        <section className="card" aria-labelledby="dq-h">
          <div className="card-h">
            <div>
              <h2 id="dq-h">{heading}</h2>
              <p className="sub">{docs.length === 1 ? "1 document" : `${docs.length} documents`}. Pending first, then newest. Times are Central Africa Time.</p>
            </div>
          </div>
          <div className="card-b">
            {docs.length ? (
              <ReviewQueue
                items={docs.map((d) => ({
                  id: d.id,
                  kind: d.kind,
                  uploaderName: d.uploaderName,
                  about: d.about,
                  originalName: d.originalName,
                  sizeBytes: d.sizeBytes,
                  decision: d.decision,
                  reviewerNote: d.reviewerNote,
                  uploadedText: formatDateTimeCAT(d.createdAt),
                }))}
              />
            ) : (
              <EmptyState icon="file" title="No documents here.">
                Documents appear here when students or owners upload them.
              </EmptyState>
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}
