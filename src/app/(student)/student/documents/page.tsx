import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { DocumentsPanel } from "@/components/documents/DocumentsPanel";
import { ErrorNotice } from "@/components/ui/Callout";
import { EmptyState } from "@/components/ui/EmptyState";
import { CLOSED_STATUSES } from "@/lib/applications/status";
import { kindsFor } from "@/lib/documents/labels";
import { reportError } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";
import { myApplications, type MyApplication } from "@/server/applications";
import { groupCurrent, studentDocuments, type StudentDocument } from "@/server/documents";
import { requireRole } from "@/server/session";

export const metadata: Metadata = { title: "Documents" };

/** /student/documents: all the student's documents, by application. Uploads only for open applications. */
export default async function StudentDocuments() {
  const session = await requireRole("student", "/student/documents");
  let apps: MyApplication[] = [];
  let docs: StudentDocument[] = [];
  let errorRef: string | null = null;
  try {
    const supabase = await createClient();
    [apps, docs] = await Promise.all([myApplications(supabase, session.userId), studentDocuments(supabase, session.userId)]);
  } catch (err) {
    unstable_rethrow(err);
    errorRef = reportError("load student documents", err).reference;
  }

  // Open applications, and closed ones that have documents.
  const shown = apps.filter((a) => !CLOSED_STATUSES.includes(a.status) || docs.some((d) => d.applicationId === a.id));

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Documents</h1>
          <p className="sub">Your ID and proof of enrolment, by application. Files are private. Nobody can delete or replace a file: upload a new one instead.</p>
        </div>
      </div>
      {errorRef ? <ErrorNotice message="We could not load your documents just now. Please try again." reference={errorRef} /> : null}
      {!errorRef && !shown.length ? (
        <div className="card">
          <EmptyState as="h2" icon="file" title="No applications yet.">
            Documents belong to an application. <Link href="/listings">Find a place</Link> or start an application first.
          </EmptyState>
        </div>
      ) : null}
      {shown.map((a) => {
        const g = groupCurrent(docs.filter((d) => d.applicationId === a.id));
        return (
          <DocumentsPanel
            key={a.id}
            id={`docs-${a.reference}`}
            title={`Application ${a.reference}`}
            intro="The accommodation office reviews these documents."
            target={{ applicationId: a.id }}
            kinds={kindsFor("student")}
            current={g.current}
            history={g.history}
            canUpload={!CLOSED_STATUSES.includes(a.status)}
            closedText="This application is closed, so no more documents can be added."
          />
        );
      })}
    </div>
  );
}
