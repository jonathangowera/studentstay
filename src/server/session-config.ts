import "server-only";
import { readLimits, type SessionLimits } from "@/lib/session/limits";

/**
 * Session limits and the cookie-signing secret, read from the environment once per server process.
 *
 * SESSION_SECRET signs the activity cookie. It must be at least 32 characters, otherwise it counts as missing.
 * - Production (NODE_ENV=production, which includes a local `npm run build && npm start`): a missing secret makes
 *   every session invalid, so people are signed out rather than the check being skipped (fail safe).
 * - Development and tests: a missing secret logs one warning and a fixed development value is used.
 * The secret is never logged or returned to the browser.
 */
export const MIN_SECRET_LENGTH = 32;
const DEVELOPMENT_SECRET = "studentstay-development-only-session-secret-not-for-production";

export type SessionConfig = {
  limits: SessionLimits;
  /** null only in production when SESSION_SECRET is missing or too short. */
  secret: string | null;
  production: boolean;
};

let cached: SessionConfig | null = null;

export function buildSessionConfig(env: Record<string, string | undefined>, log: (message: string) => void = console.warn): SessionConfig {
  const production = env.NODE_ENV === "production";
  const { limits, warnings } = readLimits(env);
  warnings.forEach((w) => log(`[session] ${w}`));

  const raw = env.SESSION_SECRET?.trim() ?? "";
  let secret: string | null = raw.length >= MIN_SECRET_LENGTH ? raw : null;
  if (!secret) {
    const why = raw ? `shorter than ${MIN_SECRET_LENGTH} characters` : "not set";
    if (production) {
      log(`[session] SESSION_SECRET is ${why}. Every signed-in session will be rejected until it is added. See docs/database-reference.md, Sessions.`);
    } else {
      log(`[session] SESSION_SECRET is ${why}. Using a fixed development value. Never do this in production.`);
      secret = DEVELOPMENT_SECRET;
    }
  }
  return { limits, secret, production };
}

export function sessionConfig(): SessionConfig {
  cached ??= buildSessionConfig(process.env);
  return cached;
}

/** For tests only. */
export function resetSessionConfigForTests() {
  cached = null;
}
