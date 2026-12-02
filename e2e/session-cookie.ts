import type { BrowserContext, Cookie } from "@playwright/test";
import { ACTIVITY_COOKIE, sessionHint, signActivity } from "../src/lib/session/cookie";

/**
 * Helpers for e2e/session.spec.ts. They read the browser's own Supabase session (never print it) and build activity
 * cookies for it. Signing needs SESSION_SECRET from the shell or .env.e2e, the same value the app uses; without it
 * the signing tests skip. Never print the secret or a cookie value.
 */
export const SESSION_SECRET = (process.env.SESSION_SECRET ?? "").trim();
export const CAN_SIGN = SESSION_SECRET.length >= 32;
export const NO_SECRET_MESSAGE =
  "SESSION_SECRET (at least 32 characters, the same value the app uses) is not set in the shell or .env.e2e, so this test is skipped.";

export { ACTIVITY_COOKIE };

/** The session id and sign-in time from the Supabase access token in the browser's cookies. */
export async function supabaseSession(context: BrowserContext): Promise<{ sessionId: string; signedInAt: number }> {
  const parts = (await context.cookies())
    .filter((c) => /^sb-.+-auth-token(\.\d+)?$/.test(c.name))
    .sort((a, b) => Number(a.name.split(".")[1] ?? -1) - Number(b.name.split(".")[1] ?? -1));
  if (!parts.length) throw new Error("No Supabase session cookie in the browser.");
  let raw = parts.map((c) => c.value).join("");
  if (raw.startsWith("base64-")) raw = Buffer.from(raw.slice(7), "base64url").toString("utf8");
  const token = (JSON.parse(raw) as { access_token: string }).access_token;
  const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")) as {
    session_id: string;
    amr?: { timestamp?: number }[];
  };
  const times = (claims.amr ?? []).map((a) => a.timestamp).filter((t): t is number => typeof t === "number");
  return { sessionId: claims.session_id, signedInAt: times.length ? Math.min(...times) * 1000 : Date.now() };
}

export async function activityCookie(context: BrowserContext): Promise<Cookie | undefined> {
  return (await context.cookies()).find((c) => c.name === ACTIVITY_COOKIE);
}

/** Replace the activity cookie, keeping its flags. */
export async function setActivityCookie(context: BrowserContext, value: string) {
  const current = await activityCookie(context);
  if (!current) throw new Error("No activity cookie to replace.");
  await context.addCookies([{ ...current, value }]);
}

/** A correctly signed cookie whose last activity was `idleMs` ago. */
export async function signedIdleCookie(context: BrowserContext, idleMs: number): Promise<string> {
  const { sessionId, signedInAt } = await supabaseSession(context);
  const lastActivity = Date.now() - idleMs;
  return signActivity({ signedInAt: Math.min(signedInAt, lastActivity), lastActivity }, sessionId, SESSION_SECRET);
}

/** A cookie for this session with a made-up signature: the app must treat it as tampered. */
export async function forgedCookie(context: BrowserContext): Promise<string> {
  const { sessionId } = await supabaseSession(context);
  const now = Date.now();
  return `v1.${sessionHint(sessionId)}.${now}.${now}.${"A".repeat(43)}`;
}
