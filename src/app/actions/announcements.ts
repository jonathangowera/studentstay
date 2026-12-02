"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { reportError } from "@/lib/errors";
import type { FieldErrors } from "@/lib/validation";
import { announcementMessage, parseAnnouncement, recipientText } from "@/lib/announcements/audience";
import { announcementTargets } from "@/server/announcements";
import { requireRole, type Session } from "@/server/session";

/**
 * Sending an announcement: insert the row with the person's own session (author_id = them; never sent_at or
 * recipient_count), then publish_announcement, which writes one notification per recipient and sets sent_at and
 * recipient_count. Announcements cannot be edited or deleted. If the publish fails, the row stays as "Not sent" and
 * can be sent again.
 */
export type AnnouncementState = {
  status: "idle" | "success" | "error";
  message?: string;
  code?: string;
  errorRef?: string;
  fieldErrors?: FieldErrors;
  values?: Record<string, string>;
};

const SENDERS = ["owner", "university_admin", "system_admin"] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function refresh(session: Session) {
  const area = { owner: "/owner", university_admin: "/admin", system_admin: "/system" }[session.role as (typeof SENDERS)[number]];
  if (area) revalidatePath(area, "layout");
}

function failed(context: string, err: unknown, code?: string): AnnouncementState {
  const f = reportError(context, err);
  const c = code ?? f.code;
  return { status: "error", code: c, message: announcementMessage(c), errorRef: f.reference };
}

function valuesOf(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ["audience", "institution_id", "listing_id", "role", "title", "body"]) {
    const v = form.get(k);
    if (typeof v === "string") out[k] = v;
  }
  return out;
}

async function publish(supabase: Awaited<ReturnType<typeof createClient>>, id: string): Promise<AnnouncementState> {
  const { data, error } = await supabase.rpc("publish_announcement", { p_id: id });
  if (error) {
    const f = reportError("publish announcement", error);
    const code = f.code === "ALREADY_SENT" || f.code === "NOT_ALLOWED" || f.code === "42501" ? f.code : "SEND_FAILED";
    return { status: "error", code, message: announcementMessage(code), errorRef: f.reference };
  }
  return { status: "success", message: `${recipientText(typeof data === "number" ? data : 0)}.` };
}

export async function sendAnnouncementAction(_prev: AnnouncementState, form: FormData): Promise<AnnouncementState> {
  const session = await requireRole(SENDERS, "/");
  const values = valuesOf(form);
  const parsed = parseAnnouncement(form, session.role);
  if (!parsed.ok) return { status: "error", message: parsed.errors.audience ?? "Check the highlighted fields.", fieldErrors: parsed.errors, values };
  const draft = parsed.data;
  try {
    const supabase = await createClient();
    // The institution or listing must be one this person may target, read with their own session.
    const targets = await announcementTargets(supabase, { role: session.role, userId: session.userId, institutionId: session.profile.institution_id });
    if (draft.audience_institution_id && !targets.institutions.some((i) => i.id === draft.audience_institution_id)) {
      return { status: "error", code: "NOT_ALLOWED", message: announcementMessage("NOT_ALLOWED"), values };
    }
    if (draft.audience_listing_id && !targets.listings.some((l) => l.id === draft.audience_listing_id)) {
      return { status: "error", code: "NOT_ALLOWED", message: announcementMessage("NOT_ALLOWED"), values };
    }
    const { data, error } = await supabase
      .from("announcements")
      .insert({ author_id: session.userId, ...draft })
      .select("id")
      .single();
    if (error) return { ...failed("save announcement", error), values };
    const out = await publish(supabase, data.id);
    refresh(session);
    return out;
  } catch (err) {
    unstable_rethrow(err);
    return { ...failed("send announcement", err), values };
  }
}

/** Send again an announcement that was saved but not sent. Only the person's own, and only while not sent. */
export async function publishAgainAction(_prev: AnnouncementState, form: FormData): Promise<AnnouncementState> {
  const session = await requireRole(SENDERS, "/");
  const raw = form.get("announcement_id");
  const id = typeof raw === "string" ? raw.trim() : "";
  if (!UUID.test(id)) return { status: "error", code: "BAD_INPUT", message: announcementMessage("BAD_INPUT") };
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.from("announcements").select("id, sent_at").eq("id", id).eq("author_id", session.userId).maybeSingle();
    if (error) throw error;
    if (!data) return { status: "error", code: "ANNOUNCEMENT_NOT_FOUND", message: announcementMessage("ANNOUNCEMENT_NOT_FOUND") };
    if (data.sent_at) return { status: "error", code: "ALREADY_SENT", message: announcementMessage("ALREADY_SENT") };
    const out = await publish(supabase, id);
    refresh(session);
    return out;
  } catch (err) {
    unstable_rethrow(err);
    return failed("send announcement again", err);
  }
}
