/** The main navigation of each role area. Display only: every page checks the role itself. */
import type { Role } from "@/lib/auth/roles";

export type NavItem = { href: string; label: string; count?: number };

export const NAV: Record<Role, NavItem[]> = {
  student: [
    { href: "/student", label: "Home" },
    { href: "/listings", label: "Find a home" },
    { href: "/student/applications", label: "Applications" },
    { href: "/student/shortlist", label: "Shortlist" },
    { href: "/student/documents", label: "Documents" },
    { href: "/student/payments", label: "Payments" },
    { href: "/student/repairs", label: "Repairs" },
    { href: "/student/notifications", label: "Notifications" },
    { href: "/student/profile", label: "Profile" },
  ],
  owner: [
    { href: "/owner", label: "Home" },
    { href: "/owner/listings", label: "Properties" },
    { href: "/owner/applications", label: "Applications" },
    { href: "/owner/bookings", label: "Bookings" },
    { href: "/owner/tickets", label: "Maintenance" },
    { href: "/owner/payments", label: "Payments" },
    { href: "/owner/reports", label: "Reports" },
    { href: "/owner/announcements", label: "Announcements" },
    { href: "/owner/notifications", label: "Notifications" },
    { href: "/owner/profile", label: "Profile" },
    { href: "/owner/audit", label: "Audit log" },
  ],
  university_admin: [
    { href: "/admin", label: "Overview" },
    { href: "/admin/applications", label: "Applications" },
    { href: "/admin/bookings", label: "Bookings" },
    { href: "/admin/documents", label: "Documents" },
    { href: "/admin/reports", label: "Reports" },
    { href: "/admin/announcements", label: "Announcements" },
    { href: "/admin/notifications", label: "Notifications" },
    { href: "/admin/rules", label: "Allocation rules" },
    { href: "/admin/tickets", label: "Maintenance" },
    { href: "/admin/profile", label: "Profile" },
    { href: "/admin/audit", label: "Audit log" },
  ],
  technician: [
    { href: "/technician", label: "Home" },
    { href: "/technician/notifications", label: "Notifications" },
    { href: "/technician/profile", label: "Profile" },
  ],
  system_admin: [
    { href: "/system", label: "Home" },
    { href: "/system/listings", label: "Listings" },
    { href: "/system/users", label: "Users" },
    { href: "/system/announcements", label: "Announcements" },
    { href: "/system/notifications", label: "Notifications" },
    { href: "/system/profile", label: "Profile" },
    { href: "/system/audit", label: "Audit log" },
  ],
};
