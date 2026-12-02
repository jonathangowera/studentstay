/**
 * Rule version actions, called directly with a fake Supabase client: requireRole first, the form checked before any
 * write, version numbers from the administrator's own institution, drafts only for edits, and activation through
 * activate_allocation_rule only.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, formOf, redirectTarget, USER_ID, type Call, type Reply } from "@/test/fake-supabase";
import { ROLES, type Role } from "@/lib/auth/roles";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import { activateRuleAction, createRuleAction, updateRuleAction, type RuleFormState } from "./rules";

const INST = "44444444-4444-4444-8444-444444444444";
const OTHER_INST = "55555555-5555-4555-8555-555555555555";
const DRAFT = "22222222-2222-4222-8222-222222222222";
const ACTIVE = "11111111-1111-4111-8111-111111111111";
const USED = "33333333-3333-4333-8333-333333333333";
const NEW_ID = "66666666-6666-4666-8666-666666666666";

const GOOD = { name: "UNZA 2027 rules", w_room_type: "30", w_budget: "25", w_distance: "20", w_facilities: "15", w_availability: "10", hc_bed_free: "on" };
const rule = (id: string, version: number, active: boolean) => ({
  id,
  name: `v${version}`,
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
const RULES = [rule(ACTIVE, 1, true), rule(DRAFT, 2, false), rule(USED, 3, false)];
const RUNS: Record<string, number> = { [ACTIVE]: 5, [DRAFT]: 0, [USED]: 1 };

function signIn(role: Role | null, overrides: (c: Call) => Reply | undefined = () => undefined, institutionId: string | null = INST) {
  const fake = fakeSupabase(
    role,
    (c: Call) => {
      const o = overrides(c);
      if (o) return o;
      if (c.rpc) return { data: null };
      if (c.table === "allocation_runs") return { count: RUNS[c.filters[0].split(",")[1].replace(/"/g, "")] ?? 0 };
      if (c.table === "allocation_rules" && c.op === "insert") return { data: { id: NEW_ID } };
      if (c.table === "allocation_rules" && c.op === "update") return { data: [{ id: DRAFT }] };
      if (c.table === "allocation_rules" && c.columns === "version") return { data: RULES.map((r) => ({ version: r.version })) };
      if (c.table === "allocation_rules") {
        const id = c.filters.find((f) => f.startsWith(`eq:"id"`));
        return { data: RULES.find((r) => id?.includes(r.id)) ?? null };
      }
      return undefined;
    },
    { institution_id: institutionId },
  );
  current.client = fake.client;
  return fake;
}

const idle: RuleFormState = { status: "idle" };
const writes = (calls: Call[]) => calls.filter((c) => c.op === "insert" || c.op === "update" || c.rpc);

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

const ACTIONS = [
  { name: "createRuleAction", run: () => createRuleAction(idle, formOf(GOOD)) },
  { name: "updateRuleAction", run: () => updateRuleAction(idle, formOf({ ...GOOD, rule_id: DRAFT })) },
  { name: "activateRuleAction", run: () => activateRuleAction(idle, formOf({ rule_id: DRAFT })) },
];

describe.each(ACTIONS)("$name", ({ run }) => {
  it.each(ROLES.filter((r) => r !== "university_admin"))("refuses a %s before reading any data", async (role) => {
    const fake = signIn(role);
    expect(redirectTarget(await run().catch((e) => e))).toBe("/no-access");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("sends a signed-out visitor to sign in before reading any data", async () => {
    const fake = signIn(null);
    expect(redirectTarget(await run().catch((e) => e))).toMatch(/^\/sign-in\?next=/);
    expect(fake.dataCalls()).toEqual([]);
  });

  it("refuses an administrator with no institution before reading", async () => {
    const fake = signIn("university_admin", undefined, null);
    const out = await run();
    expect(out.code).toBe("NO_INSTITUTION");
    expect(fake.dataCalls()).toEqual([]);
  });
});

describe("invalid weights are refused before any write", () => {
  const BAD = [
    ["a total that is not 100", { w_availability: "5" }],
    ["a negative weight", { w_room_type: "-10", w_budget: "65" }],
    ["a decimal weight", { w_room_type: "29.5", w_budget: "25.5" }],
    ["a weight over 100", { w_room_type: "130", w_budget: "0", w_distance: "0", w_facilities: "0", w_availability: "-30" }],
    ["a missing weight", { w_distance: "" }],
  ] as const;

  it.each(BAD)("create: %s", async (_label, change) => {
    const fake = signIn("university_admin");
    const out = await createRuleAction(idle, formOf({ ...GOOD, ...change }));
    expect(out.status).toBe("error");
    expect(out.fieldErrors).toBeTruthy();
    expect(fake.dataCalls()).toEqual([]);
  });

  it.each(BAD)("edit: %s", async (_label, change) => {
    const fake = signIn("university_admin");
    const out = await updateRuleAction(idle, formOf({ ...GOOD, ...change, rule_id: DRAFT }));
    expect(out.status).toBe("error");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("says what to add when the total is short", async () => {
    signIn("university_admin");
    const out = await createRuleAction(idle, formOf({ ...GOOD, w_availability: "0" }));
    expect(out.message).toContain("Total: 90 of 100. Add 10.");
  });
});

describe("createRuleAction", () => {
  it("creates the next version for the administrator's own institution, inactive", async () => {
    const fake = signIn("university_admin");
    const err = await createRuleAction(idle, formOf({ ...GOOD, institution_id: OTHER_INST, version: "1", active: "true" })).catch((e) => e);
    expect(redirectTarget(err)).toBe(`/admin/rules/${NEW_ID}?saved=1`);
    const read = fake.calls.find((c) => c.table === "allocation_rules" && c.columns === "version");
    expect(read?.filters).toEqual([`eq:"institution_id","${INST}"`]);
    const insert = fake.calls.find((c) => c.op === "insert");
    expect(insert?.payload).toEqual({
      institution_id: INST,
      version: 4,
      active: false,
      created_by: USER_ID,
      name: "UNZA 2027 rules",
      w_room_type: 30,
      w_budget: 25,
      w_distance: 20,
      w_facilities: 15,
      w_availability: 10,
      hard_constraints: { institution_eligible: false, bed_free: true, gender_policy: false, room_type: false, budget_ceiling: false },
    });
  });

  it("starts at version 1 when the institution has none", async () => {
    const fake = signIn("university_admin", (c) => (c.table === "allocation_rules" && c.columns === "version" ? { data: [] } : undefined));
    await createRuleAction(idle, formOf(GOOD)).catch(() => null);
    expect((fake.calls.find((c) => c.op === "insert")?.payload as { version: number }).version).toBe(1);
  });

  it("answers a version saved at the same moment with a friendly message", async () => {
    signIn("university_admin", (c) =>
      c.op === "insert" ? { error: { code: "23505", message: 'duplicate key value violates unique constraint "allocation_rules_institution_id_version_key"' } } : undefined,
    );
    const out = await createRuleAction(idle, formOf(GOOD));
    expect(out.code).toBe("VERSION_TAKEN");
    expect(out.message).toMatch(/same moment/);
    expect(out.errorRef).toMatch(/^REF-/);
    expect(out.values?.name).toBe(GOOD.name);
  });
});

describe("updateRuleAction", () => {
  it("updates only the editable columns of a draft, guarded on active = false", async () => {
    const fake = signIn("university_admin");
    const out = await updateRuleAction(idle, formOf({ ...GOOD, rule_id: DRAFT, version: "9", active: "true", institution_id: OTHER_INST }));
    expect(out.status).toBe("success");
    const update = fake.calls.find((c) => c.op === "update");
    expect(Object.keys(update?.payload as object).sort()).toEqual(["hard_constraints", "name", "w_availability", "w_budget", "w_distance", "w_facilities", "w_room_type"]);
    expect(update?.filters).toEqual([`eq:"id","${DRAFT}"`, `eq:"institution_id","${INST}"`, `eq:"active",false`]);
  });

  it.each([
    ["the active version", ACTIVE],
    ["a version used by a run", USED],
  ])("refuses %s without writing", async (_label, id) => {
    const fake = signIn("university_admin");
    const out = await updateRuleAction(idle, formOf({ ...GOOD, rule_id: id }));
    expect(out.code).toBe("RULE_LOCKED");
    expect(out.message).toMatch(/Copy it to a new version/);
    expect(writes(fake.calls)).toEqual([]);
  });

  it("maps the database's RULE_LOCKED when the draft was used in the meantime", async () => {
    signIn("university_admin", (c) => (c.op === "update" ? { error: { code: "P0001", message: "RULE_LOCKED" } } : undefined));
    const out = await updateRuleAction(idle, formOf({ ...GOOD, rule_id: DRAFT }));
    expect(out.code).toBe("RULE_LOCKED");
    expect(out.errorRef).toMatch(/^REF-/);
  });

  it("treats no updated row (activated in the meantime) as locked", async () => {
    signIn("university_admin", (c) => (c.op === "update" ? { data: [] } : undefined));
    expect((await updateRuleAction(idle, formOf({ ...GOOD, rule_id: DRAFT }))).code).toBe("RULE_LOCKED");
  });

  it("does not find another institution's version", async () => {
    const fake = signIn("university_admin", (c) => (c.table === "allocation_rules" && c.op === "select" ? { data: null } : undefined));
    expect((await updateRuleAction(idle, formOf({ ...GOOD, rule_id: DRAFT }))).code).toBe("RULE_NOT_FOUND");
    expect(writes(fake.calls)).toEqual([]);
  });

  it("refuses an id that is not a uuid before reading", async () => {
    const fake = signIn("university_admin");
    expect((await updateRuleAction(idle, formOf({ ...GOOD, rule_id: "1 or 1=1" }))).code).toBe("BAD_INPUT");
    expect(fake.dataCalls()).toEqual([]);
  });
});

describe("activateRuleAction", () => {
  it.each([
    ["a draft", DRAFT],
    ["an older version used by a run", USED],
  ])("activates %s through activate_allocation_rule only", async (_label, id) => {
    const fake = signIn("university_admin");
    const out = await activateRuleAction(idle, formOf({ rule_id: id }));
    expect(out.status).toBe("success");
    expect(writes(fake.calls)).toEqual([{ rpc: "activate_allocation_rule", op: "rpc", payload: { p_rule: id }, filters: [] }]);
    expect(fake.calls.some((c) => c.op === "update")).toBe(false);
  });

  it("does nothing for the version that is already active", async () => {
    const fake = signIn("university_admin");
    expect((await activateRuleAction(idle, formOf({ rule_id: ACTIVE }))).code).toBe("ALREADY_ACTIVE");
    expect(writes(fake.calls)).toEqual([]);
  });

  it.each([
    ["RULE_NOT_FOUND", { code: "P0001", message: "RULE_NOT_FOUND" }, /could not find/],
    ["NOT_ALLOWED", { code: "42501", message: "NOT_ALLOWED" }, /your own institution/],
  ])("maps %s from the function", async (code, error, text) => {
    signIn("university_admin", (c) => (c.rpc ? { error } : undefined));
    const out = await activateRuleAction(idle, formOf({ rule_id: DRAFT }));
    expect(out.code).toBe(code);
    expect(out.message).toMatch(text);
    expect(out.errorRef).toMatch(/^REF-/);
  });
});
