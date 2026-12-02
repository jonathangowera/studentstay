import { describe, expect, it } from "vitest";
import { NAV } from "./nav";

describe("navigation", () => {
  it("has Payments for students and owners", () => {
    expect(NAV.student).toContainEqual({ href: "/student/payments", label: "Payments" });
    expect(NAV.owner).toContainEqual({ href: "/owner/payments", label: "Payments" });
  });

  it("has Bookings for owners and university administrators", () => {
    expect(NAV.owner).toContainEqual({ href: "/owner/bookings", label: "Bookings" });
    expect(NAV.university_admin).toContainEqual({ href: "/admin/bookings", label: "Bookings" });
  });

  it("has Documents for students and university administrators", () => {
    expect(NAV.student).toContainEqual({ href: "/student/documents", label: "Documents" });
    expect(NAV.university_admin).toContainEqual({ href: "/admin/documents", label: "Documents" });
  });

  it("has Announcements for owners, university administrators and system administrators", () => {
    expect(NAV.owner).toContainEqual({ href: "/owner/announcements", label: "Announcements" });
    expect(NAV.university_admin).toContainEqual({ href: "/admin/announcements", label: "Announcements" });
    expect(NAV.system_admin).toContainEqual({ href: "/system/announcements", label: "Announcements" });
  });

  it("has Notifications for every role", () => {
    const homes = { student: "/student", owner: "/owner", university_admin: "/admin", technician: "/technician", system_admin: "/system" } as const;
    for (const [role, home] of Object.entries(homes)) {
      expect(NAV[role as keyof typeof homes]).toContainEqual({ href: `${home}/notifications`, label: "Notifications" });
    }
  });

  it("has Reports for owners and university administrators", () => {
    expect(NAV.owner).toContainEqual({ href: "/owner/reports", label: "Reports" });
    expect(NAV.university_admin).toContainEqual({ href: "/admin/reports", label: "Reports" });
  });

  it("keeps every link inside the role's own area", () => {
    for (const [role, items] of Object.entries(NAV)) {
      const prefix = { student: "/student", owner: "/owner", university_admin: "/admin", technician: "/technician", system_admin: "/system" }[role];
      for (const i of items) if (i.href !== "/listings") expect(i.href.startsWith(prefix!)).toBe(true);
    }
  });
});
