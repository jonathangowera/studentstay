import { describe, expect, it } from "vitest";
import {
  EMPTY_FILTERS,
  canonicalListingsUrl,
  effectiveSort,
  filtersToParams,
  hasActiveFilters,
  listingQueryPlan,
  listingsHref,
  pageCount,
  pageNumbers,
  parseListingFilters,
  roomMatchFor,
  roomQueryPlan,
  RENT_UNITS,
  budgetInUnit,
  type FilterOp,
} from "./filters";
import { TERM_MONTHS } from "@/lib/allocation/constants";

const parse = (qs: string) => parseListingFilters(new URLSearchParams(qs));

describe("parseListingFilters", () => {
  it("returns the defaults for an empty URL", () => {
    expect(parse("")).toEqual(EMPTY_FILTERS);
  });

  it("reads every filter", () => {
    const f = parse(
      "institution=unza&area=Kalingalinga&min=500&max=2000&type=private_rental&type=recognised_boarding_house" +
        "&room=double,single&gender=female_only&facilities=wifi&facilities=guard&free=1&fresh=1&sort=price&view=list&page=2",
    );
    expect(f).toEqual({
      institution: "UNZA",
      area: "Kalingalinga",
      min: 500,
      max: 2000,
      types: ["recognised_boarding_house", "private_rental"],
      rooms: ["single", "double"],
      genders: ["female_only"],
      facilities: ["wifi", "guard"],
      freeOnly: true,
      hideStale: true,
      sort: "price",
      view: "list",
      page: 2,
    });
  });

  it("accepts a plain object from Next.js searchParams", () => {
    const f = parseListingFilters({ type: ["private_rental", "university_hostel"], free: "on" });
    expect(f.types).toEqual(["university_hostel", "private_rental"]);
    expect(f.freeOnly).toBe(true);
  });

  it("drops values that are not allowed", () => {
    const f = parse("institution=<script>&type=castle&room=penthouse&gender=any&facilities=pool&sort=random&page=-3&min=abc&max=99999999");
    expect(f.institution).toBeNull();
    expect(f.types).toEqual([]);
    expect(f.rooms).toEqual([]);
    expect(f.genders).toEqual([]);
    expect(f.facilities).toEqual([]);
    expect(f.sort).toBe("best");
    expect(f.page).toBe(1);
    expect(f.min).toBeNull();
    expect(f.max).toBeNull();
  });

  it("removes duplicates", () => {
    expect(parse("room=single&room=single,single").rooms).toEqual(["single"]);
  });

  it("swaps min and max when they are the wrong way round", () => {
    const f = parse("min=3000&max=1000");
    expect([f.min, f.max]).toEqual([1000, 3000]);
  });

  it("reads the budget bands from the home page", () => {
    expect([parse("budget=0-1500").min, parse("budget=0-1500").max]).toEqual([null, 1500]);
    expect([parse("budget=1500-2500").min, parse("budget=1500-2500").max]).toEqual([1500, 2500]);
    expect([parse("budget=2500-").min, parse("budget=2500-").max]).toEqual([2500, null]);
    // Explicit min or max wins over the band.
    expect(parse("budget=0-1500&max=900").max).toBe(900);
  });

  it("ignores an over-long area", () => {
    expect(parse(`area=${"x".repeat(61)}`).area).toBeNull();
  });
});

describe("filtersToParams", () => {
  it("round-trips through the URL", () => {
    const qs =
      "institution=UNZA&area=Chelston&min=500&max=2000&type=private_rental&room=double&gender=mixed&facilities=wifi&free=1&fresh=1&sort=distance&view=list&page=3";
    const f = parse(qs);
    expect(parse(filtersToParams(f).toString())).toEqual(f);
  });

  it("leaves defaults out", () => {
    expect(filtersToParams(EMPTY_FILTERS).toString()).toBe("");
    expect(listingsHref(EMPTY_FILTERS)).toBe("/listings");
  });

  it("builds links with changes", () => {
    const f = parse("type=private_rental&page=4");
    expect(listingsHref(f, { page: 1, sort: "price" })).toBe("/listings?type=private_rental&sort=price");
  });

  it("knows when filters are active", () => {
    expect(hasActiveFilters(EMPTY_FILTERS)).toBe(false);
    expect(hasActiveFilters(parse("sort=price&page=2&view=list"))).toBe(false);
    expect(hasActiveFilters(parse("fresh=1"))).toBe(true);
  });
});

