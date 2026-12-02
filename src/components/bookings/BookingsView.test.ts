import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { applyBookingsFilter, parseBookingsFilter } from "./BookingsView";
import type { BookingRow } from "@/server/bookings";

const row = (id: string, state: BookingRow["state"], startDate: string): BookingRow => ({
  id,
  applicationId: id,
  reference: null,
  studentName: "Natasha M.",
  listingId: "l",
  listingName: "Olympia Park Rooms",
  roomNumber: "1",
  bedId: `bed-${id}`,
  bedLabel: "A",
  bedState: state === "occupied" ? "occupied" : "reserved",
  startDate,
  endDate: "2027-06-30",
  state,
  deposit: "paid",
});

const today = "2027-01-05";
const ROWS = [row("soon", "reserved", "2027-01-10"), row("late", "reserved", "2027-02-20"), row("past", "reserved", "2027-01-01"), row("in", "occupied", "2027-01-02")];

describe("parseBookingsFilter", () => {
  it("reads a known state and the due shortcut, and ignores anything else", () => {
    expect(parseBookingsFilter({ state: "occupied" })).toEqual({ state: "occupied", due: false });
    expect(parseBookingsFilter({ due: "1" })).toEqual({ state: null, due: true });
    expect(parseBookingsFilter({ state: "nonsense", due: "yes" })).toEqual({ state: null, due: false });
  });
});

describe("applyBookingsFilter", () => {
  it("keeps everything with no filter", () => {
    expect(applyBookingsFilter(ROWS, { state: null, due: false }, today)).toHaveLength(4);
  });

  it("filters by state", () => {
    expect(applyBookingsFilter(ROWS, { state: "occupied", due: false }, today).map((r) => r.id)).toEqual(["in"]);
  });

  it("Check in due: reserved, starting within 7 days or already started", () => {
    expect(applyBookingsFilter(ROWS, { state: null, due: true }, today).map((r) => r.id)).toEqual(["soon", "past"]);
  });
});
