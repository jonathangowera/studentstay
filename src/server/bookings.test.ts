import { describe, expect, it, vi } from "vitest";
import { USER_ID, fakeSupabase, type Call, type Reply } from "@/test/fake-supabase";

vi.mock("server-only", () => ({}));

import { bookingsFor, depositStatus, scopeListingIds } from "./bookings";

const MINE = "77777777-7777-4777-8777-777777777777";
const OTHER = "76767676-7676-4767-8767-767676767676";
const BIZ = "88888888-8888-4888-8888-888888888888";
const INST = "44444444-4444-4444-8444-444444444444";
const APP_PRIVATE = "11111111-1111-4111-8111-111111111111";
const APP_UNI = "12121212-1212-4121-8121-121212121212";

const booking = (id: string, app: string, listing: string, extra: Record<string, unknown> = {}) => ({
  id,
  application_id: app,
  start_date: "2027-01-12",
  end_date: "2027-06-30",
  state: "reserved",
  created_at: "2026-12-01T08:00:00Z",
  payments: [{ purpose: "deposit", status: "successful" }],
  beds: { id: `bed-${id}`, label: "A", state: "reserved", rooms: { room_number: "12", listing_id: listing, listings: { name: "Olympia Park Rooms" } } },
  ...extra,
});

function client(reply: (c: Call) => Reply | undefined) {
  return fakeSupabase("owner", reply).client as never;
}

describe("scopeListingIds", () => {
  it("uses the owner's own businesses", async () => {
    const fake = fakeSupabase("owner", (c) => {
      if (c.table === "partners") return { data: [{ id: BIZ, business_name: "Demo" }] };
      if (c.table === "listings") return { data: [{ id: MINE }] };
      return undefined;
    });
    expect(await scopeListingIds(fake.client as never, { role: "owner", userId: USER_ID })).toEqual([MINE]);
    expect(fake.calls.find((c) => c.table === "listings")?.filters).toEqual([`in:"partner_id",["${BIZ}"]`]);
  });

  it("uses only the hostels the administrator's institution runs", async () => {
    const fake = fakeSupabase("university_admin", (c) => (c.table === "listings" ? { data: [{ id: MINE }] } : undefined));
    expect(await scopeListingIds(fake.client as never, { role: "university_admin", institutionId: INST })).toEqual([MINE]);
    expect(fake.calls.find((c) => c.table === "listings")?.filters).toEqual([`eq:"institution_id","${INST}"`]);
  });

  it("is empty for an administrator with no institution", async () => {
    const fake = fakeSupabase("university_admin");
    expect(await scopeListingIds(fake.client as never, { role: "university_admin", institutionId: null })).toEqual([]);
    expect(fake.dataCalls()).toEqual([]);
  });
});

describe("bookingsFor", () => {
  it("gives owners first name and last initial from the private inbox, and University allocation otherwise", async () => {
    const calls: Call[] = [];
    const rows = await bookingsFor(
      client((c) => {
        calls.push(c);
        if (c.table === "partners") return { data: [{ id: BIZ, business_name: "Demo" }] };
        if (c.table === "listings") return { data: [{ id: MINE }] };
        if (c.table === "bookings") return { data: [booking("b1", APP_PRIVATE, MINE), booking("b2", APP_UNI, MINE), booking("b3", APP_UNI, OTHER)] };
        if (c.table === "private_application_inbox") return { data: [{ id: APP_PRIVATE, reference: "APP-2026-0420", applicant_name: "Natasha Mwale" }] };
        return undefined;
      }),
      { role: "owner", userId: USER_ID },
    );
    // A row outside the scope never shows, even if the database returned it.
    expect(rows.map((r) => r.id)).toEqual(["b1", "b2"]);
    expect(rows[0]).toMatchObject({ studentName: "Natasha M.", reference: "APP-2026-0420", deposit: "paid", listingName: "Olympia Park Rooms", bedLabel: "A" });
    expect(rows[1]).toMatchObject({ studentName: "University allocation", reference: null });
    const q = calls.find((c) => c.table === "bookings");
    // Named columns, no profile or application embed for owners, no email or phone anywhere.
    expect(q?.columns).not.toContain("*");
    expect(q?.columns).not.toContain("profiles");
    expect(q?.columns).not.toMatch(/email|phone/);
    expect(q?.filters).toEqual([`in:"beds.rooms.listing_id",["${MINE}"]`, `order:"created_at",{"ascending":false}`]);
  });

  it("gives administrators the name and reference from their own institution's records", async () => {
    const calls: Call[] = [];
    const rows = await bookingsFor(
      client((c) => {
        calls.push(c);
        if (c.table === "listings") return { data: [{ id: MINE }] };
        if (c.table === "bookings")
          return { data: [booking("b1", APP_UNI, MINE, { profiles: { full_name: "Joseph Banda" }, applications: { reference: "APP-2026-0412" } })] };
        return undefined;
      }),
      { role: "university_admin", institutionId: INST },
    );
    expect(rows[0]).toMatchObject({ studentName: "Joseph B.", reference: "APP-2026-0412" });
    expect(calls.find((c) => c.table === "bookings")?.columns).toContain("profiles(full_name)");
    expect(calls.find((c) => c.table === "bookings")?.columns).not.toMatch(/email|phone/);
    expect(calls.some((c) => c.table === "private_application_inbox")).toBe(false);
  });

  it("reads no bookings when nothing is in scope", async () => {
    const calls: Call[] = [];
    expect(
      await bookingsFor(
        client((c) => {
          calls.push(c);
          return c.table === "partners" ? { data: [] } : undefined;
        }),
        { role: "owner", userId: USER_ID },
      ),
    ).toEqual([]);
    expect(calls.some((c) => c.table === "bookings")).toBe(false);
  });
});

describe("depositStatus", () => {
  it("reads the deposit payments only", () => {
    expect(depositStatus([{ purpose: "deposit", status: "successful" }])).toBe("paid");
    expect(depositStatus([{ purpose: "deposit", status: "failed" }, { purpose: "deposit", status: "pending" }])).toBe("pending");
    expect(depositStatus([{ purpose: "rent", status: "successful" }])).toBe("none");
    expect(depositStatus(null)).toBe("none");
  });
});
