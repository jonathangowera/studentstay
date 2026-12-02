import { describe, expect, it, vi } from "vitest";
import { USER_ID, fakeSupabase, type Call } from "@/test/fake-supabase";

vi.mock("server-only", () => ({}));

import { MAX_PAGES, adminReport, hoursToDecide, ownerReport, readAll } from "./reports";

const BIZ = "88888888-8888-4888-8888-888888888888";
const L1 = "77777777-7777-4777-8777-777777777777";
const INST = "44444444-4444-4444-8444-444444444444";
const NOW = new Date("2026-12-02T10:00:00Z");

const pageOf = (n: number, row: Record<string, unknown>) => Array.from({ length: n }, () => ({ ...row }));
const rangeOf = (c: Call) => {
  const r = c.filters.find((f) => f.startsWith("range:"));
  return r ? Number(r.slice(6).split(",")[0]) : 0;
};

describe("readAll", () => {
  it("pages until a short page", async () => {
    const pages: number[] = [];
    const out = await readAll(async (from) => {
      pages.push(from);
      return { data: pageOf(from === 0 ? 1000 : 3, { x: 1 }), error: null };
    });
    expect(pages).toEqual([0, 1000]);
    expect(out.rows).toHaveLength(1003);
    expect(out.truncated).toBe(false);
  });

  it("says when it stopped early instead of silently totalling", async () => {
    const out = await readAll(async () => ({ data: pageOf(1000, { x: 1 }), error: null }));
    expect(out.rows).toHaveLength(MAX_PAGES * 1000);
    expect(out.truncated).toBe(true);
  });
});

describe("hoursToDecide", () => {
  it("uses the first decision after submission", () => {
    const apps = [
      { id: "a", submitted_at: "2026-12-01T00:00:00Z" },
      { id: "b", submitted_at: "2026-12-01T00:00:00Z" },
      { id: "c", submitted_at: null },
    ];
    const events = [
      { application_id: "a", to_status: "approved", created_at: "2026-12-01T10:00:00Z" },
      { application_id: "a", to_status: "declined", created_at: "2026-12-02T00:00:00Z" },
      { application_id: "b", to_status: "no_eligible_room", created_at: "2026-12-01T04:00:00Z" },
      { application_id: "c", to_status: "approved", created_at: "2026-12-01T04:00:00Z" },
    ];
    expect(hoursToDecide(apps, events)).toEqual([10, 4]);
  });
});

describe("ownerReport", () => {
  function owner(payments: (from: number) => Record<string, unknown>[]) {
    return fakeSupabase("owner", (c: Call) => {
      if (c.table === "partners") return { data: [{ id: BIZ, business_name: "Demo" }] };
      if (c.table === "listings") return { data: [{ id: L1, name: "Olympia Park Rooms", type: "private_rental", area: "Olympia", rent_unit: "month", moderation: "published", verification: "verified", last_updated_at: "2026-11-01", rooms: [{ id: "r", beds: [{ id: "b1", state: "available" }, { id: "b2", state: "occupied" }] }] }] };
      if (c.table === "bookings") return { count: c.filters.includes(`eq:"state","occupied"`) ? 2 : 0 };
      if (c.table === "maintenance_tickets") return { count: c.filters.includes(`eq:"status","pending"`) ? 1 : 0 };
      if (c.table === "payments") return { data: payments(rangeOf(c)) };
      return undefined;
    });
  }

  it("counts with head requests, sums every page of payments, and reads no names", async () => {
    const fake = owner((from) =>
      from === 0 ? pageOf(1000, { status: "successful", amount_zmw: 100 }) : [...pageOf(2, { status: "successful", amount_zmw: 50 }), { status: "failed", amount_zmw: 25 }],
    );
    const r = await ownerReport(fake.client as never, USER_ID, "year", NOW);
    const pay = r.sections.find((s) => s.id === "payments")!;
    expect(pay.rows.find((x) => x.label === "Total received")?.value).toBe(100_100);
    expect(pay.rows.find((x) => x.label === "Total failed")?.value).toBe(25);
    expect(pay.sentence).toBe("K100,100 received and K25 failed in the period.");
    expect(pay.note).not.toMatch(/first/);
    expect(r.sections.find((s) => s.id === "beds")?.sentence).toBe("1 bed of 2 is available now across 1 property.");
    expect(r.sections.find((s) => s.id === "bookings")?.rows.find((x) => x.label === "Checked in")?.value).toBe(2);
    expect(r.sections.find((s) => s.id === "repairs")?.sentence).toBe("1 request still open.");

    const bookings = fake.calls.filter((c) => c.table === "bookings");
    expect(bookings.every((c) => c.filters.includes(`in:"beds.rooms.listing_id",["${L1}"]`))).toBe(true);
    expect(bookings.every((c) => c.filters.some((f) => f.startsWith(`gte:"created_at"`)))).toBe(true);
    const payCalls = fake.calls.filter((c) => c.table === "payments");
    expect(payCalls).toHaveLength(2);
    for (const c of fake.calls) expect(c.columns ?? "").not.toMatch(/full_name|applicant_name|email|phone|student_number|payer|storage_path|original_name/);
    for (const l of r.lines) expect(`${l.section} ${l.label} ${l.value}`).not.toMatch(/@|\+260/);
  });

  it("says when the payment total is based on the first rows only", async () => {
    const fake = owner(() => pageOf(1000, { status: "successful", amount_zmw: 1 }));
    const r = await ownerReport(fake.client as never, USER_ID, "all", NOW);
    expect(r.sections.find((s) => s.id === "payments")?.note).toMatch(/Based on the first 100,000 rows only\./);
  });
});

describe("adminReport", () => {
  it("counts the institution's applications, documents, hostel repairs and deposits", async () => {
    const fake = fakeSupabase("university_admin", (c: Call) => {
      if (c.table === "applications" && c.columns === "id, submitted_at") return { data: [{ id: "a", submitted_at: "2026-12-01T00:00:00Z" }] };
      if (c.table === "applications") return { count: c.filters.includes(`eq:"status","approved"`) ? 3 : 0 };
      if (c.table === "application_events") return { data: [{ application_id: "a", to_status: "approved", created_at: "2026-12-01T06:00:00Z" }] };
      if (c.table === "documents") return { count: 1 };
      if (c.table === "listings") return { data: [{ id: L1 }] };
      if (c.table === "maintenance_tickets") return { count: 0 };
      if (c.table === "payments") return { data: [{ status: "successful", amount_zmw: 1500 }] };
      return undefined;
    });
    const r = await adminReport(fake.client as never, INST, "all", NOW);
    const outcomes = r.sections.find((s) => s.id === "outcomes")!;
    expect(outcomes.rows.find((x) => x.label === "Allocated (approved)")?.value).toBe(3);
    expect(outcomes.rows.find((x) => x.label === "Median hours from submitted to decided")?.value).toBe("6");
    expect(r.sections.find((s) => s.id === "deposits")?.sentence).toBe("K1,500 in successful demonstration deposits.");
    for (const c of fake.calls.filter((c) => c.table === "applications")) expect(c.filters).toContain(`eq:"institution_id","${INST}"`);
    for (const c of fake.calls.filter((c) => c.table === "documents" || c.table === "payments" || c.table === "application_events")) {
      expect(c.filters).toContain(`eq:"applications.institution_id","${INST}"`);
    }
    expect(fake.calls.find((c) => c.table === "payments")?.filters).toContain(`eq:"purpose","deposit"`);
    for (const c of fake.calls) expect(c.columns ?? "").not.toMatch(/full_name|applicant_name|email|phone|student_number|payer|storage_path|original_name/);
  });
});
