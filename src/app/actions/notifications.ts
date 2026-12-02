"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { reportError } from "@/lib/errors";
import { isUuid } from "@/lib/listings/compare";
import { ROLES, ROLE_HOME, type Role } from "@/lib/auth/roles";
import { requireRole } from "@/server/session";

/** Only these pages show notifications, per role. Anything else goes back to that role's notifications page. */
function backPaths(role: Role): string[] {
  const home = ROLE_HOME[role];
  return [home, `${home}/notifications`, `${home}/notifications?show=unread`];
}

/** Where a signed-out person is sent back to: the page they came from, if it is any role's notifications page. */
function anyBack(form: FormData): string {
  const v = form.get("returnTo");
  return typeof v === "string" && ROLES.some((r) => backPaths(r).includes(v)) ? v : "/";
}

function back(form: FormData, role: Role): string {
  const v = form.get("returnTo");
  return typeof v === "string" && backPaths(role).includes(v) ? v : `${ROLE_HOME[role]}/notifications`;
}

function withError(path: string, reference: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}error=${reference}`;
}

/** Mark one notification as read. Only read_at is writable; row-level security limits it to the recipient. */
export async function markNotificationRead(form: FormData): Promise<void> {
  const session = await requireRole(ROLES, anyBack(form));
  const returnTo = back(form, session.role);
  const id = form.get("id");
  if (typeof id !== "string" || !isUuid(id)) redirect(returnTo);

  const supabase = await createClient();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", id)
    .eq("recipient_id", session.userId)
    .is("read_at", null);
  if (error) redirect(withError(returnTo, reportError("mark notification read", error).reference));
  revalidatePath(ROLE_HOME[session.role], "layout");
  redirect(returnTo);
}

export async function markAllNotificationsRead(form: FormData): Promise<void> {
  const session = await requireRole(ROLES, anyBack(form));
  const returnTo = back(form, session.role);
  const supabase = await createClient();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("recipient_id", session.userId)
    .is("read_at", null);
  if (error) redirect(withError(returnTo, reportError("mark all notifications read", error).reference));
  revalidatePath(ROLE_HOME[session.role], "layout");
  redirect(returnTo);
}
