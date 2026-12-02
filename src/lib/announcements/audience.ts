/**
 * Who an announcement can reach, by the sender's role, and its wording. Pure and unit tested.
 * Matches ann_insert and publish_announcement:
 * - System administrator: all, institution, role (any role) or listing.
 * - University administrator: institution (their own), role (students or administrators of their own institution),
 *   or listing (a hostel they run or a property partnered with them).
 * - Owner: listing only, for a property they own; it reaches students with a reserved or occupied booking there.
 * The "users" audience is never offered: picking individual people is not possible with the read rules.
 */
import { MESSAGES } from "@/lib/errors";
import { ROLE_LABEL, type Role } from "@/lib/auth/roles";
import type { Parsed } from "@/lib/validation";

export type Audience = "all" | "institution" | "role" | "listing";

const AUDIENCES_FOR: Partial<Record<Role, readonly Audience[]>> = {
  system_admin: ["all", "institution", "role", "listing"],
  university_admin: ["institution", "role", "listing"],
  owner: ["listing"],
};

export function audienceOptions(role: Role): readonly Audience[] {
  return AUDIENCES_FOR[role] ?? [];
}

/** Roles a sender may target. Owners and technicians have no institution, so administrators are offered these two. */
const ROLES_FOR: Partial<Record<Role, readonly Role[]>> = {
  system_admin: ["student", "owner", "university_admin", "technician", "system_admin"],
  university_admin: ["student", "university_admin"],
};

export function roleOptions(role: Role): readonly Role[] {
  return ROLES_FOR[role] ?? [];
}

export const AUDIENCE_CHOICE_LABEL: Record<Audience, string> = {
  all: "Everyone on StudentStay",
  institution: "Everyone at an institution",
  role: "Everyone with a role",
  listing: "Tenants of a property",
};

export const TITLE = { min: 3, max: 120 } as const;
export const BODY = { min: 10, max: 2000 } as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type FormLike = { get(name: string): unknown };

function text(form: FormLike, name: string): string {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
}

/** The insert columns, without author_id (the action adds the signed-in person). Never sent_at or recipient_count. */
export type AnnouncementDraft = {
  title: string;
  body: string;
  audience: Audience;
  audience_institution_id: string | null;
  audience_listing_id: string | null;
  audience_role: Role | null;
};

/** Checks the form for this sender's role. Whether the institution or listing is really theirs is checked on the server. */
export function parseAnnouncement(form: FormLike, senderRole: Role): Parsed<AnnouncementDraft> {
  const errors: Record<string, string> = {};
  const title = text(form, "title");
  const body = text(form, "body");
  const audience = text(form, "audience") as Audience;
  if (title.length < TITLE.min || title.length > TITLE.max) errors.title = `Use ${TITLE.min} to ${TITLE.max} characters.`;
  if (body.length < BODY.min || body.length > BODY.max) errors.body = `Use ${BODY.min} to ${BODY.max.toLocaleString("en")} characters.`;
  if (!audienceOptions(senderRole).includes(audience)) {
    errors.audience = "Choose who should receive it.";
    return { ok: false, errors };
  }
  const institutionId = text(form, "institution_id");
  const listingId = text(form, "listing_id");
  const role = text(form, "role") as Role;
  if (audience === "institution" && !UUID.test(institutionId)) errors.institution_id = "Choose the institution.";
  if (audience === "listing" && !UUID.test(listingId)) errors.listing_id = "Choose the property.";
  if (audience === "role" && !roleOptions(senderRole).includes(role)) errors.role = "Choose the role.";
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    data: {
      title,
      body,
      audience,
      audience_institution_id: audience === "institution" ? institutionId : null,
      audience_listing_id: audience === "listing" ? listingId : null,
      audience_role: audience === "role" ? role : null,
    },
  };
}

const ROLE_PLURAL: Record<Role, string> = {
  student: "All students",
  owner: "All property owners",
  university_admin: "All university administrators",
  technician: "All technicians",
  system_admin: "All system administrators",
};

/**
 * "Everyone on StudentStay", "Everyone at UNZA (students and staff)", "All students at UNZA", "Tenants of Riverside
 * Hall". A role announcement by a university administrator reaches their own institution only.
 */
export function audienceLabel(a: {
  audience: string;
  institutionCode?: string | null;
  listingName?: string | null;
  role?: Role | string | null;
  /** The sender's institution code, for a role announcement by a university administrator. */
  senderInstitutionCode?: string | null;
}): string {
  switch (a.audience) {
    case "all":
      return "Everyone on StudentStay";
    case "institution":
      return `Everyone at ${a.institutionCode ?? "the institution"} (students and staff)`;
    case "role": {
      const base = ROLE_PLURAL[a.role as Role] ?? "Everyone with that role";
      return a.senderInstitutionCode ? `${base} at ${a.senderInstitutionCode}` : base;
    }
    case "listing":
      return `Tenants of ${a.listingName ?? "the property"}`;
    case "users":
      return "Chosen people";
    default:
      return "Unknown audience";
  }
}

export function roleChoiceLabel(role: Role): string {
  return ROLE_PLURAL[role] ?? ROLE_LABEL[role];
}

/** "Sent to 1 person", "Sent to 12 people", or that nobody matched. */
export function recipientText(n: number | null): string {
  if (n === null) return "Not sent";
  if (n === 0) return "Sent, but nobody matched this audience";
  return `Sent to ${n === 1 ? "1 person" : `${n} people`}`;
}

export function announcementMessage(code: string): string {
  switch (code) {
    case "ALREADY_SENT":
      return "This announcement has already been sent.";
    case "NOT_ALLOWED":
    case "42501":
      return "You cannot send an announcement to that audience.";
    case "SEND_FAILED":
      return "The announcement was saved but not sent. Press Send to try again.";
    case "ANNOUNCEMENT_NOT_FOUND":
      return "We could not find that announcement.";
    case "BAD_INPUT":
      return "Something went wrong. Refresh the page and try again.";
    default:
      return MESSAGES[code] ?? "Something went wrong. Please try again.";
  }
}
