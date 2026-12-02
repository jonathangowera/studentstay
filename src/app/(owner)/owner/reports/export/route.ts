import { unstable_rethrow } from "next/navigation";
import { reportError } from "@/lib/errors";
import { parsePeriod } from "@/lib/reports/period";
import { createClient } from "@/lib/supabase/server";
import { csvErrorResponse, csvResponse } from "@/server/report-csv";
import { ownerReport } from "@/server/reports";
import { requireRole } from "@/server/session";

/** GET /owner/reports/export?period=...: the owner report as CSV. requireRole first, then the same reads. */
export async function GET(request: Request): Promise<Response> {
  const session = await requireRole("owner", "/owner/reports");
  const period = parsePeriod(new URL(request.url).searchParams.get("period"));
  try {
    return csvResponse("owner", await ownerReport(await createClient(), session.userId, period), period);
  } catch (err) {
    unstable_rethrow(err);
    return csvErrorResponse(reportError("export owner report", err).reference);
  }
}
