import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { ActivateRule } from "@/components/rules/ActivateRule";
import { RuleDetails, RuleStatePill } from "@/components/rules/RuleDetails";
import { ErrorNotice } from "@/components/ui/Callout";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { TableWrap } from "@/components/ui/TableWrap";
import { reportError } from "@/lib/errors";
import { formatDateTimeCAT } from "@/lib/format";
import { TERM_MONTHS } from "@/lib/allocation/constants";
import { weightsOf } from "@/lib/rules/weights";
import { createClient } from "@/lib/supabase/server";
import { ruleVersions, type RuleVersion } from "@/server/rules";
import { requireRole } from "@/server/session";

export const metadata: Metadata = { title: "Allocation rules" };

/** /admin/rules: every version for the administrator's institution, with New version, Edit, View, Copy and Activate. */
export default async function AdminRules() {
  const session = await requireRole("university_admin", "/admin/rules");
  const instId = session.profile.institution_id;

  let rules: RuleVersion[] = [];
  let errorRef: string | null = null;
  if (instId) {
    try {
      rules = await ruleVersions(await createClient(), instId);
    } catch (err) {
      unstable_rethrow(err);
      errorRef = reportError("load allocation rules", err).reference;
    }
  }
  const active = rules.find((r) => r.active) ?? null;

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Allocation rules</h1>
          <p className="sub">
            Rules are versioned. A version that is active or has been used for matching cannot be changed. Copy it to a new version
            instead.
          </p>
        </div>
        {instId && !errorRef ? (
          <Link className="btn primary" href="/admin/rules/new">
            <Icon name="plus" />
            <span>New version</span>
          </Link>
        ) : null}
      </div>

      {!instId ? <ErrorNotice message="Your account is not linked to an institution yet." /> : null}
      {errorRef ? <ErrorNotice message="We could not load the rules just now. Please try again." reference={errorRef} /> : null}

      {instId && !errorRef && !rules.length ? (
        <div className="card">
          <EmptyState as="h2" icon="list" title="Your institution has no allocation rule yet.">
            Matching cannot run until there is an active rule. Create a version, then activate it.
          </EmptyState>
        </div>
      ) : null}

      {active ? (
        <>
          <p className="muted">
            Active now: <b>{active.name}</b>, version {active.version}. Hostel prices are per term. They are converted to a monthly
            figure using {TERM_MONTHS} months before they are compared with the budget.
          </p>
          <RuleDetails weights={weightsOf(active)} hard={active.hard_constraints} />
        </>
      ) : null}

      {rules.length ? (
        <section className="card" aria-labelledby="v-h">
          <div className="card-h">
            <div>
              <h2 id="v-h">Versions</h2>
              <p className="sub">Newest first. Times are Central Africa Time.</p>
            </div>
          </div>
          <div className="card-b">
            <TableWrap label="Rule versions">
              <table className="tbl">
                <caption className="sr-only">Rule versions</caption>
                <thead>
                  <tr>
                    <th scope="col">Version</th>
                    <th scope="col">Name</th>
                    <th scope="col">Status</th>
                    <th scope="col">Created</th>
                    <th scope="col">Weights</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rules.map((r) => (
                    <tr key={r.id}>
                      <th scope="row">v{r.version}</th>
                      <td>{r.name}</td>
                      <td>
                        <RuleStatePill state={r.state} runs={r.runs} />
                        {r.state === "active" && r.runs > 0 ? <small className="block">Used by {r.runs} {r.runs === 1 ? "run" : "runs"}</small> : null}
                      </td>
                      <td>
                        <time dateTime={r.created_at}>{formatDateTimeCAT(r.created_at)}</time>
                      </td>
                      <td>
                        <span className="sr-only">Room type, budget, distance, facilities, availability: </span>
                        {r.w_room_type} / {r.w_budget} / {r.w_distance} / {r.w_facilities} / {r.w_availability}
                      </td>
                      <td>
                        <div className="row">
                          {r.state === "draft" ? (
                            <Link className="btn sm" href={`/admin/rules/${r.id}`}>
                              Edit<span className="sr-only"> version {r.version}</span>
                            </Link>
                          ) : (
                            <>
                              <Link className="btn sm" href={`/admin/rules/${r.id}`}>
                                View<span className="sr-only"> version {r.version}</span>
                              </Link>
                              <Link className="btn sm" href={`/admin/rules/new?from=${r.id}`}>
                                Copy to new version<span className="sr-only"> from version {r.version}</span>
                              </Link>
                            </>
                          )}
                          {!r.active ? (
                            <ActivateRule ruleId={r.id} version={r.version} name={r.name} weights={weightsOf(r)} activeVersion={active?.version ?? null} size="sm" />
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </div>
        </section>
      ) : null}
    </div>
  );
}
