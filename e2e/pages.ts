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
  owner: ["/owner", "/owner/applications", "/owner/listings", "/owner/listings/new", "/owner/bookings", "/owner/tickets", "/owner/payments"],
  admin: ["/admin", "/admin/applications", "/admin/bookings", "/admin/documents", `/admin/allocation/${DEMO_APPLICATION}`, "/admin/rules", "/admin/tickets", "/admin/payments"],
  technician: ["/technician"],
  system: ["/system", "/system/listings", "/system/users"],
};

/** Public pages. The listing page is found at run time, from the first card on /listings. */
export const PUBLIC_PAGES: readonly string[] = ["/", "/listings"];
