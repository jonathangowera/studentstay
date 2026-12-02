import "server-only";

/**
 * Allocation rule versions for the administrator's rules screens. Always the administrator's OWN session:
 * row-level security (rule_all) limits rules to their institution. Columns named. No service role.
 *
 * "Used" comes from a head count of allocation_runs per rule id. Runs are readable when their application is
 * (run_read), and a run's rule always belongs to the application's institution (record_recommendation checks it).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { RULE_COLUMNS, rulesFor, type Rule } from "@/server/admin";

type Client = SupabaseClient<Database>;

export type RuleState = "active" | "used" | "draft";
export type RuleVersion = Rule & { runs: number; state: RuleState };

/** Active wins. Otherwise Used when any run has used it, else Draft. Only a draft can be edited. */
export function ruleState(active: boolean, runs: number): RuleState {
  if (active) return "active";
  return runs > 0 ? "used" : "draft";
}

async function runCount(supabase: Client, ruleId: string): Promise<number> {
  const { count, error } = await supabase.from("allocation_runs").select("id", { count: "exact", head: true }).eq("rule_id", ruleId);
  if (error) throw error;
  return count ?? 0;
}

async function withUse(supabase: Client, rule: Rule): Promise<RuleVersion> {
  const runs = await runCount(supabase, rule.id);
  return { ...rule, runs, state: ruleState(rule.active, runs) };
}

/** Every version for the institution, newest first, with whether each is active and how many runs used it. */
export async function ruleVersions(supabase: Client, institutionId: string): Promise<RuleVersion[]> {
  const rules = await rulesFor(supabase, institutionId);
  return Promise.all(rules.map((r) => withUse(supabase, r)));
}

/** One version, only if it belongs to the institution. Null when it does not exist or cannot be read. */
export async function ruleVersion(supabase: Client, institutionId: string, ruleId: string): Promise<RuleVersion | null> {
  const { data, error } = await supabase.from("allocation_rules").select(RULE_COLUMNS).eq("id", ruleId).eq("institution_id", institutionId).maybeSingle();
  if (error) throw error;
  return data ? withUse(supabase, data) : null;
}