describe("listingQueryPlan", () => {
  it("has no filters by default and sorts by best match", () => {
    const plan = listingQueryPlan(EMPTY_FILTERS);
    expect(plan.filters).toEqual([]);
    expect(plan.order.map((o) => [o.column, o.ascending])).toEqual([
      ["beds_available", false],
      ["last_updated_at", false],
      ["id", true],
    ]);
    expect([plan.from, plan.to]).toEqual([0, 11]);
  });

  it("turns each filter into a database filter", () => {
    const plan = listingQueryPlan(
      parse("institution=UNZA&area=Kalingalinga&min=500&max=2000&type=private_rental&gender=female_only&facilities=wifi,guard&fresh=1"),
    );
    expect(plan.filters).toEqual([
      { op: "notNull", column: "distances->UNZA" },
      { op: "eq", column: "area", value: "Kalingalinga" },
      {
        op: "anyOf",
        groups: [
          [
            { op: "eq", column: "rent_unit", value: "month" },
            { op: "lte", column: "price_from", value: 2000 },
            { op: "gte", column: "price_to", value: 500 },
          ],
          [
            { op: "eq", column: "rent_unit", value: "term" },
            { op: "lte", column: "price_from", value: 2000 * TERM_MONTHS },
            { op: "gte", column: "price_to", value: 500 * TERM_MONTHS },
          ],
        ],
      },
      { op: "in", column: "type", value: ["private_rental"] },
      { op: "in", column: "gender", value: ["female_only"] },
      { op: "contains", column: "facilities", value: ["wifi", "guard"] },
      { op: "eq", column: "is_stale", value: false },
    ]);
  });

  it("uses the room types column for a room type without a budget", () => {
    expect(listingQueryPlan(parse("room=double")).filters).toEqual([
      { op: "overlaps", column: "room_types", value: ["double"] },
    ]);
  });

  it("uses free room types when only free beds are wanted", () => {
    const plan = listingQueryPlan(parse("room=single,quad&free=1"));
    expect(plan.filters).toEqual([
      { op: "overlaps", column: "free_room_types", value: ["single", "quad"] },
      { op: "gt", column: "beds_available", value: 0 },
    ]);
  });

  it("sorts by price, newest and distance", () => {
    expect(listingQueryPlan(parse("sort=price")).order[0]).toEqual({ column: "price_from", ascending: true, nullsFirst: false });
    expect(listingQueryPlan(parse("sort=updated")).order[0]).toEqual({
      column: "last_updated_at",
      ascending: false,
      nullsFirst: false,
    });
    expect(listingQueryPlan(parse("sort=distance&institution=ZCAS")).order[0]).toEqual({
      column: "distances->ZCAS",
      ascending: true,
      nullsFirst: false,
    });
  });

  it("always ends the order with the id so pages do not overlap", () => {
    for (const s of ["best", "price", "updated", "distance"]) {
      const order = listingQueryPlan(parse(`sort=${s}&institution=UNZA`)).order;
      expect(order[order.length - 1].column).toBe("id");
    }
  });

  it("falls back to best match for distance without an institution", () => {
    const f = parse("sort=distance");
    expect(effectiveSort(f)).toEqual({ sort: "best", distanceNeedsInstitution: true });
    expect(listingQueryPlan(f).order[0].column).toBe("beds_available");
  });

  it("lists page links with gaps", () => {
    expect(pageNumbers(1, 1)).toEqual([1]);
    expect(pageNumbers(1, 3)).toEqual([1, 2, 3]);
    expect(pageNumbers(5, 10)).toEqual([1, "gap", 4, 5, 6, "gap", 10]);
    expect(pageNumbers(10, 10)).toEqual([1, "gap", 9, 10]);
  });

  it("pages 12 at a time", () => {
    const plan = listingQueryPlan(parse("page=3"));
    expect([plan.from, plan.to]).toEqual([24, 35]);
    expect(pageCount(0)).toBe(1);
    expect(pageCount(12)).toBe(1);
    expect(pageCount(13)).toBe(2);
  });
});

