import { describe, expect, it, vi } from "vitest";
import { fakeSupabase, type Call } from "@/test/fake-supabase";

vi.mock("server-only", () => ({}));

import { ruleState, ruleVersion, ruleVersions } from "./rules";

const INST = "44444444-4444-4444-8444-444444444444";
const R1 = "11111111-1111-4111-8111-111111111111";
const R2 = "22222222-2222-4222-8222-222222222222";
const R3 = "33333333-3333-4333-8333-333333333333";
const rule = (id: string, version: number, active: boolean) => ({
  id,
  name: `Rules v${version}`,
  version,
  active,
  created_at: "2026-11-01T08:00:00Z",
  hard_constraints: {},
  w_room_type: 30,
  w_budget: 25,
  w_distance: 20,
  w_facilities: 15,
  w_availability: 10,
});
const RUNS: Record<string, number> = { [R1]: 4, [R2]: 0, [R3]: 2 };

function client() {
  return fakeSupabase("university_admin", (c: Call) => {
    if (c.table === "allocation_rules") {
      const byId = c.filters.find((f) => f.startsWith(`eq:"id"`));
      const all = [rule(R3, 3, false), rule(R2, 2, false), rule(R1, 1, true)];
      return { data: byId ? (all.find((r) => byId.includes(r.id)) ?? null) : all };
    }
    if (c.table === "allocation_runs") {
      const id = c.filters[0].split(",")[1].replace(/"/g, "");
      return { count: RUNS[id] };
    }
    return undefined;
  });
}

describe("ruleState", () => {
  it("is active, used or draft", () => {
    expect(ruleState(true, 0)).toBe("active");
    expect(ruleState(true, 9)).toBe("active");
    expect(ruleState(false, 1)).toBe("used");
    expect(ruleState(false, 0)).toBe("draft");
  });
});

describe("ruleVersions", () => {
  it("returns every version with its state and run count, for the institution only", async () => {
    const fake = client();
    const out = await ruleVersions(fake.client as never, INST);
    expect(out.map((r) => [r.version, r.state, r.runs])).toEqual([
      [3, "used", 2],
      [2, "draft", 0],
      [1, "active", 4],
    ]);
    const read = fake.calls.find((c) => c.table === "allocation_rules");
    expect(read?.filters).toContain(`eq:"institution_id","${INST}"`);
    expect(read?.columns).not.toContain("*");
    const counts = fake.calls.filter((c) => c.table === "allocation_runs");
    expect(counts).toHaveLength(3);
    for (const c of counts) expect(c.columns).toBe("id");
  });

  it("reads one version only inside the institution", async () => {
    const fake = client();
    const r = await ruleVersion(fake.client as never, INST, R2);
    expect(r?.state).toBe("draft");
    expect(fake.calls[0].filters).toEqual([`eq:"id","${R2}"`, `eq:"institution_id","${INST}"`, "maybeSingle:"]);
  });
});
