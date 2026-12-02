"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { reportError } from "@/lib/errors";
import { parseRuleForm, ruleMessage } from "@/lib/rules/form";
import { nextVersion, WEIGHT_KEYS } from "@/lib/rules/weights";
import { createClient } from "@/lib/supabase/server";
import type { FieldErrors } from "@/lib/validation";
import { ruleVersion } from "@/server/rules";
import { requireRole } from "@/server/session";

/**
 * Allocation rule versions, for university administrators only. The administrator's own session; row-level security
 * (rule_all) keeps every read and write inside their institution.
 * - Create: the next version number (highest + 1 for their institution), always inactive.
 * - Edit: a draft only (not active, never used by a run). Only the editable columns, guarded with .eq('active', false).
 *   The database's allocation_rules_freeze trigger refuses the change too (RULE_LOCKED).
 * - Activate: activate_allocation_rule, which switches the active version in one step. Never two updates.
 */
export type RuleFormState = {
  status: "idle" | "success" | "error";
  message?: string;
  code?: string;
  errorRef?: string;
  fieldErrors?: FieldErrors;
  values?: Record<string, string>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIELDS = ["name", ...WEIGHT_KEYS, "hc_institution_eligible", "hc_bed_free", "hc_gender_policy", "hc_room_type", "hc_budget_ceiling"];

function valuesOf(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of FIELDS) {
    const v = form.get(k);
    if (typeof v === "string") out[k] = v;
  }
  return out;
}

function refused(code: string, extra: Partial<RuleFormState> = {}): RuleFormState {
  return { status: "error", code, message: ruleMessage(code), ...extra };
}

function failed(context: string, err: unknown, extra: Partial<RuleFormState> = {}): RuleFormState {
  const f = reportError(context, err);
  return { status: "error", code: f.code, message: ruleMessage(f.code), errorRef: f.reference, ...extra };
}

function idOf(form: FormData): string | null {
  const raw = form.get("rule_id");
  const id = typeof raw === "string" ? raw.trim() : "";
  return UUID.test(id) ? id : null;
}

function refresh() {
  revalidatePath("/admin/rules", "layout");
}

const invalid = (errors: FieldErrors, values: Record<string, string>): RuleFormState => ({
  status: "error",
  code: "BAD_INPUT",
  message: errors.total ?? "Check the highlighted fields.",
  fieldErrors: errors,
  values,
});

export async function createRuleAction(_prev: RuleFormState, form: FormData): Promise<RuleFormState> {
  const session = await requireRole("university_admin", "/admin/rules/new");
  const values = valuesOf(form);
  const institutionId = session.profile.institution_id;
  if (!institutionId) return refused("NO_INSTITUTION", { values });
  const parsed = parseRuleForm(form);
  if (!parsed.ok) return invalid(parsed.errors, values);

  let newId: string;
  try {
    const supabase = await createClient();
    const { data: existing, error: readError } = await supabase.from("allocation_rules").select("version").eq("institution_id", institutionId);
    if (readError) return failed("read rule versions", readError, { values });
    const version = nextVersion((existing ?? []).map((r) => r.version));
    const { data, error } = await supabase
      .from("allocation_rules")
      .insert({ institution_id: institutionId, version, active: false, created_by: session.userId, ...parsed.data })
      .select("id")
      .single();
    if (error) return failed("create rule version", error, { values });
    newId = data.id;
  } catch (err) {
    unstable_rethrow(err);
    return failed("create rule version", err, { values });
  }
  refresh();
  redirect(`/admin/rules/${newId}?saved=1`);
}

export async function updateRuleAction(_prev: RuleFormState, form: FormData): Promise<RuleFormState> {
  const session = await requireRole("university_admin", "/admin/rules");
  const values = valuesOf(form);
  const institutionId = session.profile.institution_id;
  if (!institutionId) return refused("NO_INSTITUTION", { values });
  const id = idOf(form);
  if (!id) return refused("BAD_INPUT", { values });
  const parsed = parseRuleForm(form);
  if (!parsed.ok) return invalid(parsed.errors, values);

  try {
    const supabase = await createClient();
    const current = await ruleVersion(supabase, institutionId, id);
    if (!current) return refused("RULE_NOT_FOUND", { values });
    if (current.state !== "draft") return refused("RULE_LOCKED", { values });
    const { name, hard_constraints, w_room_type, w_budget, w_distance, w_facilities, w_availability } = parsed.data;
    const { data, error } = await supabase
      .from("allocation_rules")
      .update({ name, hard_constraints, w_room_type, w_budget, w_distance, w_facilities, w_availability })
      .eq("id", id)
      .eq("institution_id", institutionId)
      .eq("active", false)
      .select("id");
    if (error) return failed("update rule version", error, { values });
    // No row: it became active in the meantime.
    if (!data?.length) return refused("RULE_LOCKED", { values });
  } catch (err) {
    unstable_rethrow(err);
    return failed("update rule version", err, { values });
  }
  refresh();
  return { status: "success", message: "Saved. This version is still a draft." };
}

export async function activateRuleAction(_prev: RuleFormState, form: FormData): Promise<RuleFormState> {
  const session = await requireRole("university_admin", "/admin/rules");
  const institutionId = session.profile.institution_id;
  if (!institutionId) return refused("NO_INSTITUTION");
  const id = idOf(form);
  if (!id) return refused("BAD_INPUT");

  let version: number;
  try {
    const supabase = await createClient();
    const current = await ruleVersion(supabase, institutionId, id);
    if (!current) return refused("RULE_NOT_FOUND");
    if (current.active) return refused("ALREADY_ACTIVE");
    version = current.version;
    const { error } = await supabase.rpc("activate_allocation_rule", { p_rule: id });
    if (error) return failed("activate rule version", error);
  } catch (err) {
    unstable_rethrow(err);
    return failed("activate rule version", err);
  }
  refresh();
  revalidatePath("/admin", "layout");
  return { status: "success", message: `Version ${version} is now active for new matching runs.` };
}
