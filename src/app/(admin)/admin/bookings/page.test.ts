/**
 * /admin/bookings and /owner/bookings: who can see what. Role refusals for both pages are also in
 * src/app/role-pages.test.ts. The pages are called directly with a fake Supabase client.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, type Call } from "@/test/fake-supabase";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import AdminBookings from "./page";
import OwnerBookings from "../../../(owner)/owner/bookings/page";

const INST = "44444444-4444-4444-8444-444444444444";
const HOSTEL = "77777777-7777-4777-8777-777777777777";
const BIZ = "88888888-8888-4888-8888-888888888888";

const props = { searchParams: Promise.resolve({}) };
type Page = (p: typeof props) => Promise<unknown>;

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe("/admin/bookings", () => {
  it("reads only the hostels the administrator's institution runs", async () => {
    const fake = fakeSupabase(
      "university_admin",
      (c: Call) => {
        if (c.table === "listings") return { data: [{ id: HOSTEL }] };
        if (c.table === "bookings") return { data: [] };
        if (c.table === "state_transitions") return { data: [] };
        return undefined;
      },
      { institution_id: INST },
    );
    current.client = fake.client;
    await (AdminBookings as unknown as Page)(props);
    expect(fake.calls.find((c) => c.table === "listings")?.filters).toEqual([`eq:"institution_id","${INST}"`]);
    expect(fake.calls.find((c) => c.table === "bookings")?.filters).toContain(`in:"beds.rooms.listing_id",["${HOSTEL}"]`);
    // Never the partnered listings (listing_distances) the administrator can also read.
    expect(fake.calls.some((c) => c.table === "listing_distances")).toBe(false);
  });

  it("reads no bookings for an administrator with no institution", async () => {
    const fake = fakeSupabase("university_admin", () => undefined, { institution_id: null });
    current.client = fake.client;
    await (AdminBookings as unknown as Page)(props);
    expect(fake.dataCalls()).toEqual([]);
  });
});

describe("/owner/bookings", () => {
  it("reads only bookings on the owner's own listings", async () => {
    const fake = fakeSupabase("owner", (c: Call) => {
      if (c.table === "partners") return { data: [{ id: BIZ, business_name: "Demo" }] };
      if (c.table === "listings") return { data: [{ id: HOSTEL }] };
      if (c.table === "bookings") return { data: [] };
      if (c.table === "state_transitions") return { data: [] };
      return undefined;
    });
    current.client = fake.client;
    await (OwnerBookings as unknown as Page)(props);
    expect(fake.calls.find((c) => c.table === "listings")?.filters).toEqual([`in:"partner_id",["${BIZ}"]`]);
    expect(fake.calls.find((c) => c.table === "bookings")?.filters).toContain(`in:"beds.rooms.listing_id",["${HOSTEL}"]`);
  });
});
