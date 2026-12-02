import type { Activity, CookieRead } from "./cookie";
import type { SessionLimits } from "./limits";

/** Clocks may differ by up to a minute between Vercel, Supabase and the browser. */
export const SKEW_MS = 60_000;
/** The cookie is rewritten at most once a minute, unless the person pressed "Stay signed in". */
export const REFRESH_EVERY_MS = 60_000;

export type Decision =
  | { outcome: "ok" }
  | { outcome: "refresh"; activity: Activity }
  | { outcome: "idle" }
  | { outcome: "max" }
  | { outcome: "invalid"; why: "tampered" | "no-secret" | "future" };

export type DecideInput = {
  now: number;
  limits: SessionLimits;
  cookie: CookieRead;
  /** When the person signed in, from the earliest `amr` timestamp in the Supabase token (ms), if present. */
  authAt: number | null;
  /** False in production when SESSION_SECRET is missing: every session is then rejected. */
  secretOk: boolean;
  /** Rewrite the cookie even if it was rewritten less than a minute ago ("Stay signed in" and the activity ping). */
  force?: boolean;
};

/**
 * What to do with a signed-in request. Only for signed-in people; signed-out visitors never reach this.
 * A limit is passed only when the time is strictly over it.
 */
export function decide({ now, limits, cookie, authAt, secretOk, force = false }: DecideInput): Decision {
  if (!secretOk) return { outcome: "invalid", why: "no-secret" };
  if (cookie.status === "invalid") return { outcome: "invalid", why: "tampered" };
  if (authAt !== null && authAt > now + SKEW_MS) return { outcome: "invalid", why: "future" };

  if (cookie.status === "missing") {
    // A valid Supabase session with no cookie for it (just signed in, a saved test session, or the cookie was
    // deleted): start the idle clock now. The 12 hours still count from the token's sign-in time.
    if (authAt !== null && now - authAt > limits.maxMs) return { outcome: "max" };
    return { outcome: "refresh", activity: { signedInAt: authAt ?? now, lastActivity: now } };
  }

  const { signedInAt: cookieSignedIn, lastActivity } = cookie.activity;
  if (lastActivity > now + SKEW_MS || cookieSignedIn > now + SKEW_MS) return { outcome: "invalid", why: "future" };
  if (cookieSignedIn > lastActivity + SKEW_MS) return { outcome: "invalid", why: "tampered" };

  // The token's sign-in time is signed by Supabase, so it wins; the cookie's is the fallback.
  const signedInAt = authAt ?? cookieSignedIn;
  if (now - signedInAt > limits.maxMs) return { outcome: "max" };
  if (now - lastActivity > limits.idleMs) return { outcome: "idle" };
  if (force || now - lastActivity >= REFRESH_EVERY_MS) return { outcome: "refresh", activity: { signedInAt, lastActivity: now } };
  return { outcome: "ok" };
}

/** The earliest sign-in time in the Supabase token's `amr` claim, in ms, or null when there is none. */
export function authTimeFromAmr(amr: unknown): number | null {
  if (!Array.isArray(amr)) return null;
  const times = amr
    .map((e) => (e && typeof e === "object" ? (e as { timestamp?: unknown }).timestamp : undefined))
    .filter((t): t is number => typeof t === "number" && Number.isFinite(t) && t > 0);
  return times.length ? Math.min(...times) * 1000 : null;
}

/** Why the person was signed out, for /sign-in?reason=. */
export type EndReason = "idle" | "max" | "invalid";

export function endReason(decision: Decision): EndReason | null {
  return decision.outcome === "idle" || decision.outcome === "max" || decision.outcome === "invalid" ? decision.outcome : null;
}
