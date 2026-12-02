import "server-only";
import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { ACTIVITY_COOKIE, activityCookieOptions, clearedActivityCookie, signActivity } from "@/lib/session/cookie";
import { authTimeFromAmr } from "@/lib/session/decide";
import { reportError } from "@/lib/errors";
import { sessionConfig } from "./session-config";

/**
 * The activity cookie from Server Functions. The proxy keeps it up to date on every request; these set a fresh one
 * right after sign-in and delete it on sign-out. A failure is logged and never blocks signing in or out: the proxy
 * starts a fresh cookie for a valid session without one.
 */
export async function startActivityCookie(supabase: SupabaseClient<Database>, accessToken?: string): Promise<void> {
  try {
    const { limits, secret, production } = sessionConfig();
    if (!secret) return; // Production without SESSION_SECRET: the proxy rejects the session anyway.
    const { data } = accessToken ? await supabase.auth.getClaims(accessToken) : await supabase.auth.getClaims();
    const claims = data?.claims;
    if (!claims?.sub || typeof claims.session_id !== "string") return;
    const now = Date.now();
    const value = await signActivity({ signedInAt: authTimeFromAmr(claims.amr) ?? now, lastActivity: now }, claims.session_id, secret);
    (await cookies()).set(ACTIVITY_COOKIE, value, activityCookieOptions(limits.maxMs, production));
  } catch (err) {
    reportError("start activity cookie", err);
  }
}

export async function clearActivityCookie(): Promise<void> {
  try {
    (await cookies()).set(ACTIVITY_COOKIE, "", clearedActivityCookie(sessionConfig().production));
  } catch (err) {
    reportError("clear activity cookie", err);
  }
}
