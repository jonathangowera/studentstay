import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { RuleForm } from "@/components/rules/RuleForm";
import { ErrorNotice } from "@/components/ui/Callout";
import { Icon } from "@/components/ui/Icon";
import { activeConstraints } from "@/lib/allocation/engine";
import { reportError } from "@/lib/errors";
import { nextVersion, weightsOf, type RuleWeights } from "@/lib/rules/weights";
import { createClient } from "@/lib/supabase/server";
import { ruleVersions, type RuleVersion } from "@/server/rules";
import { requireRole } from "@/server/session";

export const metadata: Metadata = { title: "New rule version" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Used only when the institution has no version yet. Every hard rule on. */
const STARTING_WEIGHTS: RuleWeights = { w_room_type: 20, w_budget: 20, w_distance: 20, w_facilities: 20, w_availability: 20 };

/**
 * /admin/rules/new: a new version, filled from the active version, or from ?from=<id> ("Copy to new version").
 * Saved as the next version number, not active.
 */
export default async function NewRuleVersion({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireRole("university_admin", "/admin/rules/new");
  const instId = session.profile.institution_id;
  const from = (await searchParams).from;
  const fromId = typeof from === "string" && UUID.test(from) ? from : null;

  let rules: RuleVersion[] = [];
  let errorRef: string | null = null;
  if (instId) {
    try {
      rules = await ruleVersions(await createClient(), instId);
    } catch (err) {
      unstable_rethrow(err);
      errorRef = reportError("load allocation rules for a new version", err).reference;
    }
  }
  const source = (fromId ? rules.find((r) => r.id === fromId) : null) ?? rules.find((r) => r.active) ?? null;
  const version = nextVersion(rules.map((r) => r.version));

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
          <h1>New rule version</h1>
          <p className="sub">
            {source ? `Version ${version}, copied from version ${source.version}. ` : `Version ${version}. `}
            It is saved as a draft and is not used until you activate it.
          </p>
        </div>
      </div>
      {!instId ? <ErrorNotice message="Your account is not linked to an institution yet." /> : null}
      {errorRef ? <ErrorNotice message="We could not load the rules just now. Please try again." reference={errorRef} /> : null}
      {fromId && !errorRef && instId && !rules.some((r) => r.id === fromId) ? (
        <ErrorNotice message="We could not find the version to copy, so the form starts from the active version." />
      ) : null}
      {instId && !errorRef ? (
        <section className="card" aria-labelledby="nr-h">
          <div className="card-h">
            <h2 id="nr-h">Version {version}</h2>
          </div>
          <div className="card-b">
            <RuleForm
              mode="create"
              initial={{
                name: source ? source.name : "",
                weights: source ? weightsOf(source) : STARTING_WEIGHTS,
                hard: activeConstraints(source?.hard_constraints ?? {}),
              }}
            />
          </div>
        </section>
      ) : null}
    </div>
  );
}
