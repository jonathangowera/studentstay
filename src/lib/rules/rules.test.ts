import { describe, expect, it } from "vitest";
import { extractErrorCode, toFriendlyError } from "@/lib/errors";
import { CONSTRAINT_FIELDS, parseConstraints, parseRuleForm, ruleMessage } from "./form";
import { liveTotal, nextVersion, parseWeight, parseWeights, ruleSummary, totalHint, WEIGHT_KEYS } from "./weights";

const GOOD = { w_room_type: "30", w_budget: "25", w_distance: "20", w_facilities: "15", w_availability: "10" };

function form(values: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
}

describe("parseWeight", () => {
  it.each(["0", "7", "100", " 42 "])("accepts %j", (v) => expect(parseWeight(v).ok).toBe(true));
  it.each(["", "-1", "-0", "1.5", "10.0", "101", "1e2", "abc", "0x10", "+5", "1000"])("refuses %j", (v) => expect(parseWeight(v).ok).toBe(false));
});

describe("parseWeights", () => {
  const get = (v: Record<string, string>) => (k: string) => v[k];

  it("accepts five whole numbers that total 100", () => {
    const p = parseWeights(get(GOOD));
    expect(p).toEqual({ ok: true, data: { w_room_type: 30, w_budget: 25, w_distance: 20, w_facilities: 15, w_availability: 10 } });
  });

  it("refuses a total that is not 100 and says what to add or remove", () => {
    const low = parseWeights(get({ ...GOOD, w_availability: "0" }));
    expect(low.ok).toBe(false);
    if (!low.ok) expect(low.errors.total).toContain("Total: 90 of 100. Add 10.");
    const high = parseWeights(get({ ...GOOD, w_availability: "20" }));
    if (!high.ok) expect(high.errors.total).toContain("Total: 110 of 100. Remove 10.");
    expect(high.ok).toBe(false);
  });

  it("refuses negatives, decimals and values over 100, field by field", () => {
    const p = parseWeights(get({ w_room_type: "-10", w_budget: "50.5", w_distance: "120", w_facilities: "", w_availability: "10" }));
    expect(p.ok).toBe(false);
    if (!p.ok) expect(Object.keys(p.errors).sort()).toEqual(["w_budget", "w_distance", "w_facilities", "w_room_type"]);
  });

  it("refuses 100 made of a negative and a value over 100 never reaching the total check", () => {
    const p = parseWeights(get({ w_room_type: "-20", w_budget: "120", w_distance: "0", w_facilities: "0", w_availability: "0" }));
    expect(p.ok).toBe(false);
  });
});

describe("the running total", () => {
  it("shows the total and what to change", () => {
    expect(totalHint(100)).toBe("Total: 100 of 100.");
    expect(totalHint(85)).toBe("Total: 85 of 100. Add 15.");
    expect(totalHint(130)).toBe("Total: 130 of 100. Remove 30.");
  });

  it("is valid only when every weight is valid and the total is 100", () => {
    expect(liveTotal(GOOD)).toEqual({ total: 100, valid: true });
    expect(liveTotal({ ...GOOD, w_budget: "20" })).toEqual({ total: 95, valid: false });
    expect(liveTotal({ ...GOOD, w_budget: "25.0" }).valid).toBe(false);
    expect(liveTotal({}).total).toBe(0);
  });
});

describe("nextVersion", () => {
  it("is the highest version plus one", () => {
    expect(nextVersion([])).toBe(1);
    expect(nextVersion([1])).toBe(2);
    expect(nextVersion([3, 1, 7, 2])).toBe(8);
  });
});

describe("ruleSummary", () => {
  it("says how many of 100 points each part counts for", () => {
    const lines = ruleSummary({ w_room_type: 30, w_budget: 25, w_distance: 30, w_facilities: 15, w_availability: 0 });
    expect(lines).toContain("Distance to campus counts for 30 of 100 points.");
    expect(lines).toContain("Availability confidence does not count.");
    expect(lines).toHaveLength(5);
  });
});

describe("the form", () => {
  it("reads the name, weights and every switch", () => {
    const p = parseRuleForm(form({ name: "  UNZA   2027 rules ", ...GOOD, hc_bed_free: "on", hc_room_type: "on" }));
    expect(p.ok).toBe(true);
    if (p.ok) {
      expect(p.data.name).toBe("UNZA 2027 rules");
      expect(p.data.hard_constraints).toEqual({ institution_eligible: false, bed_free: true, gender_policy: false, room_type: true, budget_ceiling: false });
    }
  });

  it("refuses a short name and bad weights together", () => {
    const p = parseRuleForm(form({ name: "ab", ...GOOD, w_budget: "x" }));
    expect(p.ok).toBe(false);
    if (!p.ok) expect(Object.keys(p.errors).sort()).toEqual(["name", "w_budget"]);
  });

  it("writes all five switches", () => {
    expect(Object.keys(parseConstraints(() => undefined)).sort()).toEqual(["bed_free", "budget_ceiling", "gender_policy", "institution_eligible", "room_type"]);
    expect(CONSTRAINT_FIELDS.map((c) => c.key)).toEqual(["institution_eligible", "bed_free", "gender_policy", "room_type", "budget_ceiling"]);
    for (const c of CONSTRAINT_FIELDS) expect(c.title && c.text && c.offText).toBeTruthy();
  });

  it("never uses the words the project rules forbid", () => {
    const text = [...CONSTRAINT_FIELDS.flatMap((c) => [c.title, c.text, c.offText]), ...["RULE_LOCKED", "RULE_NOT_FOUND", "NOT_ALLOWED", "VERSION_TAKEN"].map(ruleMessage)].join(" ");
    expect(text).not.toMatch(/\b(safe|secure|legal|guaranteed|genuine)\b/i);
    expect(text).not.toContain("—");
  });

  it("has the weights in the database's order", () => {
    expect(WEIGHT_KEYS).toEqual(["w_room_type", "w_budget", "w_distance", "w_facilities", "w_availability"]);
  });
});

describe("error mapping", () => {
  it("maps the database's rule errors to friendly messages", () => {
    expect(extractErrorCode({ code: "P0001", message: "RULE_LOCKED" })).toBe("RULE_LOCKED");
    expect(extractErrorCode({ code: "P0001", message: "RULE_NOT_FOUND" })).toBe("RULE_NOT_FOUND");
    expect(extractErrorCode({ code: "42501", message: "NOT_ALLOWED" })).toBe("NOT_ALLOWED");
    expect(
      extractErrorCode({ code: "23505", message: 'duplicate key value violates unique constraint "allocation_rules_institution_id_version_key"' }),
    ).toBe("VERSION_TAKEN");
    expect(toFriendlyError({ message: "RULE_LOCKED" }).message).toMatch(/cannot be changed/);
    expect(ruleMessage("RULE_LOCKED")).toMatch(/Copy it to a new version/);
    expect(ruleMessage("23505")).toBe(ruleMessage("VERSION_TAKEN"));
    expect(ruleMessage("42501")).toBe(ruleMessage("NOT_ALLOWED"));
  });
});
