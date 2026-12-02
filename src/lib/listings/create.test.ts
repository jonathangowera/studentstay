import { describe, expect, it } from "vitest";
import {
  CAPACITY,
  LISTING_EDIT_COLUMNS,
  LISTING_INSERT_COLUMNS,
  OWNER_LISTING_TYPES,
  ROOM_INSERT_COLUMNS,
  bedLabels,
  canSubmitForReview,
  createMessage,
  parseListingEdit,
  parseNewListing,
  parseNewRoom,
} from "./create";
import { extractErrorCode } from "@/lib/errors";

const LISTING = "77777777-7777-4777-8777-777777777777";
const BIZ = "88888888-8888-4888-8888-888888888888";
const BIZ2 = "89898989-8989-4989-8989-898989898989";

function form(fields: Record<string, string | string[]>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of ([] as string[]).concat(v)) fd.append(k, x);
  return fd;
}

const goodListing = {
  name: "Kabulonga Garden Rooms",
  type: "private_rental",
  area: "Kabulonga",
  address: "Plot 12, Demo Road",
  description: "Quiet rooms near the bus stop.",
  house_rules: "No visitors after 22:00.",
  gender: "mixed",
  gender_note: "",
  facilities: ["water", "wifi", "pool", "wifi"],
  rent_unit: "month",
  deposit_note: "One month's rent.",
  min_stay_note: "",
  lat: "",
  lng: "",
};

describe("parseNewListing", () => {
  it("builds the insert row from allowed columns only", () => {
    const r = parseNewListing(form(goodListing), [BIZ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.keys(r.data).sort()).toEqual([...LISTING_INSERT_COLUMNS].sort());
    expect(r.data).not.toHaveProperty("moderation");
    expect(r.data).not.toHaveProperty("institution_id");
    expect(r.data).not.toHaveProperty("verification");
    expect(r.data.partner_id).toBe(BIZ);
    // Unknown and repeated facilities are dropped, and the order is the display order.
    expect(r.data.facilities).toEqual(["wifi", "water"]);
    expect(r.data.gender_note).toBeNull();
    expect(r.data.lat).toBeNull();
  });

  it("ignores extra fields such as moderation, verification or institution_id", () => {
    const r = parseNewListing(form({ ...goodListing, moderation: "published", verification: "verified", institution_id: LISTING, capacity: "9" }), [BIZ]);
    expect(r.ok && Object.keys(r.data).sort()).toEqual([...LISTING_INSERT_COLUMNS].sort());
  });

  it("offers owners only the two non-university types", () => {
    expect(OWNER_LISTING_TYPES).toEqual(["recognised_boarding_house", "private_rental"]);
    const r = parseNewListing(form({ ...goodListing, type: "university_hostel" }), [BIZ]);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors.type).toBe("Choose the type of property.");
  });

  it("uses the only business without asking, and ignores a business in the form", () => {
    const r = parseNewListing(form({ ...goodListing, partner_id: BIZ2 }), [BIZ]);
    expect(r.ok && r.data.partner_id).toBe(BIZ);
  });

  it("needs one of the owner's businesses when there is more than one", () => {
    expect(parseNewListing(form(goodListing), [BIZ, BIZ2]).ok).toBe(false);
    const other = parseNewListing(form({ ...goodListing, partner_id: LISTING }), [BIZ, BIZ2]);
    expect(!other.ok && other.errors.partner_id).toBe("Choose the business that runs this property.");
    const mine = parseNewListing(form({ ...goodListing, partner_id: BIZ2 }), [BIZ, BIZ2]);
    expect(mine.ok && mine.data.partner_id).toBe(BIZ2);
  });

  it("refuses an owner with no business", () => {
    const r = parseNewListing(form(goodListing), []);
    expect(!r.ok && r.errors.form).toBe(createMessage("NO_BUSINESS"));
  });

  it("checks required fields, lengths, the price unit and who can stay", () => {
    const r = parseNewListing(form({ ...goodListing, name: "Ab", area: "", rent_unit: "week", gender: "anyone", description: "x".repeat(2001) }), [BIZ]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.name).toBe("Use at least 3 characters.");
    expect(r.errors.area).toBe("Enter the area.");
    expect(r.errors.rent_unit).toBe("Choose how room prices are charged.");
    expect(r.errors.gender).toBe("Choose who can stay.");
    expect(r.errors.description).toBe("Use 2,000 characters or fewer.");
  });

  it("accepts both coordinates or neither", () => {
    const both = parseNewListing(form({ ...goodListing, lat: "-15.3875", lng: "28.3228" }), [BIZ]);
    expect(both.ok && [both.data.lat, both.data.lng]).toEqual([-15.3875, 28.3228]);
    const one = parseNewListing(form({ ...goodListing, lat: "-15.3875" }), [BIZ]);
    expect(!one.ok && one.errors.lng).toBe("Enter both latitude and longitude, or leave both empty.");
    const far = parseNewListing(form({ ...goodListing, lat: "-95", lng: "28.1234567" }), [BIZ]);
    expect(!far.ok && Object.keys(far.errors).sort()).toEqual(["lat", "lng"]);
  });
});

