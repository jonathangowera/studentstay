import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { orFilter, searchListings } from "./listings";
import { EMPTY_FILTERS, parseListingFilters } from "@/lib/listings/filters";
import { priceRange } from "@/lib/format";

type Reply = { data: unknown; count: number | null; error: { code: string; message: string } | null };

/**
 * A stand-in for the Supabase client: every builder method returns the builder, and awaiting it gives the reply
 * chosen for that query. Records each query so the test can see what was asked.
 */
type Query = { table: string; columns: string; head: boolean; filters: string[] };

function fakeClient(reply: (q: Query) => Reply) {
  const queries: Query[] = [];
  return {
    queries,
    client: {
      from(table: string) {
        return {
          select(columns: string, opts?: { head?: boolean }) {
            const q: Query = { table, columns, head: !!opts?.head, filters: [] };
            queries.push(q);
            const builder: Record<string, unknown> = {};
            for (const m of ["eq", "gt", "gte", "lte", "in", "contains", "overlaps", "not", "or", "order", "range"]) {
              builder[m] = (...args: unknown[]) => {
                if (m !== "order" && m !== "range") q.filters.push(`${m}:${args.map((a) => JSON.stringify(a)).join(",")}`);
                return builder;
              };
            }
            builder.then = (resolve: (r: Reply) => unknown) => resolve(reply(q));
            return builder;
          },
        };
      },
    },
  };
}

describe("searchListings", () => {
  it("returns the rows and the total", async () => {
    const { client } = fakeClient(() => ({ data: [{ id: "a", name: "A" }], count: 1, error: null }));
    const r = await searchListings(EMPTY_FILTERS, client as never);
    expect(r.rows.map((x) => x.id)).toEqual(["a"]);
    expect(r.total).toBe(1);
  });

  it("treats a page past the end as an empty page with the real total, not an error", async () => {
    const { client, queries } = fakeClient((q) =>
      q.head
        ? { data: null, count: 8, error: null }
        : { data: null, count: null, error: { code: "PGRST103", message: "Requested range not satisfiable" } },
    );
    const r = await searchListings({ ...EMPTY_FILTERS, page: 2 }, client as never);
    expect(r).toMatchObject({ rows: [], total: 8 });
    expect(queries.at(-1)).toMatchObject({ table: "listing_cards", columns: "id", head: true });
  });

  it("still throws other database errors", async () => {
    const { client } = fakeClient(() => ({ data: null, count: null, error: { code: "42501", message: "permission denied" } }));
    await expect(searchListings(EMPTY_FILTERS, client as never)).rejects.toMatchObject({ code: "42501" });
  });
});

describe("budget and rent unit", () => {
  const HOSTEL = { id: "h", name: "Riverside Hall", rent_unit: "term", price_from: 7500, price_to: 9000 };

  it("sends one or= filter with a month branch and a term branch", async () => {
    const { client, queries } = fakeClient(() => ({ data: [HOSTEL], count: 1, error: null }));
    await searchListings(parseListingFilters({ max: "1500", min: "1000" }), client as never);
    expect(queries[0].filters).toContain(
      `or:${JSON.stringify("and(rent_unit.eq.month,price_from.lte.1500,price_to.gte.1000),and(rent_unit.eq.term,price_from.lte.7500,price_to.gte.5000)")}`,
    );
    // The old as-stored comparisons are gone.
    expect(queries[0].filters.some((f) => f.startsWith("lte:") || f.startsWith("gte:"))).toBe(false);
  });

  it("returns the stored price, so the card still shows the price per term", async () => {
    const { client } = fakeClient(() => ({ data: [HOSTEL], count: 1, error: null }));
    const r = await searchListings(parseListingFilters({ max: "1500" }), client as never);
    expect(r.rows[0]).toMatchObject({ price_from: 7500, price_to: 9000, rent_unit: "term" });
    expect(priceRange(r.rows[0].price_from, r.rows[0].price_to, r.rows[0].rent_unit)).toBe("K7,500 to K9,000 per term");
  });

  it("runs the rooms query once per rent unit and merges the listing ids", async () => {
    const { client, queries } = fakeClient((q) =>
      q.table === "rooms"
        ? { data: q.filters.includes(`eq:"listings.rent_unit","term"`) ? [{ listing_id: "h" }] : [{ listing_id: "m" }, { listing_id: "h" }], count: null, error: null }
        : { data: [HOSTEL], count: 1, error: null },
    );
    await searchListings(parseListingFilters({ room: "double", max: "1500" }), client as never);
    const rooms = queries.filter((q) => q.table === "rooms");
    expect(rooms).toHaveLength(2);
    expect(rooms.every((q) => q.columns.includes("listings!inner(rent_unit)"))).toBe(true);
    expect(rooms.map((q) => q.filters.find((f) => f.startsWith("lte:")))).toEqual(['lte:"price_zmw",1500', 'lte:"price_zmw",7500']);
    const cards = queries.find((q) => q.table === "listing_cards");
    expect(cards?.filters).toContain(`in:"id",${JSON.stringify(["m", "h"])}`);
  });

  it("writes PostgREST or= text from groups", () => {
    expect(
      orFilter([
        [
          { op: "eq", column: "rent_unit", value: "month" },
          { op: "lte", column: "price_from", value: 1500 },
        ],
        [
          { op: "eq", column: "rent_unit", value: "term" },
          { op: "lte", column: "price_from", value: 7500 },
        ],
      ]),
    ).toBe("and(rent_unit.eq.month,price_from.lte.1500),and(rent_unit.eq.term,price_from.lte.7500)");
  });
});
