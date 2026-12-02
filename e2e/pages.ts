import { DEMO_APPLICATION, type E2ERole } from "./env";

/**
 * The signed-in pages each role must be able to open. Used by the smoke, access and accessibility tests.
 * Opening these pages changes no data.
 */
export const ROLE_PAGES: Record<E2ERole, readonly string[]> = {
  student: [
    "/student",
    "/student/applications",
    `/student/applications/${DEMO_APPLICATION}`,
    "/student/payments",
    "/student/documents",
    "/student/repairs",
    "/student/notifications",
  ],
  owner: [
    "/owner",
    "/owner/applications",
    "/owner/listings",
    "/owner/listings/new",
    "/owner/bookings",
    "/owner/tickets",
    "/owner/payments",
    "/owner/reports",
    "/owner/announcements",
    "/owner/notifications",
  ],
  admin: [
    "/admin",
    "/admin/applications",
    "/admin/bookings",
    "/admin/documents",
    `/admin/allocation/${DEMO_APPLICATION}`,
    "/admin/rules",
    "/admin/rules/new",
    "/admin/tickets",
    "/admin/payments",
    "/admin/reports",
    "/admin/announcements",
    "/admin/notifications",
  ],
  technician: ["/technician", "/technician/notifications"],
  system: ["/system", "/system/listings", "/system/users", "/system/announcements", "/system/notifications"],
};

/** Public pages. The listing page is found at run time, from the first card on /listings. */
export const PUBLIC_PAGES: readonly string[] = ["/", "/listings"];
