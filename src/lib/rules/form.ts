/**
 * The rule version form: name, five weights, five hard-constraint switches. Pure and unit tested.
 * Also the plain-language text for each switch and the friendly messages for this feature.
 */
import { CONSTRAINT_TEXT } from "@/lib/allocation/labels";
import { CONSTRAINT_ORDER, type HardConstraintKey } from "@/lib/allocation/types";
import type { FieldErrors, Parsed } from "@/lib/validation";
import { parseWeights, type RuleWeights } from "./weights";

export const NAME = { min: 3, max: 80 } as const;

export type HardConstraints = Record<HardConstraintKey, boolean>;
export type RuleDraft = RuleWeights & { name: string; hard_constraints: HardConstraints };

/** What happens when a switch is turned off. Matches the engine (src/lib/allocation/engine.ts). */
export const CONSTRAINT_OFF_TEXT: Record<HardConstraintKey, string> = {
  institution_eligible: "Rooms at properties your institution does not recognise can be recommended.",
  bed_free: "Changes little: a room is still recommended only with a bed that is free or held for this application.",
  gender_policy: "Rooms whose gender policy does not match who can stay can be recommended.",
  room_type: "Other room types can be recommended. They get 40 instead of 100 points for room type.",
  budget_ceiling: "Rooms above the student's budget can be recommended. They get fewer points for budget fit.",
};

export const OFF_WARNING =
  "Turning off a hard rule lets rooms that break it appear in recommendations. An administrator still decides every allocation.";

/** The five switches in the engine's order, with their title, what they check and what turning them off does. */
export const CONSTRAINT_FIELDS = CONSTRAINT_ORDER.map((key) => ({ key, ...CONSTRAINT_TEXT[key], offText: CONSTRAINT_OFF_TEXT[key] }));

/** A checkbox sends "on" when ticked and nothing when not. All five keys are always written. */
export function parseConstraints(get: (name: string) => unknown): HardConstraints {
  return Object.fromEntries(CONSTRAINT_ORDER.map((k) => [k, get(`hc_${k}`) === "on"])) as HardConstraints;
}

export function parseRuleForm(form: FormData): Parsed<RuleDraft> {
  const get = (k: string) => form.get(k);
  const errors: FieldErrors = {};
  const rawName = get("name");
  const name = typeof rawName === "string" ? rawName.trim().replace(/\s+/g, " ") : "";
  if (name.length < NAME.min || name.length > NAME.max) errors.name = `Give a name of ${NAME.min} to ${NAME.max} characters.`;
  const weights = parseWeights(get);
  if (!weights.ok) Object.assign(errors, weights.errors);
  if (Object.keys(errors).length || !weights.ok) return { ok: false, errors };
  return { ok: true, data: { name, ...weights.data, hard_constraints: parseConstraints(get) } };
}

/** Friendly messages for rule editing. Codes come from src/lib/errors.ts or from the app's own checks. */
export function ruleMessage(code: string): string {
  switch (code) {
    case "RULE_LOCKED":
      return "This version is active or has been used for matching, so it cannot be changed. Copy it to a new version instead.";
    case "RULE_NOT_FOUND":
      return "We could not find that rule version.";
    case "NOT_ALLOWED":
    case "42501":
      return "You can only change your own institution's allocation rules.";
    case "VERSION_TAKEN":
    case "23505":
      return "Someone saved a new version at the same moment. Nothing was saved. Please try again.";
    case "23514":
      return "The weights must be whole numbers from 0 to 100 that total exactly 100.";
    case "ALREADY_ACTIVE":
      return "This version is already active.";
    case "NO_INSTITUTION":
      return "Your account is not linked to an institution yet.";
    case "BAD_INPUT":
    default:
      return "Something went wrong. Please try again.";
  }
}
