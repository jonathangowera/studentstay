import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";
import { isProtectedPath, signInUrlFor } from "@/lib/auth/roles";
import { canonicalListingsUrl } from "@/lib/listings/filters";
import { ACTIVITY_COOKIE, ACTIVITY_PATH, activityCookieOptions, clearedActivityCookie, readActivity, signActivity } from "@/lib/session/cookie";
import { authTimeFromAmr, decide, endReason } from "@/lib/session/decide";
import { endedSignInUrl } from "@/lib/session/messages";
import { sessionConfig } from "@/server/session-config";

type Session = Awaited<ReturnType<typeof updateSession>>;

/**
 * Session limits (OD-04, decided: 30 minutes idle, 12 hours at most, for everyone). Only for signed-in people, and
 * with no database call: the times are in the signed ss_activity cookie and the Supabase token. Returns the response
 * that ends the session, or null to carry on (with the cookie rewritten on the session response when due).
 */
async function enforceSessionLimits(request: NextRequest, session: Session): Promise<NextResponse | null> {
  const { limits, secret, production } = sessionConfig();
  const sessionId = session.claims?.sessionId ?? "no-session-id";
  const isPing = request.nextUrl.pathname === ACTIVITY_PATH && request.method === "POST";
  const now = Date.now();
  const decision = decide({
    now,
    limits,
    cookie: await readActivity(request.cookies.get(ACTIVITY_COOKIE)?.value, sessionId, secret),
    authAt: authTimeFromAmr(session.claims?.amr),
    secretOk: secret !== null,
    force: isPing,
  });
  const secure = production || request.nextUrl.protocol === "https:";

  if (decision.outcome === "ok") return null;
  if (decision.outcome === "refresh") {
    // secret is set here: decide() never refreshes without one.
    const value = await signActivity(decision.activity, sessionId, secret as string);
    session.response().cookies.set(ACTIVITY_COOKIE, value, activityCookieOptions(limits.maxMs, secure));
    return null;
  }

  if (decision.outcome === "invalid" && decision.why === "no-secret") {
    console.error("[session] A signed-in session was rejected because SESSION_SECRET is missing or too short in production. Add it in Vercel.");
  }
  await session.signOut();
  const reason = endReason(decision) ?? "invalid";
  const { pathname, search } = request.nextUrl;
  const ended = isPing
    ? new NextResponse(null, { status: 401 })
    : // 303 turns a form or server action POST into a GET of the sign-in page.
      NextResponse.redirect(new URL(endedSignInUrl(reason, pathname + search), request.url), request.method === "GET" || request.method === "HEAD" ? 307 : 303);
  for (const c of session.response().cookies.getAll()) ended.cookies.set(c);
  ended.cookies.set(ACTIVITY_COOKIE, "", clearedActivityCookie(secure));
  ended.headers.set("Cache-Control", "private, no-store");
  return ended;
}

export async function proxy(request: NextRequest) {
  const session = await updateSession(request);
  const { response, signedIn } = session;
  const { pathname, search } = request.nextUrl;

  if (signedIn) {
    const ended = await enforceSessionLimits(request, session);
    if (ended) return ended;
  }

  // Optimistic: signed-out visitors to a role area go to sign in and come back afterwards.
  // The role itself is checked on the server in every page and Server Function (src/server/session.ts).
  // /apply is public (it explains who can apply) but needs an account; checking here gives a real redirect.
  if (!signedIn && (isProtectedPath(pathname) || pathname === "/apply")) {
    const redirect = NextResponse.redirect(new URL(signInUrlFor(pathname + search), request.url));
    response().cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }

  // One address per search. The home page budget band, comma lists and junk go to the canonical URL here,
  // before the page streams, so it is a real redirect. The page repeats the check for unknown institutions.
  // Only for full page loads: router fetches carry an internal _rsc parameter and an RSC header, and
  // redirecting those would loop. Client navigation already uses canonical URLs (SearchLayout).
  if (pathname === "/listings" && !request.headers.has("rsc") && !request.nextUrl.searchParams.has("_rsc")) {
    const canonical = canonicalListingsUrl(request.nextUrl.searchParams);
    if (canonical) {
      const redirect = NextResponse.redirect(new URL(canonical, request.url), 307);
      response().cookies.getAll().forEach((c) => redirect.cookies.set(c));
      return redirect;
    }
  }
  return response();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
