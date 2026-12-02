/**
 * Where the pages read property photos, called directly with a fake Supabase client: the owner's page reads photos
 * only after the listing is found to be theirs, and the moderation list reads every listing's photos with one query.
 * Refusals of wrong roles and signed-out visitors are in role-pages.test.ts.
 */
import { isValidElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, type Call } from "@/test/fake-supabase";
import type { Role } from "@/lib/auth/roles";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import OwnerListing from "./(owner)/owner/listings/[id]/page";
import SystemListings from "./(system)/system/listings/page";

const PROJECT = "https://demo.supabase.co";
const BIZ = "88888888-8888-4888-8888-888888888888";
const OTHER_BIZ = "66666666-6666-4666-8666-666666666666";
const L1 = "11111111-1111-4111-8111-111111111111";
const L2 = "22222222-2222-4222-8222-222222222222";
const L3 = "33333333-3333-4333-8333-333333333333";
const pid = (n: number) => `${n}${n}${n}${n}${n}${n}${n}${n}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`;
const photo = (listing: string, n: number, position: number, caption: string | null = null) => ({
  id: pid(n),
  listing_id: listing,
  storage_path: `${listing}/${pid(n)}.webp`,
  caption,
  position,
  created_at: `2026-12-01T0${n}:00:00Z`,
});

const listing = (id: string, name: string, moderation: string, partner = BIZ) => ({
  id,
  partner_id: partner,
  name,
  type: "hostel",
  area: "Rhodes Park",
  rent_unit: "month",
  moderation,
  verification: "pending",
  last_updated_at: "2026-12-01T08:00:00Z",
  address: null,
  description: null,
  house_rules: null,
  gender: "mixed",
  gender_note: null,
  facilities: [],
  deposit_note: null,
  min_stay_note: null,
  lat: null,
  lng: null,
  partners: { business_name: "Demo Lettings" },
  rooms: [],
});

function found(node: ReactNode, name: string): Record<string, unknown>[] {
  if (Array.isArray(node)) return node.flatMap((n) => found(n, name));
  if (!isValidElement(node)) return [];
  const props = node.props as Record<string, unknown>;
  const here = typeof node.type === "function" && node.type.name === name ? [props] : [];
  return [...here, ...found(props.children as ReactNode, name)];
}

function signIn(role: Role, reply: (c: Call) => { data?: unknown; error?: unknown } | undefined) {
  const fake = fakeSupabase(role, reply);
  current.client = fake.client;
  return fake;
}

const photoReads = (f: ReturnType<typeof signIn>) => f.calls.filter((c) => c.table === "listing_photos");

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", PROJECT);
});
afterEach(() => vi.unstubAllEnvs());

describe("owner property page photos", () => {
  const ownerReply = (partner: string) => (c: Call) => {
    if (c.table === "partners") return { data: [{ id: BIZ, business_name: "Demo Lettings" }] };
    if (c.table === "listings") return { data: listing(L1, "Riverside Hall", "draft", partner) };
    if (c.table === "listing_photos") return { data: [photo(L1, 2, 1, "Shared kitchen"), photo(L1, 1, 0)] };
    if (c.table === "documents" || c.table === "state_transitions") return { data: [] };
    return undefined;
  };

  it("reads the photos after the listing is found to be the owner's, cover first, for a draft too", async () => {
    const fake = signIn("owner", ownerReply(BIZ));
    const page = await OwnerListing({ params: Promise.resolve({ id: L1 }) });
    const panel = found(page, "PhotosPanel");
    expect(panel).toHaveLength(1);
    expect(panel[0].listingId).toBe(L1);
    expect(panel[0].photos).toEqual([
      { id: pid(1), url: `${PROJECT}/storage/v1/object/public/listing-photos/${L1}/${pid(1)}.webp`, caption: null },
      { id: pid(2), url: `${PROJECT}/storage/v1/object/public/listing-photos/${L1}/${pid(2)}.webp`, caption: "Shared kitchen" },
    ]);
    const reads = photoReads(fake);
    expect(reads).toHaveLength(1);
    expect(reads[0].filters[0]).toBe(`eq:"listing_id","${L1}"`);
    expect(fake.calls.findIndex((c) => c.table === "listings")).toBeLessThan(fake.calls.indexOf(reads[0]));
  });

  it("never reads photos of another owner's listing", async () => {
    const fake = signIn("owner", ownerReply(OTHER_BIZ));
    await expect(OwnerListing({ params: Promise.resolve({ id: L1 }) })).rejects.toThrow();
    expect(photoReads(fake)).toEqual([]);
  });

  it("keeps the page working when the photos cannot be read", async () => {
    signIn("owner", (c) => (c.table === "listing_photos" ? { error: { message: "boom", code: "XX000" } } : ownerReply(BIZ)(c)));
    const page = await OwnerListing({ params: Promise.resolve({ id: L1 }) });
    expect(found(page, "PhotosPanel")).toEqual([]);
    expect(found(page, "ErrorNotice").map((p) => p.message)).toContain("We could not load the photos just now. Please try again.");
    expect(found(page, "RoomsBoard").length + found(page, "EmptyState").length).toBeGreaterThan(0);
  });
});

describe("system listings page photos", () => {
  it("shows each listing's photo count and cover from ONE query, with a public link for published ones", async () => {
    const fake = signIn("system_admin", (c) => {
      if (c.table === "listings") return { data: [listing(L1, "Riverside Hall", "published"), listing(L2, "Kabulonga Rooms", "draft"), listing(L3, "Chalala Court", "published")] };
      if (c.table === "listing_photos") return { data: [photo(L1, 1, 0, "Front"), photo(L1, 2, 1), photo(L2, 3, 0)] };
      if (c.table === "state_transitions") return { data: [] };
      return undefined;
    });
    const page = await SystemListings();
    const reads = photoReads(fake);
    expect(reads).toHaveLength(1);
    expect(reads[0].filters[0]).toBe(`in:"listing_id",${JSON.stringify([L1, L2, L3])}`);
    expect(reads[0].columns).not.toContain("created_by");
    const rows = found(page, "ListingsBoard")[0].rows as { id: string; photoCount: number; coverUrl: string | null; publicHref: string | null }[];
    expect(rows.map((r) => [r.id, r.photoCount, r.coverUrl?.endsWith(`${pid(1)}.webp`) ?? null, r.publicHref])).toEqual([
      [L1, 2, true, `/listings/${L1}`],
      [L2, 1, false, null],
      [L3, 0, null, `/listings/${L3}`],
    ]);
  });
});
