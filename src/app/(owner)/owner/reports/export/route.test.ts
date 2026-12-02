/**
 * The CSV route handlers for /owner/reports/export and /admin/reports/export. Called directly with a fake Supabase
 * client: requireRole first, then the same reads, then text/csv with counts and amounts only.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, redirectTarget, type Call } from "@/test/fake-supabase";
import { ROLES, type Role } from "@/lib/auth/roles";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import { GET as ownerExport } from "./route";
import { GET as adminExport } from "../../../../(admin)/admin/reports/export/route";

const BIZ = "88888888-8888-4888-8888-888888888888";
const L1 = "77777777-7777-4777-8777-777777777777";
const INST = "44444444-4444-4444-8444-444444444444";

function signIn(role: Role | null, profile: Record<string, unknown> = {}) {
  const fake = fakeSupabase(
    role,
    (c: Call) => {
      if (c.table === "partners") return { data: [{ id: BIZ, business_name: "Demo Lettings" }] };
      if (c.table === "listings" && c.columns?.includes("rooms"))
        return { data: [{ id: L1, name: '=HYPERLINK("x"), "Olympia"', type: "private_rental", area: "Olympia", rent_unit: "month", moderation: "published", verification: "verified", last_updated_at: "2026-11-01", rooms: [] }] };
      if (c.table === "listings") return { data: [{ id: L1 }] };
      if (c.table === "payments") return { data: [{ status: "successful", amount_zmw: 1350 }] };
      if (c.table === "application_events") return { data: [] };
      if (c.table === "applications" && c.columns === "id, submitted_at") return { data: [] };
      return { count: 0 };
    },
    profile,
  );
  current.client = fake.client;
  return fake;
}

const req = (path: string) => new Request(`http://localhost:3000${path}`);

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe.each([
  { name: "/owner/reports/export", run: () => ownerExport(req("/owner/reports/export?period=year")), allowed: "owner" as Role },
  { name: "/admin/reports/export", run: () => adminExport(req("/admin/reports/export")), allowed: "university_admin" as Role },
])("$name", ({ run, allowed }) => {
  it.each(ROLES.filter((r) => r !== allowed))("refuses a %s before any data is read", async (role) => {
    const fake = signIn(role);
    expect(redirectTarget(await run().catch((e) => e))).toBe("/no-access");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("sends a signed-out visitor to sign in before any data is read", async () => {
    const fake = signIn(null);
    expect(redirectTarget(await run().catch((e) => e))).toMatch(/^\/sign-in\?next=/);
    expect(fake.dataCalls()).toEqual([]);
  });
});

describe("the CSV", () => {
  it("is text/csv with the date in the file name, counts and amounts only, and escaped cells", async () => {
    const fake = signIn("owner", { full_name: "Rachael Musongo" });
    const res = await ownerExport(req("/owner/reports/export?period=year"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("Content-Disposition")).toMatch(/^attachment; filename="studentstay-owner-report-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await res.text();
    expect(body.startsWith('"Section","Figure","Value"\r\n')).toBe(true);
    expect(body).toContain('"Report","Period: This year so far",""');
    expect(body).toContain('"Payments by status","Total received",1350');
    // A property name that looks like a formula is neutralised, and its quotes and comma stay inside the cell.
    expect(body).toContain(`"'=HYPERLINK(""x""), ""Olympia"": Available",0`);
    // Never a person's name, email or phone number.
    expect(body).not.toMatch(/Rachael|Musongo|@example\.com|demo@|\+260/);
    for (const c of fake.calls) expect(c.columns ?? "").not.toMatch(/full_name|applicant_name|email|phone|student_number|payer/);
  });

  it("refuses an administrator with no institution, without reading", async () => {
    const fake = signIn("university_admin", { institution_id: null });
    const res = await adminExport(req("/admin/reports/export"));
    expect(res.status).toBe(403);
    expect(fake.dataCalls()).toEqual([]);
  });

  it("gives the administrator their institution's figures", async () => {
    signIn("university_admin", { institution_id: INST });
    const res = await adminExport(req("/admin/reports/export?period=all"));
    expect(res.headers.get("Content-Disposition")).toMatch(/studentstay-admin-report-/);
    const body = await res.text();
    expect(body).toContain('"Outcomes","Median hours from submitted to decided","No decided applications yet"');
    expect(body).not.toMatch(/@|full_name/);
  });

  it("answers a failed read with a reference, not the raw error", async () => {
    const fake = fakeSupabase("owner", (c: Call) => (c.table === "partners" ? { error: { message: "secret detail" } } : undefined));
    current.client = fake.client;
    const res = await ownerExport(req("/owner/reports/export"));
    expect(res.status).toBe(500);
    const body = await res.text();
    expect(body).toMatch(/Reference: REF-[A-Z0-9]{6}/);
    expect(body).not.toContain("secret detail");
  });
});
