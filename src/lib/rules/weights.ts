/**
 * Allocation rule versions: the five weights, the next version number and a plain-language summary.
 * Pure and unit tested. The database checks the same things (each weight 0 to 100, total exactly 100).
 */
import type { FieldErrors, Parsed } from "@/lib/validation";

export const WEIGHT_KEYS = ["w_room_type", "w_budget", "w_distance", "w_facilities", "w_availability"] as const;
export type WeightKey = (typeof WEIGHT_KEYS)[number];
export type RuleWeights = Record<WeightKey, number>;

export const WEIGHT_LABEL: Record<WeightKey, string> = {
  w_room_type: "Room type",
  w_budget: "Budget fit",
  w_distance: "Distance to campus",
  w_facilities: "Facilities",
  w_availability: "Availability confidence",
};

export const WEIGHT_HINT: Record<WeightKey, string> = {
  w_room_type: "The room type the student asked for.",
  w_budget: "How far the monthly price is within the student's budget.",
  w_distance: "How close the property is to campus.",
  w_facilities: "How many of the student's preferred facilities the property has.",
  w_availability: "How recently the owner confirmed the beds.",
};

export const TOTAL = 100;

const WHOLE = /^\d{1,3}$/;
const WEIGHT_ERROR = "Enter a whole number from 0 to 100.";

/** One weight from the form: a whole number from 0 to 100. Negatives, decimals and anything else are refused. */
export function parseWeight(raw: unknown): { ok: true; value: number } | { ok: false; error: string } {
  const s = typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
  if (!WHOLE.test(s)) return { ok: false, error: WEIGHT_ERROR };
  const value = Number(s);
  return value <= TOTAL ? { ok: true, value } : { ok: false, error: WEIGHT_ERROR };
}

/** "Total: 90 of 100. Add 10." The running total under the weights. */
export function totalHint(total: number): string {
  if (total === TOTAL) return `Total: ${TOTAL} of ${TOTAL}.`;
  if (total < TOTAL) return `Total: ${total} of ${TOTAL}. Add ${TOTAL - total}.`;
  return `Total: ${total} of ${TOTAL}. Remove ${total - TOTAL}.`;
}

/** The running total of what is typed so far. Anything that is not a valid weight counts as 0 and is reported. */
export function liveTotal(values: Partial<Record<WeightKey, string>>): { total: number; valid: boolean } {
  let total = 0;
  let valid = true;
  for (const k of WEIGHT_KEYS) {
    const p = parseWeight(values[k] ?? "");
    if (p.ok) total += p.value;
    else valid = false;
  }
  return { total, valid: valid && total === TOTAL };
}

/** All five weights, each a whole number from 0 to 100, totalling exactly 100. The total's error is under "total". */
export function parseWeights(get: (name: string) => unknown): Parsed<RuleWeights> {
  const errors: FieldErrors = {};
  const out = {} as RuleWeights;
  for (const k of WEIGHT_KEYS) {
    const p = parseWeight(get(k));
    if (p.ok) out[k] = p.value;
    else errors[k] = p.error;
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  const total = WEIGHT_KEYS.reduce((a, k) => a + out[k], 0);
  if (total !== TOTAL) return { ok: false, errors: { total: `The weights must total exactly ${TOTAL}. ${totalHint(total)}` } };
  return { ok: true, data: out };
}

/** The next version for one institution: the highest so far plus one, or 1 when there is none. */
export function nextVersion(versions: readonly number[]): number {
  return versions.reduce((max, v) => (Number.isInteger(v) && v > max ? v : max), 0) + 1;
}

/** "Distance to campus counts for 30 of 100 points." One line per weight, in the form's order. */
export function ruleSummary(w: RuleWeights): string[] {
  return WEIGHT_KEYS.map((k) => (w[k] === 0 ? `${WEIGHT_LABEL[k]} does not count.` : `${WEIGHT_LABEL[k]} counts for ${w[k]} of ${TOTAL} points.`));
}

export function weightsOf(r: RuleWeights): RuleWeights {
  return Object.fromEntries(WEIGHT_KEYS.map((k) => [k, r[k]])) as RuleWeights;
}
