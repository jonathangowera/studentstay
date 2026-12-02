"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { reportError } from "@/lib/errors";
import { endedSignInUrl } from "@/lib/session/messages";
import { clearActivityCookie } from "@/server/activity-cookie";

export async function signOut() {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut();
  if (error) reportError("sign out", error);
  await clearActivityCookie();
  redirect("/sign-in?signed_out=1");
}

/**
 * The idle limit ran out in the browser (SessionWarning reached zero). Ends this browser's session only (scope
 * "local"; other devices stay signed in) and goes to /sign-in?reason=idle with the page the person was on.
 */
export async function endIdleSession(next: string) {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) reportError("sign out after inactivity", error);
  await clearActivityCookie();
  redirect(endedSignInUrl("idle", typeof next === "string" ? next : null));
}
