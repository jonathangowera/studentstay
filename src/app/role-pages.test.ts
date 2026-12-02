/**
 * Every new page refuses the wrong role before it reads any data. The real requireRole runs against a fake
 * Supabase client; a refusal is Next's redirect to /no-access (or to sign in when signed out).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, redirectTarget } from "@/test/fake-supabase";
import { ROLES, type Role } from "@/lib/auth/roles";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import OwnerHome from "./(owner)/owner/page";
import OwnerApplications from "./(owner)/owner/applications/page";
import OwnerApplication from "./(owner)/owner/applications/[reference]/page";
import TechnicianHome from "./(technician)/technician/page";
import TechnicianTicket from "./(technician)/technician/tickets/[reference]/page";
import SystemHome from "./(system)/system/page";
import StudentRepairs from "./(student)/student/repairs/page";
import OwnerTickets from "./(owner)/owner/tickets/page";
import AdminTickets from "./(admin)/admin/tickets/page";
import OwnerListings from "./(owner)/owner/listings/page";
import OwnerListing from "./(owner)/owner/listings/[id]/page";
import NewOwnerListing from "./(owner)/owner/listings/new/page";
import OwnerBookings from "./(owner)/owner/bookings/page";
import AdminBookings from "./(admin)/admin/bookings/page";
import StudentDocuments from "./(student)/student/documents/page";
import AdminDocuments from "./(admin)/admin/documents/page";
import OwnerAnnouncements from "./(owner)/owner/announcements/page";
import AdminAnnouncements from "./(admin)/admin/announcements/page";
import SystemAnnouncements from "./(system)/system/announcements/page";
import OwnerNotifications from "./(owner)/owner/notifications/page";
import AdminNotifications from "./(admin)/admin/notifications/page";
import TechnicianNotifications from "./(technician)/technician/notifications/page";
import SystemNotifications from "./(system)/system/notifications/page";
import StudentNotifications from "./(student)/student/notifications/page";
import OwnerReports from "./(owner)/owner/reports/page";
import AdminReports from "./(admin)/admin/reports/page";
import SystemListings from "./(system)/system/listings/page";
import SystemUsers from "./(system)/system/users/page";
import StudentApplication from "./(student)/student/applications/[reference]/page";
import StudentPay from "./(student)/student/pay/[reference]/page";
import StudentPayments from "./(student)/student/payments/page";
import StudentHome from "./(student)/student/page";
import StudentReceipt from "./(student)/student/payments/[reference]/page";
import OwnerPayments from "./(owner)/owner/payments/page";
import AdminPayments from "./(admin)/admin/payments/page";
import AdminHome from "./(admin)/admin/page";
import AdminRules from "./(admin)/admin/rules/page";
import NewRuleVersion from "./(admin)/admin/rules/new/page";
import RuleVersionPage from "./(admin)/admin/rules/[id]/page";

type AnyPage = (props: { params: Promise<Record<string, string>>; searchParams: Promise<Record<string, string>> }) => Promise<unknown>;

const PAGES: { name: string; role: Role; page: AnyPage; params: Record<string, string> }[] = [
  { name: "/owner", role: "owner", page: OwnerHome as unknown as AnyPage, params: {} },
  { name: "/owner/applications", role: "owner", page: OwnerApplications as unknown as AnyPage, params: {} },
  { name: "/owner/applications/[reference]", role: "owner", page: OwnerApplication as unknown as AnyPage, params: { reference: "APP-2026-0420" } },
  { name: "/technician", role: "technician", page: TechnicianHome as unknown as AnyPage, params: {} },
  { name: "/technician/tickets/[reference]", role: "technician", page: TechnicianTicket as unknown as AnyPage, params: { reference: "TKT-1101" } },
  { name: "/system", role: "system_admin", page: SystemHome as unknown as AnyPage, params: {} },
  { name: "/student/repairs", role: "student", page: StudentRepairs as unknown as AnyPage, params: {} },
  { name: "/owner/tickets", role: "owner", page: OwnerTickets as unknown as AnyPage, params: {} },
  { name: "/admin/tickets", role: "university_admin", page: AdminTickets as unknown as AnyPage, params: {} },
  { name: "/owner/listings", role: "owner", page: OwnerListings as unknown as AnyPage, params: {} },
  { name: "/system/listings", role: "system_admin", page: SystemListings as unknown as AnyPage, params: {} },
  { name: "/system/users", role: "system_admin", page: SystemUsers as unknown as AnyPage, params: {} },
  { name: "/student/applications/[reference]", role: "student", page: StudentApplication as unknown as AnyPage, params: { reference: "APP-2026-0412" } },
  { name: "/student/pay/[reference]", role: "student", page: StudentPay as unknown as AnyPage, params: { reference: "APP-2026-0412" } },
  { name: "/student/payments", role: "student", page: StudentPayments as unknown as AnyPage, params: {} },
  { name: "/student", role: "student", page: StudentHome as unknown as AnyPage, params: {} },
  { name: "/student/payments/[reference]", role: "student", page: StudentReceipt as unknown as AnyPage, params: { reference: "SIM-30901" } },
  { name: "/owner/payments", role: "owner", page: OwnerPayments as unknown as AnyPage, params: {} },
  { name: "/admin/payments", role: "university_admin", page: AdminPayments as unknown as AnyPage, params: {} },
  { name: "/admin", role: "university_admin", page: AdminHome as unknown as AnyPage, params: {} },
  { name: "/owner/listings/[id]", role: "owner", page: OwnerListing as unknown as AnyPage, params: { id: "77777777-7777-4777-8777-777777777777" } },
  { name: "/owner/listings/new", role: "owner", page: NewOwnerListing as unknown as AnyPage, params: {} },
  { name: "/owner/bookings", role: "owner", page: OwnerBookings as unknown as AnyPage, params: {} },
  { name: "/admin/bookings", role: "university_admin", page: AdminBookings as unknown as AnyPage, params: {} },
  { name: "/student/documents", role: "student", page: StudentDocuments as unknown as AnyPage, params: {} },
  { name: "/admin/documents", role: "university_admin", page: AdminDocuments as unknown as AnyPage, params: {} },
  { name: "/owner/announcements", role: "owner", page: OwnerAnnouncements as unknown as AnyPage, params: {} },
  { name: "/admin/announcements", role: "university_admin", page: AdminAnnouncements as unknown as AnyPage, params: {} },
  { name: "/system/announcements", role: "system_admin", page: SystemAnnouncements as unknown as AnyPage, params: {} },
  { name: "/owner/notifications", role: "owner", page: OwnerNotifications as unknown as AnyPage, params: {} },
  { name: "/admin/notifications", role: "university_admin", page: AdminNotifications as unknown as AnyPage, params: {} },
  { name: "/technician/notifications", role: "technician", page: TechnicianNotifications as unknown as AnyPage, params: {} },
  { name: "/system/notifications", role: "system_admin", page: SystemNotifications as unknown as AnyPage, params: {} },
  { name: "/student/notifications", role: "student", page: StudentNotifications as unknown as AnyPage, params: {} },
  { name: "/owner/reports", role: "owner", page: OwnerReports as unknown as AnyPage, params: {} },
  { name: "/admin/reports", role: "university_admin", page: AdminReports as unknown as AnyPage, params: {} },
  { name: "/admin/rules", role: "university_admin", page: AdminRules as unknown as AnyPage, params: {} },
  { name: "/admin/rules/new", role: "university_admin", page: NewRuleVersion as unknown as AnyPage, params: {} },
  { name: "/admin/rules/[id]", role: "university_admin", page: RuleVersionPage as unknown as AnyPage, params: { id: "22222222-2222-4222-8222-222222222222" } },
];

const props = (params: Record<string, string>) => ({ params: Promise.resolve(params), searchParams: Promise.resolve({}) });

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe.each(PAGES)("$name", ({ role, page, params }) => {
  it.each(ROLES.filter((r) => r !== role))("refuses a %s before reading any data", async (other) => {
    const fake = fakeSupabase(other);
    current.client = fake.client;
    const err = await page(props(params)).catch((e) => e);
    expect(redirectTarget(err)).toBe("/no-access");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("sends a signed-out visitor to sign in", async () => {
    const fake = fakeSupabase(null);
    current.client = fake.client;
    const err = await page(props(params)).catch((e) => e);
    expect(redirectTarget(err)).toMatch(/^\/sign-in\?next=/);
    expect(fake.dataCalls()).toEqual([]);
  });
});
