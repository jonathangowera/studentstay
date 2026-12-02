/**
 * /owner/listings/new: the page is called directly with a fake Supabase client and its element tree is searched,
 * so no browser or Next server is needed. Role refusals are also covered in src/app/role-pages.test.ts.
 */
import { isValidElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { USER_ID, fakeSupabase, redirectTarget } from "@/test/fake-supabase";
import { ROLES, type Role } from "@/lib/auth/roles";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import NewOwnerListing from "./page";

const BIZ = "88888888-8888-4888-8888-888888888888";
const BIZ2 = "89898989-8989-4989-8989-898989898989";

function signIn(role: Role | null, businesses: string[] = [BIZ], error?: unknown) {
  const fake = fakeSupabase(role, (c) => {
    if (c.table === "partners") return error ? { error } : { data: businesses.map((id, i) => ({ id, business_name: `Demo Lettings ${i + 1}` })) };
    return undefined;
  });
  current.client = fake.client;
  return fake;
}

const render = () => (NewOwnerListing as unknown as () => Promise<ReactNode>)();

/** The props given to the first element of a component with this name. */
function propsOf(node: ReactNode, name: string): Record<string, unknown> | null {
  if (Array.isArray(node)) {
    for (const n of node) {
      const found = propsOf(n, name);
      if (found) return found;
    }
    return null;
  }
  if (!isValidElement(node)) return null;
  const props = node.props as Record<string, unknown>;
  if (typeof node.type === "function" && node.type.name === name) return props;
  return propsOf(props.children as ReactNode, name);
}

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe("/owner/listings/new", () => {
  it.each(ROLES.filter((r) => r !== "owner"))("refuses a %s before any data is read", async (role) => {
    const fake = signIn(role);
    expect(redirectTarget(await render().catch((e) => e))).toBe("/no-access");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("sends a signed-out visitor to sign in, back to this page", async () => {
    const fake = signIn(null);
    expect(redirectTarget(await render().catch((e) => e))).toBe("/sign-in?next=%2Fowner%2Flistings%2Fnew");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("sends an owner with no business to set one up", async () => {
    signIn("owner", []);
    expect(redirectTarget(await render().catch((e) => e))).toBe("/owner/setup");
  });

  it("gives the form the owner's own businesses only", async () => {
    const fake = signIn("owner", [BIZ, BIZ2]);
    const props = propsOf(await render(), "NewListingForm");
    expect((props?.businesses as { id: string }[]).map((b) => b.id)).toEqual([BIZ, BIZ2]);
    expect(fake.calls.find((c) => c.table === "partners")?.filters).toContain(`eq:"owner_id","${USER_ID}"`);
  });

  it("shows an error with a reference, and no form, when the business cannot be loaded", async () => {
    signIn("owner", [], { message: "timeout", code: "57014" });
    const tree = await render();
    expect(propsOf(tree, "NewListingForm")).toBeNull();
    expect(String(propsOf(tree, "ErrorNotice")?.reference)).toMatch(/^REF-/);
  });
});
