import type { Metadata } from "next";
import Link from "next/link";
import { notFound, unstable_rethrow } from "next/navigation";
import { ActivateRule } from "@/components/rules/ActivateRule";
import { RuleDetails, RuleStatePill } from "@/components/rules/RuleDetails";
import { RuleForm } from "@/components/rules/RuleForm";
import { Callout, ErrorNotice } from "@/components/ui/Callout";
import { Icon } from "@/components/ui/Icon";
import { activeConstraints } from "@/lib/allocation/engine";
import { reportError } from "@/lib/errors";
import { formatDateTimeCAT } from "@/lib/format";
import { weightsOf } from "@/lib/rules/weights";
import { createClient } from "@/lib/supabase/server";
import { ruleVersion, ruleVersions, type RuleVersion } from "@/server/rules";
import { requireRole } from "@/server/session";

export const metadata: Metadata = { title: "Rule version" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * /admin/rules/[id]: a draft can be edited and activated. An active or used version is shown read only, with
 * "Copy to new version" (and Activate when it is not the active one).
 */
export default async function RuleVersionPage(props: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await props.params;
  const session = await requireRole("university_admin", UUID.test(id) ? `/admin/rules/${id}` : "/admin/rules");
  if (!UUID.test(id)) notFound();
  const saved = (await props.searchParams).saved === "1";
  const instId = session.profile.institution_id;

  let rule: RuleVersion | null = null;
  let activeVersion: number | null = null;
  let errorRef: string | null = null;
  if (instId) {
    try {
      const supabase = await createClient();
      const [one, all] = await Promise.all([ruleVersion(supabase, instId, id), ruleVersions(supabase, instId)]);
      rule = one;
      activeVersion = all.find((r) => r.active)?.version ?? null;
    } catch (err) {
      unstable_rethrow(err);
      errorRef = reportError("load rule version", err).reference;
    }
    if (!errorRef && !rule) notFound();
  }

  return (
    <div className="stack">
      <p>
        <Link href="/admin/rules" className="back">
          <Icon name="arrow-l" />
          <span>Allocation rules</span>
        </Link>
      </p>
      <div className="page-head">
        <div>
          <h1>{rule ? `Version ${rule.version}: ${rule.name}` : "Rule version"}</h1>
          {rule ? (
            <p className="sub">
              Created <time dateTime={rule.created_at}>{formatDateTimeCAT(rule.created_at)}</time>.
            </p>
          ) : null}
        </div>
        {rule ? <RuleStatePill state={rule.state} runs={rule.runs} /> : null}
      </div>
      {!instId ? <ErrorNotice message="Your account is not linked to an institution yet." /> : null}
      {errorRef ? <ErrorNotice message="We could not load this version just now. Please try again." reference={errorRef} /> : null}
      {saved && rule?.state === "draft" ? <Callout tone="ok" title={`Saved as version ${rule.version}, a draft.`} role="status" /> : null}

      {rule ? (
        rule.state === "draft" ? (
          <>
            <section className="card" aria-labelledby="er-h">
              <div className="card-h">
                <div>
                  <h2 id="er-h">Edit this draft</h2>
                  <p className="sub">No matching run has used it yet, so it can still be changed.</p>
                </div>
              </div>
              <div className="card-b">
                <RuleForm mode="edit" ruleId={rule.id} initial={{ name: rule.name, weights: weightsOf(rule), hard: activeConstraints(rule.hard_constraints) }} />
              </div>
            </section>
            <section className="card" aria-labelledby="ac-h">
              <div className="card-h">
                <div>
                  <h2 id="ac-h">Activate</h2>
                  <p className="sub">Save your changes first. Activating uses the version as saved.</p>
                </div>
              </div>
              <div className="card-b">
                <ActivateRule ruleId={rule.id} version={rule.version} name={rule.name} weights={weightsOf(rule)} activeVersion={activeVersion} />
              </div>
            </section>
          </>
        ) : (
          <>
            <Callout tone="info" title="This version cannot be changed.">
              {rule.state === "active"
                ? "It is the active version. To change the rules, copy it to a new version, then activate that one."
                : `It was used by ${rule.runs} matching ${rule.runs === 1 ? "run" : "runs"}, so past recommendations can always be explained. Copy it to a new version to change it.`}
            </Callout>
            <div className="row">
              <Link className="btn primary" href={`/admin/rules/new?from=${rule.id}`}>
                <Icon name="layers" />
                <span>Copy to new version</span>
              </Link>
              {!rule.active ? <ActivateRule ruleId={rule.id} version={rule.version} name={rule.name} weights={weightsOf(rule)} activeVersion={activeVersion} /> : null}
            </div>
            <RuleDetails weights={weightsOf(rule)} hard={rule.hard_constraints} />
          </>
        )
      ) : null}
    </div>
  );
}
