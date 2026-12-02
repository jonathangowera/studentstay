/**
 * /owner/listings/[id]: the moderator's note. The page is called directly with a fake Supabase client and its
 * element tree is searched for text, so no browser or Next server is needed.
 */
import { isValidElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { USER_ID, fakeSupabase, redirectTarget, type Call } from "@/test/fake-supabase";
import { ROLES, type Role } from "@/lib/auth/roles";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import OwnerListing from "./page";

const MINE = "77777777-7777-4777-8777-777777777777";
const PARTNER = "88888888-8888-4888-8888-888888888888";
const OTHER_PARTNER = "89898989-8989-4989-8989-898989898989";
const NOTE = "Photos do not match the rooms. Upload current photos.";

type Setup = { moderation?: string; partnerId?: string; note?: unknown; noteError?: unknown; rooms?: number; listingMoves?: string[][] };

function signIn(role: Role | null, s: Setup = {}) {
  const fake = fakeSupabase(role, (c: Call) => {
    if (c.table === "partners") return { data: [{ id: PARTNER, business_name: "Demo Lettings" }] };
    if (c.table === "listings")
      return {
        data: {
          id: MINE,
          partner_id: s.partnerId ?? PARTNER,
          name: "Olympia Park Rooms",
          type: "private_rental",
          area: "Olympia",
          rent_unit: "month",
          moderation: s.moderation ?? "suspended",
          verification: "verified",
          last_updated_at: "2026-11-30T08:00:00Z",
          rooms: Array.from({ length: s.rooms ?? 0 }, (_, i) => ({ id: `r${i}`, room_number: String(i + 1), room_type: "single", price_zmw: 1350, wing: null, floor: null, beds: [] })),
        },
      };
    if (c.table === "state_transitions" && c.filters.includes(`eq:"machine","listing"`))
      return { data: (s.listingMoves ?? [["draft", "awaiting_moderation"]]).map(([from_state, to_state]) => ({ machine: "listing", from_state, to_state })) };
    if (c.table === "state_transitions") return { data: [] };
    if (c.rpc === "owner_moderation_note") return s.noteError ? { error: s.noteError } : { data: "note" in s ? s.note : NOTE };
    return undefined;
  });
  current.client = fake.client;
  return fake;
}

const props = { params: Promise.resolve({ id: MINE }), searchParams: Promise.resolve({}) };
const render = () => (OwnerListing as unknown as (p: typeof props) => Promise<ReactNode>)(props);
const noteCall = (fake: ReturnType<typeof signIn>) => fake.calls.find((c) => c.rpc === "owner_moderation_note");

/** All text in an element tree, without rendering components (their children and string props are read as given). */
function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(" ");
  if (isValidElement(node)) {
    const p = node.props as Record<string, unknown>;
    const strings = ["title", "message"].map((k) => (typeof p[k] === "string" ? (p[k] as string) : "")).join(" ");
    return `${strings} ${textOf(p.children as ReactNode)}`;
  }
  return "";
}

