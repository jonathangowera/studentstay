import { unstable_rethrow } from "next/navigation";
import { reportError } from "@/lib/errors";
import { parsePeriod } from "@/lib/reports/period";
import { createClient } from "@/lib/supabase/server";
import { csvErrorResponse, csvResponse } from "@/server/report-csv";
import { adminReport } from "@/server/reports";
import { requireRole } from "@/server/session";

/** GET /admin/reports/export?period=...: the administrator report as CSV. requireRole first, then the same reads. */
export async function GET(request: Request): Promise<Response> {
  const session = await requireRole("university_admin", "/admin/reports");
  const period = parsePeriod(new URL(request.url).searchParams.get("period"));
  const institutionId = session.profile.institution_id;
  if (!institutionId) return new Response("Your account is not linked to an institution yet.\n", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  try {
    return csvResponse("admin", await adminReport(await createClient(), institutionId, period), period);
  } catch (err) {
    unstable_rethrow(err);
    return csvErrorResponse(reportError("export admin report", err).reference);
  }
}