// ---------------------------------------------------------------- room type and budget together

type FakeRoom = { listing_id: string; room_type: string; price_zmw: number; listings?: { rent_unit: string }; beds: { state: string }[] };
type FakeCard = {
  id: string;
  room_types: string[];
  free_room_types: string[];
  price_from: number;
  price_to: number;
  beds_available: number;
  rent_unit?: string;
};

/** A tiny stand-in for PostgREST: does a row pass every filter in a plan? Rows without a rent unit are per month. */
function passes(row: Record<string, unknown>, ops: FilterOp[]): boolean {
  return ops.every((f) => {
    if (f.op === "anyOf") return f.groups.some((g) => passes(row, g));
    if (f.column === "beds.state" && f.op === "eq") return (row.beds as { state: string }[]).some((b) => b.state === f.value);
    const v =
      f.column === "listings.rent_unit"
        ? ((row.listings as { rent_unit?: string } | undefined)?.rent_unit ?? "month")
        : f.column === "rent_unit"
          ? (row.rent_unit ?? "month")
          : row[f.column];
    switch (f.op) {
      case "eq":
        return v === f.value;
      case "gt":
        return (v as number) > f.value;
      case "gte":
        return (v as number) >= f.value;
      case "lte":
        return (v as number) <= f.value;
      case "in":
        return f.value.includes(v as string);
      case "contains":
        return f.value.every((x) => (v as string[]).includes(x));
      case "overlaps":
        return f.value.some((x) => (v as string[]).includes(x));
      case "notNull":
        return v !== null && v !== undefined;
    }
  });
}

/** Runs the search the way src/server/listings.ts does: rooms first when needed, then the cards. */
function search(qs: string, rooms: FakeRoom[], cards: FakeCard[]): string[] {
  const f = parse(qs);
  const match = roomMatchFor(f);
  // One rooms query per rent unit, as the server runs them.
  const roomListingIds = match
    ? RENT_UNITS.flatMap((u) => rooms.filter((r) => passes(r, roomQueryPlan(match, u)))).map((r) => r.listing_id)
    : undefined;
  const plan = listingQueryPlan(f, { roomListingIds });
  return cards.filter((c) => passes(c, plan.filters)).map((c) => c.id);
}

