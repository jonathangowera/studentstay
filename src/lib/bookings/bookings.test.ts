import { describe, expect, it } from "vitest";
import { dateRange, daysUntil, earlyCheckInNotice, isCheckInDue, timingText, todayCAT } from "./dates";
import { BOOKING_STATES, bookingBadge, shortName } from "./labels";
import { BOOKING_MOVE, MOVE_WARNINGS, bookingMessage, bookingMoves, otherBookingMessage, parseBookingMove } from "./rules";

const BED_ROWS = [
  ["available", "blocked_for_maintenance"],
  ["available", "held"],
  ["blocked_for_maintenance", "available"],
  ["held", "available"],
  ["held", "reserved"],
  ["reserved", "available"],
  ["reserved", "blocked_for_maintenance"],
  ["reserved", "occupied"],
  ["occupied", "available"],
].map(([from_state, to_state]) => ({ machine: "bed", from_state, to_state }));

const BOOKING = "55555555-5555-4555-8555-555555555555";
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe("bookingBadge", () => {
  it("gives every state an icon, a text and a tone", () => {
    for (const s of BOOKING_STATES) {
      const b = bookingBadge(s);
      expect(b.label).toBeTruthy();
      expect(b.icon).toBeTruthy();
      expect(b.tone).toBeTruthy();
    }
    expect(bookingBadge("reserved").label).toBe("Reserved");
    expect(bookingBadge("occupied").label).toBe("Checked in");
    expect(bookingBadge("released").label).toBe("Checked out");
    expect(bookingBadge("nonsense").label).toBe("Unknown");
  });
});

describe("shortName", () => {
  it("keeps the first name and the last initial only", () => {
    expect(shortName("Natasha Mwale")).toBe("Natasha M.");
    expect(shortName("  Mary Ann  chanda ")).toBe("Mary C.");
    expect(shortName("Applicant")).toBe("Applicant");
    expect(shortName("")).toBeNull();
    expect(shortName(null)).toBeNull();
  });
});

describe("bookingMoves", () => {
  it("offers Check in and Cancel for a reserved booking on a reserved bed", () => {
    expect(bookingMoves(BED_ROWS, "reserved", "reserved")).toEqual(["check_in", "cancel"]);
  });

  it("offers Check out for an occupied booking on an occupied bed", () => {
    expect(bookingMoves(BED_ROWS, "occupied", "occupied")).toEqual(["check_out"]);
  });

  it("offers nothing when the booking and bed do not match, or the booking is finished", () => {
    expect(bookingMoves(BED_ROWS, "reserved", "occupied")).toEqual([]);
    expect(bookingMoves(BED_ROWS, "reserved", "blocked_for_maintenance")).toEqual([]);
    for (const s of ["released", "cancelled", "expired"] as const) expect(bookingMoves(BED_ROWS, s, "available")).toEqual([]);
  });

  it("follows state_transitions", () => {
    expect(bookingMoves([], "reserved", "reserved")).toEqual([]);
    const noCancel = BED_ROWS.filter((r) => !(r.from_state === "reserved" && r.to_state === "available"));
    expect(bookingMoves(noCancel, "reserved", "reserved")).toEqual(["check_in"]);
  });

  it("maps each move to the bed move the trigger follows, and never to blocked for maintenance", () => {
    expect([BOOKING_MOVE.check_in.bedFrom, BOOKING_MOVE.check_in.bedTo]).toEqual(["reserved", "occupied"]);
    expect([BOOKING_MOVE.check_out.bedFrom, BOOKING_MOVE.check_out.bedTo]).toEqual(["occupied", "available"]);
    expect([BOOKING_MOVE.cancel.bedFrom, BOOKING_MOVE.cancel.bedTo]).toEqual(["reserved", "available"]);
    for (const m of Object.values(BOOKING_MOVE)) expect(m.bedTo).not.toBe("blocked_for_maintenance");
  });
});

