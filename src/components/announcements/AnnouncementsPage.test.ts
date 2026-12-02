/**
 * What each role is offered on its announcements page. The server part is called directly with a fake Supabase
 * client and the props given to the client view are checked, so no browser is needed.
 */
import { isValidElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { USER_ID, fakeSupabase, type Call } from "@/test/fake-supabase";
import type { Role } from "@/lib/auth/roles";
import type { Session } from "@/server/session";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import { AnnouncementsPage } from "./AnnouncementsPage";

const INST = "44444444-4444-4444-8444-444444444444";
const MINE = "77777777-7777-4777-8777-777777777777";

function propsOf(node: ReactNode, name: string): Record<string, unknown> | null {
  if (Array.isArray(node)) {
    for (const n of node) {
      const p = propsOf(n, name);
      if (p) return p;
    }
    return null;
  }
  if (!isValidElement(node)) return null;
  const props = node.props as Record<string, unknown>;
  if (typeof node.type === "function" && node.type.name === name) return props;
  return propsOf(props.children as ReactNode, name);
}

async function offered(role: Role, institutionId: string | null = null) {
  const fake = fakeSupabase(role, (c: Call) => {
    if (c.table === "partners") return { data: [{ id: "biz" }] };
    if (c.table === "listing_distances") return { data: [] };
    if (c.table === "listings") return { data: [{ id: MINE, name: "Olympia Park Rooms" }] };
    if (c.table === "institutions") return { data: c.filters.some((f) => f.startsWith(`eq:"id"`)) ? { id: INST, code: "UNZA", name: "University of Zambia" } : [{ id: INST, code: "UNZA", name: "University of Zambia" }] };
    if (c.table === "announcements") return { data: [] };
    return undefined;
  });
  current.client = fake.client;
  const session = { userId: USER_ID, email: null, role, profile: { institution_id: institutionId } } as unknown as Session;
  const tree = await AnnouncementsPage({ session, intro: "x" });
  return { props: propsOf(tree, "AnnouncementsView"), fake };
}

describe("AnnouncementsPage", () => {
  it("offers an owner only the tenants of their own properties", async () => {
    const { props, fake } = await offered("owner");
    expect(props?.audiences).toEqual(["listing"]);
    expect(props?.roles).toEqual([]);
    expect(props?.institutions).toEqual([]);
    expect(fake.calls.find((c) => c.table === "announcements")?.filters).toContain(`eq:"author_id","${USER_ID}"`);
  });

  it("offers a university administrator their own institution, students or administrators, and their listings", async () => {
    const { props } = await offered("university_admin", INST);
    expect(props?.audiences).toEqual(["institution", "role", "listing"]);
    expect(props?.roles).toEqual(["student", "university_admin"]);
    expect((props?.institutions as { id: string }[]).map((i) => i.id)).toEqual([INST]);
  });

  it("offers a system administrator everyone, and never the users audience", async () => {
    const { props } = await offered("system_admin");
    expect(props?.audiences).toEqual(["all", "institution", "role", "listing"]);
    for (const r of ["owner", "university_admin", "system_admin"] as Role[]) {
      expect(((await offered(r, INST)).props?.audiences as string[]) ?? []).not.toContain("users");
    }
  });

  it("reads only the person's own announcements, even for a system administrator", async () => {
    const { fake } = await offered("system_admin");
    expect(fake.calls.find((c) => c.table === "announcements")?.filters).toContain(`eq:"author_id","${USER_ID}"`);
  });
});