describe("room type and budget together", () => {
  // Cheap triple, expensive double: the listing's price_from (900) is inside the budget, but its double is not.
  const mixed: FakeRoom[] = [
    { listing_id: "mixed", room_type: "triple", price_zmw: 900, beds: [{ state: "available" }] },
    { listing_id: "mixed", room_type: "double", price_zmw: 2100, beds: [{ state: "available" }] },
  ];
  // A double inside the budget, but its only free bed is in the single room.
  const fullDouble: FakeRoom[] = [
    { listing_id: "full", room_type: "double", price_zmw: 1200, beds: [{ state: "occupied" }, { state: "held" }] },
    { listing_id: "full", room_type: "single", price_zmw: 2500, beds: [{ state: "available" }] },
  ];
  const good: FakeRoom[] = [{ listing_id: "good", room_type: "double", price_zmw: 1350, beds: [{ state: "available" }] }];
  const rooms = [...mixed, ...fullDouble, ...good];
  const cards: FakeCard[] = [
    { id: "mixed", room_types: ["double", "triple"], free_room_types: ["double", "triple"], price_from: 900, price_to: 2100, beds_available: 2 },
    { id: "full", room_types: ["double", "single"], free_room_types: ["single"], price_from: 1200, price_to: 2500, beds_available: 1 },
    { id: "good", room_types: ["double"], free_room_types: ["double"], price_from: 1350, price_to: 1350, beds_available: 1 },
  ];

  it("reproduces the old bug: listing columns alone match a cheap triple with an expensive double", () => {
    const oldFilters: FilterOp[] = [
      { op: "lte", column: "price_from", value: 1500 },
      { op: "overlaps", column: "room_types", value: ["double"] },
    ];
    expect(cards.filter((c) => passes(c, oldFilters)).map((c) => c.id)).toContain("mixed");
  });

  it("does not match a listing whose double costs more than the budget", () => {
    expect(search("room=double&max=1500", rooms, cards)).toEqual(["full", "good"]);
  });

  it("needs the free bed in the matching room when only free beds are wanted", () => {
    expect(search("room=double&max=1500&free=1", rooms, cards)).toEqual(["good"]);
  });

  it("applies a minimum budget to the room price too", () => {
    expect(search("room=double&min=2000", rooms, cards)).toEqual(["mixed"]);
  });

  it("matches nothing when no room fits", () => {
    expect(search("room=double&max=500", rooms, cards)).toEqual([]);
  });

  it("builds the rooms filters and replaces the listing budget and room type filters with the ids", () => {
    const f = parse("room=double&max=1500&free=1");
    const match = roomMatchFor(f);
    expect(match && roomQueryPlan(match, "month")).toEqual([
      { op: "in", column: "room_type", value: ["double"] },
      { op: "eq", column: "listings.rent_unit", value: "month" },
      { op: "lte", column: "price_zmw", value: 1500 },
      { op: "eq", column: "beds.state", value: "available" },
    ]);
    expect(match && roomQueryPlan(match, "term")).toEqual([
      { op: "in", column: "room_type", value: ["double"] },
      { op: "eq", column: "listings.rent_unit", value: "term" },
      { op: "lte", column: "price_zmw", value: 1500 * TERM_MONTHS },
      { op: "eq", column: "beds.state", value: "available" },
    ]);
    expect(listingQueryPlan(f, { roomListingIds: ["a", "b", "a"] }).filters).toEqual([
      { op: "in", column: "id", value: ["a", "b"] },
      { op: "gt", column: "beds_available", value: 0 },
    ]);
  });

  it("refuses to plan a room type with a budget without the room listing ids", () => {
    expect(() => listingQueryPlan(parse("room=double&max=1500"))).toThrow();
    expect(roomMatchFor(parse("room=double"))).toBeNull();
    expect(roomMatchFor(parse("max=1500"))).toBeNull();
  });
});

describe("canonicalListingsUrl", () => {
  const canon = (qs: string) => canonicalListingsUrl(new URLSearchParams(qs));
  it("returns null for an address that is already canonical", () => {
    expect(canon("")).toBeNull();
    expect(canon("max=1500&room=double")).toBeNull();
  });
  it("treats the fixed links on the home page as canonical", () => {
    for (const qs of ["type=university_hostel", "type=recognised_boarding_house&type=private_rental", "free=1", "institution=UNZA"]) {
      expect(canon(qs)).toBeNull();
    }
  });
  it("rewrites budget bands, defaults, order and junk", () => {
    expect(canon("budget=0-1500")).toBe("/listings?max=1500");
    expect(canon("room=double&max=1500")).toBe("/listings?max=1500&room=double");
    expect(canon("sort=best&page=1")).toBe("/listings");
    expect(canon("room=castle")).toBe("/listings");
  });
});

// ---------------------------------------------------------------- hostel prices per term

