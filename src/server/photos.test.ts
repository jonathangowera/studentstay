import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, type Call } from "@/test/fake-supabase";

vi.mock("server-only", () => ({}));

let fake: ReturnType<typeof fakeSupabase>;
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => fake.client }));

import { cardCovers, coverPhotos, listingPhotos, photoSummaries, publicListingPhotos } from "./photos";

const PROJECT = "https://demo.supabase.co";
const L1 = "11111111-1111-4111-8111-111111111111";
const L2 = "22222222-2222-4222-8222-222222222222";
const L3 = "33333333-3333-4333-8333-333333333333";
const pid = (n: number) => `${n}${n}${n}${n}${n}${n}${n}${n}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`;
const row = (listing: string, n: number, position: number, caption: string | null = null) => ({
  id: pid(n),
  listing_id: listing,
  storage_path: `${listing}/${pid(n)}.jpg`,
  caption,
  position,
  created_at: `2026-12-01T0${n}:00:00Z`,
});
const ROWS = [row(L1, 1, 1, "Kitchen"), row(L1, 2, 0, "Front"), row(L2, 3, 3), row(L2, 4, 5, "Yard")];

beforeEach(() => vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", PROJECT));
afterEach(() => vi.unstubAllEnvs());

function client(reply?: (c: Call) => { data?: unknown; error?: unknown } | undefined) {
  fake = fakeSupabase(null, reply ?? ((c) => (c.table === "listing_photos" ? { data: ROWS } : undefined)));
  return fake;
}

describe("listingPhotos", () => {
  it("reads one listing's photos with named columns, cover first", async () => {
    const f = client((c) => (c.table === "listing_photos" ? { data: ROWS.filter((r) => r.listing_id === L1) } : undefined));
    const out = await listingPhotos(f.client as never, L1);
    expect(out.map((p) => p.caption)).toEqual(["Front", "Kitchen"]);
    expect(out[0].url).toBe(`${PROJECT}/storage/v1/object/public/listing-photos/${L1}/${pid(2)}.jpg`);
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0].columns).toBe("id, listing_id, storage_path, caption, position, created_at");
    expect(f.calls[0].columns).not.toContain("created_by");
    expect(f.calls[0].filters[0]).toBe(`eq:"listing_id","${L1}"`);
  });

  it("does not query for an id that is not a UUID", async () => {
    const f = client();
    expect(await listingPhotos(f.client as never, "not-an-id")).toEqual([]);
    expect(f.calls).toHaveLength(0);
  });
});

describe("photoSummaries and coverPhotos", () => {
  it("uses ONE query for all the cards on a page", async () => {
    const f = client();
    const many = [L1, L2, L3, ...Array.from({ length: 9 }, (_, i) => `${i}${i}${i}${i}${i}${i}${i}${i}-bbbb-4bbb-8bbb-bbbbbbbbbbbb`)];
    const covers = await coverPhotos(f.client as never, many);
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0].table).toBe("listing_photos");
    expect(f.calls[0].filters[0]).toBe(`in:"listing_id",${JSON.stringify(many)}`);
    expect(covers.get(L1)).toEqual({ url: expect.stringContaining(`${L1}/${pid(2)}.jpg`), caption: "Front" });
    expect(covers.get(L2)?.url).toContain(pid(3));
    expect(covers.has(L3)).toBe(false);
  });

  it("counts the photos of each listing", async () => {
    const f = client();
    const s = await photoSummaries(f.client as never, [L1, L2, L3]);
    expect(s.get(L1)?.count).toBe(2);
    expect(s.get(L2)?.count).toBe(2);
    expect(s.get(L3)).toBeUndefined();
  });

  it("makes no query when there are no cards", async () => {
    const f = client();
    expect((await coverPhotos(f.client as never, [])).size).toBe(0);
    expect((await coverPhotos(f.client as never, ["x"])).size).toBe(0);
    expect(f.calls).toHaveLength(0);
  });

  it("gives no cover when the project URL is missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    const f = client();
    expect((await coverPhotos(f.client as never, [L1])).size).toBe(0);
  });
});

describe("public reads never fail the page", () => {
  it("returns no covers when the read fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    client(() => ({ error: { message: "boom", code: "XX000" } }));
    expect((await cardCovers([L1])).size).toBe(0);
    expect(await publicListingPhotos(L1)).toEqual([]);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("uses one query for the cards", async () => {
    client();
    const covers = await cardCovers([L1, L2]);
    expect(covers.size).toBe(2);
    expect(fake.calls).toHaveLength(1);
  });
});
