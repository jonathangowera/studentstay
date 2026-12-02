/**
 * Session limits (OD-04, decided): signed out after 30 minutes without a page request or server action, and 12 hours
 * after sign-in whatever the activity. Both can be changed with SESSION_IDLE_MINUTES and SESSION_MAX_HOURS.
 * Pure: the caller passes the environment values in and logs the warnings.
 */
export const DEFAULT_IDLE_MINUTES = 30;
export const DEFAULT_MAX_HOURS = 12;
export const IDLE_MINUTES_RANGE = { min: 5, max: 240 } as const;
export const MAX_HOURS_RANGE = { min: 1, max: 24 } as const;

/** The warning shows this long before the idle limit. */
export const WARNING_MS = 2 * 60_000;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export type SessionLimits = { idleMs: number; maxMs: number };

export const DEFAULT_LIMITS: SessionLimits = { idleMs: DEFAULT_IDLE_MINUTES * MINUTE, maxMs: DEFAULT_MAX_HOURS * HOUR };

type LimitEnv = { SESSION_IDLE_MINUTES?: string; SESSION_MAX_HOURS?: string };

/** A whole number in the range, or null. Empty means "not set". */
function wholeNumber(raw: string | undefined, range: { min: number; max: number }): number | null | "unset" {
  if (raw === undefined || raw.trim() === "") return "unset";
  const v = raw.trim();
  if (!/^\d{1,4}$/.test(v)) return null;
  const n = Number(v);
  return n >= range.min && n <= range.max ? n : null;
}

/**
 * Reads the limits. A value that is not a whole number in its range falls back to the default with a warning. The
 * warnings name the variable and the range only, never the value.
 */
export function readLimits(env: LimitEnv): { limits: SessionLimits; warnings: string[] } {
  const warnings: string[] = [];
  let idleMinutes = DEFAULT_IDLE_MINUTES;
  let maxHours = DEFAULT_MAX_HOURS;

  const idle = wholeNumber(env.SESSION_IDLE_MINUTES, IDLE_MINUTES_RANGE);
  if (idle === null) {
    warnings.push(
      `SESSION_IDLE_MINUTES is not a whole number from ${IDLE_MINUTES_RANGE.min} to ${IDLE_MINUTES_RANGE.max}. Using ${DEFAULT_IDLE_MINUTES} minutes.`,
    );
  } else if (idle !== "unset") idleMinutes = idle;

  const max = wholeNumber(env.SESSION_MAX_HOURS, MAX_HOURS_RANGE);
  if (max === null) {
    warnings.push(`SESSION_MAX_HOURS is not a whole number from ${MAX_HOURS_RANGE.min} to ${MAX_HOURS_RANGE.max}. Using ${DEFAULT_MAX_HOURS} hours.`);
  } else if (max !== "unset") maxHours = max;

  if (idleMinutes * MINUTE >= maxHours * HOUR) {
    warnings.push(`SESSION_IDLE_MINUTES must be shorter than SESSION_MAX_HOURS. Using ${DEFAULT_IDLE_MINUTES} minutes.`);
    idleMinutes = DEFAULT_IDLE_MINUTES;
  }
  return { limits: { idleMs: idleMinutes * MINUTE, maxMs: maxHours * HOUR }, warnings };
}