describe("hostel prices are compared per month", () => {
  // A budget of K1,500 a month is K7,500 a term (TERM_MONTHS = 5).
  const BUDGET = 1500;
  const AT = BUDGET * TERM_MONTHS; // exactly K1,500 a month
  const card = (id: string, price: number, rent_unit = "term"): FakeCard => ({
    id,
    room_types: ["double"],
    free_room_types: ["double"],
    price_from: price,
    price_to: price,
    beds_available: 1,
    rent_unit,
  });
  const room = (listing_id: string, price: number, rent_unit = "term"): FakeRoom => ({
    listing_id,
    room_type: "double",
    price_zmw: price,
    listings: { rent_unit },
    beds: [{ state: "available" }],
  });

  it("uses five months a term, from the allocation constants", () => {
    expect(TERM_MONTHS).toBe(5);
    expect(budgetInUnit(BUDGET, "term")).toBe(7500);
    expect(budgetInUnit(BUDGET, "month")).toBe(1500);
  });

  describe("maximum budget", () => {
    const cards = [
      card("at", AT),
      card("one-over", (BUDGET + 1) * TERM_MONTHS), // K1,501 a month
      card("one-under", (BUDGET - 1) * TERM_MONTHS), // K1,499 a month
      card("a-fifth-over", AT + 1), // K1,500.20 a month
    ];
    const rooms = cards.map((c) => room(c.id, c.price_from));

    it("keeps a hostel exactly at the budget and one kwacha under, and drops one kwacha over", () => {
      expect(search(`max=${BUDGET}`, [], cards)).toEqual(["at", "one-under"]);
    });

    it("applies the same rule when a room type is chosen too", () => {
      expect(search(`room=double&max=${BUDGET}`, rooms, cards)).toEqual(["at", "one-under"]);
    });

    it("would have dropped every hostel before, when term prices were compared as stored", () => {
      const asStored: FilterOp[] = [{ op: "lte", column: "price_from", value: BUDGET }];
      expect(cards.filter((c) => passes(c, asStored))).toEqual([]);
    });
  });

  describe("minimum budget", () => {
    const cards = [card("at", AT), card("one-over", (BUDGET + 1) * TERM_MONTHS), card("one-under", (BUDGET - 1) * TERM_MONTHS)];
    const rooms = cards.map((c) => room(c.id, c.price_from));

    it("keeps a hostel exactly at the minimum and one kwacha over, and drops one kwacha under", () => {
      expect(search(`min=${BUDGET}`, [], cards)).toEqual(["at", "one-over"]);
      expect(search(`room=double&min=${BUDGET}`, rooms, cards)).toEqual(["at", "one-over"]);
    });
  });

  describe("monthly listings are unchanged", () => {
    const cards = [card("at", BUDGET, "month"), card("one-over", BUDGET + 1, "month"), card("one-under", BUDGET - 1, "month")];
    const rooms = cards.map((c) => room(c.id, c.price_from, "month"));

    it("compares month prices as stored", () => {
      expect(search(`max=${BUDGET}`, [], cards)).toEqual(["at", "one-under"]);
      expect(search(`min=${BUDGET}`, [], cards)).toEqual(["at", "one-over"]);
      expect(search(`room=double&max=${BUDGET}`, rooms, cards)).toEqual(["at", "one-under"]);
    });

    it("does not treat a month price as a term price", () => {
      // K7,500 a month is far over a K1,500 budget, even though K7,500 a term would fit.
      expect(search(`max=${BUDGET}`, [], [card("month-7500", AT, "month"), card("term-7500", AT)])).toEqual(["term-7500"]);
    });
  });

  it("does not change the order: price sort still uses the stored price_from", () => {
    expect(listingQueryPlan(parse(`max=${BUDGET}&sort=price`)).order[0]).toEqual({ column: "price_from", ascending: true, nullsFirst: false });
  });
});
