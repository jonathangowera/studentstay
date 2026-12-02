import { createClient } from "@/lib/supabase/server";

/**
 * POST /session/activity: "Stay signed in" and the once-a-minute activity ping from SessionWarning.
 *
 * The proxy has already checked the session limits and, for this path, always rewrites the activity cookie (or
 * answered 401 if the session had ended). Here the signed-in check runs first, from the token alone (no database
 * read), so a signed-out caller is refused. The answer carries no data.
 */
const NO_STORE = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return new Response(null, { status: 401, headers: NO_STORE });

  // A page on another site cannot keep someone signed in.
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return new Response(null, { status: 403, headers: NO_STORE });

  return new Response(null, { status: 204, headers: NO_STORE });
}
