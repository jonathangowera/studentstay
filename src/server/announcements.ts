import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { Role } from "@/lib/auth/roles";
import { audienceLabel, type Audience } from "@/lib/announcements/audience";
import { managedListings } from "./tickets";

/**
 * Announcement reads. Always the person's own session. ann_read lets an author read their own (a system administrator
 * reads all), and the list here is always the person's own.
 */
type Client = SupabaseClient<Database>;

export type Sender = { role: Role; userId: string; institutionId: string | null };

export type Targets = {
  institutions: { id: string; code: string; name: string }[];
  listings: { id: string; name: string }[];
  /** The sender's own institution code, for "All students at UNZA". */
  senderInstitutionCode: string | null;
};

/**
 * What this person may target, read with their own session:
 * - Owner: their own listings.
 * - University administrator: their own institution, and the listings managedListings returns for them (hostels they
 *   run and partnered properties: admin_of_listing).
 * - System administrator: every institution and every listing.
 */
export async function announcementTargets(supabase: Client, s: Sender): Promise<Targets> {
  if (s.role === "owner") {
    const listings = await managedListings(supabase, { role: "owner", userId: s.userId, institutionId: null });
    return { institutions: [], listings, senderInstitutionCode: null };
  }
  if (s.role === "university_admin") {
    if (!s.institutionId) return { institutions: [], listings: [], senderInstitutionCode: null };
    const [inst, listings] = await Promise.all([
      supabase.from("institutions").select("id, code, name").eq("id", s.institutionId).maybeSingle(),
      managedListings(supabase, { role: "university_admin", userId: s.userId, institutionId: s.institutionId }),
    ]);
    if (inst.error) throw inst.error;
    return { institutions: inst.data ? [inst.data] : [], listings, senderInstitutionCode: inst.data?.code ?? null };
  }
  if (s.role === "system_admin") {
    const [insts, listings] = await Promise.all([
      supabase.from("institutions").select("id, code, name").order("name"),
      supabase.from("listings").select("id, name").order("name"),
    ]);
    if (insts.error) throw insts.error;
    if (listings.error) throw listings.error;
    return { institutions: insts.data ?? [], listings: listings.data ?? [], senderInstitutionCode: null };
  }
  return { institutions: [], listings: [], senderInstitutionCode: null };
}

export type AnnouncementItem = {
  id: string;
  title: string;
  body: string;
  audienceText: string;
  sentAt: string | null;
  recipientCount: number | null;
  createdAt: string;
};

/** The person's own announcements, newest first, with the audience in words. */
export async function myAnnouncements(supabase: Client, userId: string, targets: Targets): Promise<AnnouncementItem[]> {
  const { data, error } = await supabase
    .from("announcements")
    .select("id, title, body, audience, audience_institution_id, audience_listing_id, audience_role, sent_at, recipient_count, created_at")
    .eq("author_id", userId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  const inst = new Map(targets.institutions.map((i) => [i.id, i.code]));
  const listing = new Map(targets.listings.map((l) => [l.id, l.name]));
  return (data ?? []).map((a) => ({
    id: a.id,
    title: a.title,
    body: a.body,
    audienceText: audienceLabel({
      audience: a.audience as Audience,
      institutionCode: a.audience_institution_id ? inst.get(a.audience_institution_id) : null,
      listingName: a.audience_listing_id ? listing.get(a.audience_listing_id) : null,
      role: a.audience_role,
      senderInstitutionCode: targets.senderInstitutionCode,
    }),
    sentAt: a.sent_at,
    recipientCount: a.recipient_count,
    createdAt: a.created_at,
  }));
}