/** notFound() throws an error whose digest ends in 404. */
const isNotFound = (err: unknown) => String((err as { digest?: unknown })?.digest ?? "").endsWith(";404");

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe("/owner/listings/[id] moderation note", () => {
  it.each(ROLES.filter((r) => r !== "owner"))("refuses a %s before any data is read", async (role) => {
    const fake = signIn(role);
    expect(redirectTarget(await render().catch((e) => e))).toBe("/no-access");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("sends a signed-out visitor to sign in before any data is read", async () => {
    const fake = signIn(null);
    expect(redirectTarget(await render().catch((e) => e))).toMatch(/^\/sign-in\?next=/);
    expect(fake.dataCalls()).toEqual([]);
  });

  it.each([
    ["suspended", "Suspended"],
    ["requires_review", "Requires review"],
  ])("shows the note when the listing is %s", async (moderation, label) => {
    const fake = signIn("owner", { moderation });
    const text = textOf(await render());
    expect(text).toContain(`Note from the moderator (${label})`);
    expect(text).toContain(NOTE);
    // The owner's own session, with only the listing id.
    expect(noteCall(fake)?.payload).toEqual({ p_listing: MINE });
    // It is asked for after the owner's listing was found.
    const order = fake.dataCalls().map((c) => c.rpc ?? c.table);
    expect(order.indexOf("listings")).toBeLessThan(order.indexOf("owner_moderation_note"));
  });

  it.each(["published", "draft", "awaiting_moderation"])("does not ask for a note when the listing is %s", async (moderation) => {
    const fake = signIn("owner", { moderation });
    const text = textOf(await render());
    expect(text).not.toContain("Note from the moderator");
    expect(noteCall(fake)).toBeUndefined();
  });

  it("says so when there is no note", async () => {
    signIn("owner", { note: null });
    expect(textOf(await render())).toContain("The moderator did not add a note.");
  });

  it("keeps the page working when the note cannot be loaded", async () => {
    signIn("owner", { noteError: { message: "permission denied for function owner_moderation_note", code: "42501" } });
    const text = textOf(await render());
    expect(text).toContain("Olympia Park Rooms");
    expect(text).toContain("We could not load the moderator's note just now.");
    expect(text).not.toContain(NOTE);
  });

  it("still returns not found for another owner's listing, and never asks for its note", async () => {
    const fake = signIn("owner", { partnerId: OTHER_PARTNER, moderation: "suspended" });
    const err = await render().catch((e) => e);
    expect(isNotFound(err)).toBe(true);
    expect(noteCall(fake)).toBeUndefined();
  });

  it("reads the owner's own businesses", async () => {
    const fake = signIn("owner");
    await render();
    const partners = fake.calls.find((c) => c.table === "partners");
    expect(partners?.filters).toContain(`eq:"owner_id","${USER_ID}"`);
  });
});

/** The names of every component in an element tree (components are not rendered, so client components show by name). */
function componentsIn(node: ReactNode, out: string[] = []): string[] {
  if (Array.isArray(node)) node.forEach((n) => componentsIn(n, out));
  else if (isValidElement(node)) {
    if (typeof node.type === "function") out.push(node.type.name);
    componentsIn((node.props as { children?: ReactNode }).children, out);
  }
  return out;
}

describe("/owner/listings/[id] Submit for review", () => {
  it("is offered for a draft with at least one room", async () => {
    signIn("owner", { moderation: "draft", rooms: 1 });
    expect(componentsIn(await render())).toContain("SubmitForReview");
  });

  it("is not offered for a draft with no rooms, and says to add one", async () => {
    signIn("owner", { moderation: "draft", rooms: 0 });
    const tree = await render();
    expect(componentsIn(tree)).not.toContain("SubmitForReview");
    expect(textOf(tree)).toContain("Add at least one room below, then submit the property for review.");
  });

  it("is not offered when state_transitions does not allow the move", async () => {
    signIn("owner", { moderation: "draft", rooms: 2, listingMoves: [] });
    expect(componentsIn(await render())).not.toContain("SubmitForReview");
  });

  it.each(["awaiting_moderation", "published", "suspended"])("is not offered when the listing is %s", async (moderation) => {
    signIn("owner", { moderation, rooms: 2 });
    expect(componentsIn(await render())).not.toContain("SubmitForReview");
  });

  it("explains the wait once the listing is awaiting moderation", async () => {
    signIn("owner", { moderation: "awaiting_moderation", rooms: 2 });
    expect(textOf(await render())).toContain("It appears to students when it is published.");
  });

  it("offers Add a room and Edit details on the owner's own listing", async () => {
    signIn("owner", { moderation: "published", rooms: 1 });
    const names = componentsIn(await render());
    expect(names).toContain("AddRoomForm");
    expect(names).toContain("EditDetailsForm");
  });
});

describe("/owner/listings/[id] Owner documents", () => {
  it("reads the owner's own documents after the listing was found, and offers both owner kinds", async () => {
    const fake = signIn("owner", { moderation: "published", rooms: 1 });
    const tree = await render();
    const docs = fake.calls.find((c) => c.table === "documents");
    expect(docs?.filters).toEqual([`eq:"listing_id","${MINE}"`, `eq:"uploader_id","${USER_ID}"`, `order:"created_at",{"ascending":false}`]);
    const order = fake.dataCalls().map((c) => c.table ?? c.rpc);
    expect(order.indexOf("listings")).toBeLessThan(order.indexOf("documents"));
    expect(componentsIn(tree)).toContain("DocumentsPanel");
  });

  it("never reads documents for another owner's listing", async () => {
    const fake = signIn("owner", { partnerId: OTHER_PARTNER });
    expect(isNotFound(await render().catch((e) => e))).toBe(true);
    expect(fake.calls.some((c) => c.table === "documents")).toBe(false);
  });
});
