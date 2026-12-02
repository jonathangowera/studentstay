import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { ReportView } from "@/components/reports/ReportView";
import { ErrorNotice } from "@/components/ui/Callout";
import { reportError } from "@/lib/errors";
import { parsePeriod } from "@/lib/reports/period";
import { createClient } from "@/lib/supabase/server";
import { adminReport, type Report } from "@/server/reports";
import { requireRole } from "@/server/session";

export const metadata: Metadata = { title: "Reports" };

/** /admin/reports: counts and amounts for the administrator's institution. Read only. */
export default async function AdminReports({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireRole("university_admin", "/admin/reports");
  const period = parsePeriod((await searchParams).period);
  const institutionId = session.profile.institution_id;
  let report: Report | null = null;
  let errorRef: string | null = null;
  if (institutionId) {
    try {
      report = await adminReport(await createClient(), institutionId, period);
    } catch (err) {
      unstable_rethrow(err);
      errorRef = reportError("load admin report", err).reference;
    }
  }
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Reports</h1>
          <p className="sub">Counts and amounts for your institution. No names, student numbers or document details.</p>
        </div>
      </div>
      {!institutionId ? <ErrorNotice message="Your account is not linked to an institution yet." /> : null}
      {institutionId ? <ReportView basePath="/admin/reports" period={period} report={report} errorRef={errorRef} /> : null}
    </div>
  );
}
