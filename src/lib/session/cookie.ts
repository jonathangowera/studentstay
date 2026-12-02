/**
 * The activity cookie: when the session started and when it was last active, signed with HMAC-SHA256 (Web Crypto, no
 * dependency) and tied to one Supabase session.
 *
 * Value: `v1.<session hint>.<signed in, ms>.<last activity, ms>.<signature>`. The hint is the first 8 characters of
 * the Supabase `session_id`, so a cookie left over from an earlier session is recognised as "not this session" (a
 * fresh start) rather than as tampering. The signature covers the version, both times and the whole session id.
 *
 * Pure: the secret is passed in. Never log a cookie value or the secret.
 */
export const ACTIVITY_COOKIE = "ss_activity";
/** "Stay signed in" and the activity ping (POST). The proxy answers it with 401, not a redirect, once the session has ended. */
export const ACTIVITY_PATH = "/session/activity";
const VERSION = "v1";
const HINT_LENGTH = 8;

export type Activity = { signedInAt: number; lastActivity: number };

export type CookieRead = { status: "missing" } | { status: "invalid" } | { status: "ok"; activity: Activity };

const encoder = new TextEncoder();
const keys = new Map<string, Promise<CryptoKey>>();

function hmacKey(secret: string): Promise<CryptoKey> {
  let key = keys.get(secret);
  if (!key) {
    key = crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
    keys.set(secret, key);
  }
  return key;
}

function toBase64Url(bytes: ArrayBuffer): string {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(text)) return null;
  const s = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "=");
  const out = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const payload = (sessionId: string, a: Activity) => `${VERSION}.${a.signedInAt}.${a.lastActivity}.${sessionId}`;

export const sessionHint = (sessionId: string) => sessionId.replace(/-/g, "").slice(0, HINT_LENGTH).toLowerCase();

/** The cookie value for this session. */
export async function signActivity(activity: Activity, sessionId: string, secret: string): Promise<string> {
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(payload(sessionId, activity)));
  return `${VERSION}.${sessionHint(sessionId)}.${activity.signedInAt}.${activity.lastActivity}.${toBase64Url(sig)}`;
}

/**
 * Reads the cookie for this session. "missing": no cookie, or one from another session or an older format.
 * "invalid": it claims to be this session's but the signature or the numbers are wrong (tampered), or there is no
 * secret to check it with. Times are checked against the limits in decide.ts, not here.
 */
export async function readActivity(value: string | undefined, sessionId: string, secret: string | null): Promise<CookieRead> {
  if (!value) return { status: "missing" };
  const parts = value.split(".");
  if (parts.length !== 5 || parts[0] !== VERSION) return { status: "missing" };
  const [, hint, signedIn, last, sig] = parts;
  if (hint !== sessionHint(sessionId)) return { status: "missing" };
  if (!secret) return { status: "invalid" };
  if (!/^\d{1,15}$/.test(signedIn) || !/^\d{1,15}$/.test(last)) return { status: "invalid" };
  const bytes = fromBase64Url(sig);
  if (!bytes) return { status: "invalid" };
  const activity = { signedInAt: Number(signedIn), lastActivity: Number(last) };
  // verify() compares in constant time.
  const ok = await crypto.subtle.verify("HMAC", await hmacKey(secret), bytes, encoder.encode(payload(sessionId, activity)));
  return ok ? { status: "ok", activity } : { status: "invalid" };
}

/**
 * HTTP-only, SameSite=Lax, Secure on https and in production builds. Not a browser-session cookie: Max-Age is the
 * maximum session length, set again on every rewrite, so closing the browser does not delete it and reset the idle
 * clock.
 */
export function activityCookieOptions(maxMs: number, secure: boolean) {
  return { httpOnly: true, secure, sameSite: "lax" as const, path: "/", maxAge: Math.floor(maxMs / 1000) };
}

/** Deletes the cookie (same path and flags as when it was set). */
export function clearedActivityCookie(secure: boolean) {
  return { httpOnly: true, secure, sameSite: "lax" as const, path: "/", maxAge: 0 };
}