describe("parseListingEdit", () => {
  it("builds the update row without type, partner or price unit", () => {
    const r = parseListingEdit(form({ ...goodListing, listing_id: LISTING, partner_id: BIZ, type: "university_hostel", rent_unit: "term" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.listingId).toBe(LISTING);
    expect(Object.keys(r.data.row).sort()).toEqual([...LISTING_EDIT_COLUMNS].sort());
    expect(r.data.row).not.toHaveProperty("rent_unit");
    expect(r.data.row).not.toHaveProperty("type");
  });

  it("refuses a bad listing id", () => {
    expect(parseListingEdit(form({ ...goodListing, listing_id: "nope" })).ok).toBe(false);
  });
});

describe("parseNewRoom", () => {
  const goodRoom = { listing_id: LISTING, room_number: "B-12", room_type: "double", floor: "1", wing: "East", gender: "", price: "K1,350" };

  it("takes capacity from the room type, never from the form", () => {
    for (const [type, n] of Object.entries(CAPACITY)) {
      const r = parseNewRoom(form({ ...goodRoom, room_type: type, capacity: "12" }));
      expect(r.ok && r.data.capacity).toBe(n);
    }
    expect(CAPACITY).toEqual({ single: 1, double: 2, triple: 3, quad: 4 });
  });

  it("builds the insert row from allowed columns only", () => {
    const r = parseNewRoom(form(goodRoom));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.keys(r.data).sort()).toEqual([...ROOM_INSERT_COLUMNS].sort());
    expect(r.data).toEqual({ listing_id: LISTING, room_number: "B-12", room_type: "double", capacity: 2, floor: 1, wing: "East", gender: null, price_zmw: 1350 });
  });

  it("needs a price greater than K0 and at most K100,000", () => {
    for (const [price, msg] of [
      ["0", "Enter an amount greater than K0."],
      ["100001", "Enter K100,000 or less."],
      ["abc", "Enter an amount in kwacha, for example 1350."],
      ["-5", "Enter an amount in kwacha, for example 1350."],
    ]) {
      const r = parseNewRoom(form({ ...goodRoom, price }));
      expect(!r.ok && r.errors.price).toBe(msg);
    }
    expect(parseNewRoom(form({ ...goodRoom, price: "100000" })).ok).toBe(true);
  });

  it("checks the room number, type, floor and who can stay", () => {
    const r = parseNewRoom(form({ ...goodRoom, room_number: "", room_type: "suite", floor: "1.5", gender: "anyone" }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.errors).sort()).toEqual(["floor", "gender", "room_number", "room_type"]);
    expect(parseNewRoom(form({ ...goodRoom, room_number: "x".repeat(21) })).ok).toBe(false);
    expect(parseNewRoom(form({ ...goodRoom, room_number: "<b>" })).ok).toBe(false);
  });

  it("keeps an optional room gender", () => {
    const r = parseNewRoom(form({ ...goodRoom, gender: "female_only", floor: "", wing: "" }));
    expect(r.ok && [r.data.gender, r.data.floor, r.data.wing]).toEqual(["female_only", null, null]);
  });
});

describe("bedLabels", () => {
  it("matches the labels the database creates", () => {
    expect(bedLabels("single")).toEqual(["A"]);
    expect(bedLabels("quad")).toEqual(["A", "B", "C", "D"]);
  });
});

describe("createMessage", () => {
  it("maps the database and app codes", () => {
    expect(createMessage("NOT_ALLOWED")).toBe("You can only change your own properties.");
    expect(createMessage("42501")).toBe("You can only change your own properties.");
    expect(createMessage("INVALID_TRANSITION")).toMatch(/cannot be submitted for review/);
    expect(createMessage("NO_ROOMS")).toBe("Add at least one room before you submit the property for review.");
    expect(createMessage("ROOM_NUMBER_TAKEN")).toMatch(/already has a room with that number/);
    expect(createMessage("SOMETHING_NEW")).toBe("Something went wrong. Please try again.");
  });

  it("recognises the duplicate room number from the database error", () => {
    const err = { code: "23505", message: 'duplicate key value violates unique constraint "rooms_listing_id_room_number_key"' };
    expect(extractErrorCode(err)).toBe("ROOM_NUMBER_TAKEN");
  });
});

describe("canSubmitForReview", () => {
  const rows = [
    { machine: "listing", from_state: "draft", to_state: "awaiting_moderation" },
    { machine: "listing", from_state: "suspended", to_state: "awaiting_moderation" },
  ];
  it("allows a draft with at least one room when the table allows the move", () => {
    expect(canSubmitForReview(rows, "draft", 1)).toEqual({ ok: true });
  });
  it("refuses a draft with no rooms", () => {
    expect(canSubmitForReview(rows, "draft", 0)).toEqual({ ok: false, code: "NO_ROOMS" });
  });
  it("refuses when the table does not allow the move", () => {
    expect(canSubmitForReview([], "draft", 3)).toEqual({ ok: false, code: "INVALID_TRANSITION" });
  });
  it("is only for drafts, even where the table allows a move to awaiting moderation", () => {
    expect(canSubmitForReview(rows, "suspended", 3)).toEqual({ ok: false, code: "INVALID_TRANSITION" });
    expect(canSubmitForReview(rows, "published", 3)).toEqual({ ok: false, code: "INVALID_TRANSITION" });
  });
});
