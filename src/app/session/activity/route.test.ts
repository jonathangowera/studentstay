/**
 * The activity route: signed-in check first, no data in the answer, signed-out and cross-site callers refused.
 * The cookie itself is rewritten by the proxy (see src/proxy.test.ts).
 */
import { describe, expect, it, vi } from "vitest";
import { fakeSupabase } from "@/test/fake-supabase";
import type { Role } from "@/lib/auth/roles";

vi.mock("server-only", () => ({}));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import * as route from "./route";

const { POST } = route;

const URL_ = "https://studentstay.example/session/activity";
const post = (headers: Record<string, string> = {}) => new Request(URL_, { method: "POST", headers });

function as(role: Role | null) {
  const fake = fakeSupabase(role);
  current.client = fake.client;
  return fake;
}

describe("POST /session/activity", () => {
  it.each(["student", "owner", "admin", "technician", "system_admin"] as Role[])("answers 204 with no body for a signed-in %s", async (role) => {
    const fake = as(role);
    const res = await POST(post({ origin: "https://studentstay.example" }));
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(fake.calls).toEqual([]);
  });

  it("refuses a signed-out caller with 401", async () => {
    as(null);
    const res = await POST(post());
    expect(res.status).toBe(401);
    expect(await res.text()).toBe("");
  });

  it("refuses a call from another site", async () => {
    as("student");
    expect((await POST(post({ origin: "https://evil.example" }))).status).toBe(403);
  });

  it("has no GET handler, so a link or image cannot call it", () => {
    expect(Object.keys(route)).toEqual(["POST"]);
  });
});
