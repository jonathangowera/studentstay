/**
 * What the rule pages offer, called directly with a fake Supabase client: the new-version form is filled from the
 * active version (or the one being copied), and only a draft gets the edit form.
 */
import { isValidElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, type Call } from "@/test/fake-supabase";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import NewRuleVersion from "./new/page";
import RuleVersionPage from "./[id]/page";

const INST = "44444444-4444-4444-8444-444444444444";
const ACTIVE = "11111111-1111-4111-8111-111111111111";
const DRAFT = "22222222-2222-4222-8222-222222222222";
const USED = "33333333-3333-4333-8333-333333333333";
const rule = (id: string, version: number, active: boolean, w: number[]) => ({
  id,
  name: `Rules v${version}`,
  version,
  active,
  created_at: "2026-11-01T08:00:00Z",
  hard_constraints: { budget_ceiling: version !== 3 },
  w_room_type: w[0],
  w_budget: w[1],
  w_distance: w[2],
  w_facilities: w[3],
  w_availability: w[4],
});
const RULES = [rule(USED, 3, false, [10, 10, 60, 10, 10]), rule(DRAFT, 2, false, [20, 20, 20, 20, 20]), rule(ACTIVE, 1, true, [30, 25, 20, 15, 10])];
const RUNS: Record<string, number> = { [ACTIVE]: 4, [DRAFT]: 0, [USED]: 1 };

function found(node: ReactNode, name: string): Record<string, unknown>[] {
  if (Array.isArray(node)) return node.flatMap((n) => found(n, name));
  if (!isValidElement(node)) return [];
  const props = node.props as Record<string, unknown>;
  const here = typeof node.type === "function" && node.type.name === name ? [props] : [];
  return [...here, ...found(props.children as ReactNode, name)];
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const fake = fakeSupabase(
    "university_admin",
    (c: Call) => {
      if (c.table === "allocation_runs") return { count: RUNS[c.filters[0].split(",")[1].replace(/"/g, "")] ?? 0 };
      if (c.table === "allocation_rules") {
        const id = c.filters.find((f) => f.startsWith(`eq:"id"`));
        return { data: id ? (RULES.find((r) => id.includes(r.id)) ?? null) : RULES };
      }
      return undefined;
    },
    { institution_id: INST },
  );
  current.client = fake.client;
});

const sp = (v: Record<string, string> = {}) => Promise.resolve(v);

describe("/admin/rules/new", () => {
  it("starts from the active version", async () => {
    const [form] = found(await NewRuleVersion({ searchParams: sp() }), "RuleForm");
    expect(form.mode).toBe("create");
    expect(form.initial).toMatchObject({ name: "Rules v1", weights: { w_room_type: 30, w_budget: 25, w_distance: 20, w_facilities: 15, w_availability: 10 } });
  });

  it("copies the version named in ?from", async () => {
    const [form] = found(await NewRuleVersion({ searchParams: sp({ from: USED }) }), "RuleForm");
    expect(form.initial).toMatchObject({ name: "Rules v3", weights: { w_distance: 60 }, hard: { budget_ceiling: false, room_type: true } });
  });
});

describe("/admin/rules/[id]", () => {
  const page = (id: string) => RuleVersionPage({ params: Promise.resolve({ id }), searchParams: sp() });

  it("gives a draft the edit form and Activate", async () => {
    const tree = await page(DRAFT);
    expect(found(tree, "RuleForm")[0]).toMatchObject({ mode: "edit", ruleId: DRAFT });
    expect(found(tree, "ActivateRule")[0]).toMatchObject({ ruleId: DRAFT, activeVersion: 1 });
  });

  it("shows a used version read only, with Activate", async () => {
    const tree = await page(USED);
    expect(found(tree, "RuleForm")).toEqual([]);
    expect(found(tree, "RuleDetails")).toHaveLength(1);
    expect(found(tree, "ActivateRule")).toHaveLength(1);
  });

  it("shows the active version read only, with no Activate", async () => {
    const tree = await page(ACTIVE);
    expect(found(tree, "RuleForm")).toEqual([]);
    expect(found(tree, "ActivateRule")).toEqual([]);
  });
});