describe("warnings and messages", () => {
  it("warns that a cancelled deposit is not refunded and the application stays", () => {
    expect(MOVE_WARNINGS.cancel.join(" ")).toContain("not refunded automatically");
    expect(MOVE_WARNINGS.cancel.join(" ")).toContain("stays Approved or Accepted");
  });

  it("names the other booking's dates but no student", () => {
    expect(otherBookingMessage("2027-01-12", "2027-06-30")).toBe(
      "This bed has another live booking (12 Jan 2027 to 30 Jun 2027). Changing the bed would change that booking too, so nothing was saved.",
    );
  });

  it("maps the codes", () => {
    expect(bookingMessage("STATE_CHANGED")).toMatch(/changed while you were looking/);
    expect(bookingMessage("42501")).toBe("You can only manage bookings at properties you look after.");
    expect(bookingMessage("INVALID_TRANSITION")).toMatch(/not possible/);
    expect(bookingMessage("ANYTHING")).toBe("Something went wrong. Please try again.");
  });
});

describe("parseBookingMove", () => {
  it("needs a booking id", () => {
    expect(parseBookingMove(form({ booking_id: "x" }), "check_in").ok).toBe(false);
    expect(parseBookingMove(form({ booking_id: BOOKING }), "check_in")).toEqual({ ok: true, data: { bookingId: BOOKING, note: null } });
  });

  it("needs a reason to cancel, at most 500 characters", () => {
    const none = parseBookingMove(form({ booking_id: BOOKING }), "cancel");
    expect(!none.ok && none.errors.note).toBe("Give a reason for cancelling.");
    const long = parseBookingMove(form({ booking_id: BOOKING, note: "x".repeat(501) }), "cancel");
    expect(!long.ok && long.errors.note).toBe("Use 500 characters or fewer.");
    expect(parseBookingMove(form({ booking_id: BOOKING, note: " Student left " }), "cancel")).toEqual({
      ok: true,
      data: { bookingId: BOOKING, note: "Student left" },
    });
  });
});

describe("dates", () => {
  it("uses the Lusaka calendar day", () => {
    // 23:30 UTC on 1 Dec is 01:30 on 2 Dec in Lusaka.
    expect(todayCAT(new Date("2026-12-01T23:30:00Z"))).toBe("2026-12-02");
  });

  it("counts days and writes the timing", () => {
    const today = "2027-01-05";
    expect(daysUntil("2027-01-12", today)).toBe(7);
    expect(timingText("reserved", "2027-01-08", "2027-06-30", today)).toBe("Starts in 3 days");
    expect(timingText("reserved", "2027-01-06", "2027-06-30", today)).toBe("Starts tomorrow");
    expect(timingText("reserved", "2027-01-05", "2027-06-30", today)).toBe("Starts today");
    expect(timingText("reserved", "2027-01-03", "2027-06-30", today)).toBe("Started 2 days ago");
    expect(timingText("occupied", "2027-01-01", "2027-01-06", today)).toBe("Ends in 1 day");
    expect(timingText("released", "2026-01-01", "2026-06-30", today)).toBe("Ended");
    expect(timingText("reserved", "bad", "2027-06-30", today)).toBe("");
    expect(dateRange("2027-01-12", "2027-06-30")).toBe("12 Jan 2027 to 30 Jun 2027");
  });

  it("marks check in due from 7 days before the start, and after it", () => {
    const today = "2027-01-05";
    expect(isCheckInDue("reserved", "2027-01-12", today)).toBe(true);
    expect(isCheckInDue("reserved", "2027-01-13", today)).toBe(false);
    expect(isCheckInDue("reserved", "2027-01-01", today)).toBe(true);
    expect(isCheckInDue("occupied", "2027-01-06", today)).toBe(false);
  });

  it("shows an early notice only more than 7 days before the start", () => {
    expect(earlyCheckInNotice("2027-01-12", "2027-01-05")).toBeNull();
    expect(earlyCheckInNotice("2027-01-25", "2027-01-05")).toBe(
      "This booking starts on 25 Jan 2027, in 20 days. Check in only if the student has really moved in.",
    );
  });
});
