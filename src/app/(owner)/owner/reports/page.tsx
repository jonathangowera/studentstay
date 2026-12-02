import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { ReportView } from "@/components/reports/ReportView";
import { reportError } from "@/lib/errors";
import { parsePeriod } from "@/lib/reports/period";
import { createClient } from "@/lib/supabase/server";
import { ownerReport, type Report } from "@/server/reports";
import { requireRole } from "@/server/session";

export const metadata: Metadata = { title: "Reports" };

/** /owner/reports: counts and amounts for the owner's own properties. Read only. */
export default async function OwnerReports({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireRole("owner", "/owner/reports");
  const period = parsePeriod((await searchParams).period);
  let report: Report | null = null;
  let errorRef: string | null = null;
  try {
    report = await ownerReport(await createClient(), session.userId, period);
  } catch (err) {
    unstable_rethrow(err);
    errorRef = reportError("load owner report", err).reference;
  }
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Reports</h1>
          <p className="sub">Counts and amounts for your properties. No names or contact details. Beds by state are always now.</p>
        </div>
      </div>
      <ReportView basePath="/owner/reports" period={period} report={report} errorRef={errorRef} />
    </div>
  );
}
