import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/lib/database.types";
import { supabaseEnv } from "./env";

/**
 * Refreshes the Supabase session cookies on each request (Supabase's Next.js SSR guide).
 * Returns the response that carries the refreshed cookies and whether the token was valid.
 * This is an optimistic check only. Pages and Server Functions check again on the server.
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const { url, key } = supabaseEnv();

  const supabase = createServerClient<Database>(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        // Stop shared caches from storing a response that sets auth cookies.
        Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
      },
    },
  });

  // Do not put code between createServerClient and getClaims: it can sign people out at random.
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims?.sub ? data.claims : null;

  /**
   * Ends this session (session expiry): revokes it at Supabase (scope "local": this browser only) and clears the
   * auth cookies on the response. If Supabase cannot be reached, the cookies are still cleared here.
   */
  async function signOut(): Promise<void> {
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) console.error("[session] sign out at Supabase failed; clearing the auth cookies only:", error.message);
    request.cookies
      .getAll()
      .filter((c) => /^sb-.+-auth-token(\.\d+)?$/.test(c.name))
      .forEach((c) => response.cookies.set(c.name, "", { path: "/", maxAge: 0 }));
  }

  return {
    response: () => response,
    signedIn: Boolean(claims),
    claims: claims ? { sessionId: typeof claims.session_id === "string" ? claims.session_id : null, amr: claims.amr } : null,
    signOut,
  };
}
