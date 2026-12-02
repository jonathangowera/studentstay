import { describe, expect, it } from "vitest";
import { ROLES } from "@/lib/auth/roles";
import { announcementMessage, audienceLabel, audienceOptions, parseAnnouncement, recipientText, roleOptions } from "./audience";
import { csvCell, csvFileName, reportCsv, toCsv } from "@/lib/reports/csv";
import { median, parsePeriod, periodStart } from "@/lib/reports/period";

const ID = "44444444-4444-4444-8444-444444444444";
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const GOOD = { title: "Water off on Friday", body: "The water will be off from 08:00 to 12:00 on Friday." };

describe("audienceOptions", () => {
  it("matches the database rules and never offers the users audience", () => {
    expect(audienceOptions("system_admin")).toEqual(["all", "institution", "role", "listing"]);
    expect(audienceOptions("university_admin")).toEqual(["institution", "role", "listing"]);
    expect(audienceOptions("owner")).toEqual(["listing"]);
    expect(audienceOptions("student")).toEqual([]);
    expect(audienceOptions("technician")).toEqual([]);
    for (const r of ROLES) expect(audienceOptions(r)).not.toContain("users");
    for (const r of ROLES) if (r !== "system_admin") expect(audienceOptions(r)).not.toContain("all");
  });

  it("offers administrators only students and administrators as roles", () => {
    expect(roleOptions("university_admin")).toEqual(["student", "university_admin"]);
    expect(roleOptions("system_admin")).toHaveLength(5);
    expect(roleOptions("owner")).toEqual([]);
  });
});

describe("parseAnnouncement", () => {
  it("builds the insert columns without sent_at or recipient_count", () => {
    const r = parseAnnouncement(form({ ...GOOD, audience: "listing", listing_id: ID, sent_at: "2026-01-01", recipient_count: "99" }), "owner");
    expect(r).toEqual({
      ok: true,
      data: { ...GOOD, audience: "listing", audience_institution_id: null, audience_listing_id: ID, audience_role: null },
    });
  });

  it("refuses an owner's audience other than listing, and the users audience for anyone", () => {
    for (const audience of ["all", "institution", "role", "users"]) {
      const r = parseAnnouncement(form({ ...GOOD, audience, institution_id: ID, role: "student" }), "owner");
      expect(!r.ok && r.errors.audience).toBe("Choose who should receive it.");
    }
    expect(parseAnnouncement(form({ ...GOOD, audience: "users" }), "system_admin").ok).toBe(false);
    expect(parseAnnouncement(form({ ...GOOD, audience: "all" }), "university_admin").ok).toBe(false);
  });

  it("checks lengths and the chosen target", () => {
    const r = parseAnnouncement(form({ title: "Hi", body: "Too short", audience: "role", role: "owner" }), "university_admin");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.title).toBe("Use 3 to 120 characters.");
    expect(r.errors.body).toBe("Use 10 to 2,000 characters.");
    expect(r.errors.role).toBe("Choose the role.");
    expect(parseAnnouncement(form({ ...GOOD, audience: "institution" }), "system_admin").ok).toBe(false);
    expect(parseAnnouncement(form({ ...GOOD, audience: "listing", listing_id: "x" }), "owner").ok).toBe(false);
  });
});

describe("wording", () => {
  it("describes each audience", () => {
    expect(audienceLabel({ audience: "institution", institutionCode: "UNZA" })).toBe("Everyone at UNZA (students and staff)");
    expect(audienceLabel({ audience: "role", role: "student", senderInstitutionCode: "UNZA" })).toBe("All students at UNZA");
    expect(audienceLabel({ audience: "role", role: "technician" })).toBe("All technicians");
    expect(audienceLabel({ audience: "listing", listingName: "Riverside Hall" })).toBe("Tenants of Riverside Hall");
    expect(audienceLabel({ audience: "all" })).toBe("Everyone on StudentStay");
  });

  it("counts recipients", () => {
    expect(recipientText(null)).toBe("Not sent");
    expect(recipientText(0)).toBe("Sent, but nobody matched this audience");
    expect(recipientText(1)).toBe("Sent to 1 person");
    expect(recipientText(14)).toBe("Sent to 14 people");
  });

  it("maps the database codes", () => {
    expect(announcementMessage("ALREADY_SENT")).toBe("This announcement has already been sent.");
    expect(announcementMessage("NOT_ALLOWED")).toBe("You cannot send an announcement to that audience.");
    expect(announcementMessage("42501")).toBe("You cannot send an announcement to that audience.");
  });
});

describe("csv", () => {
  it("quotes text, doubles quotes and keeps commas and line breaks inside the cell", () => {
    expect(csvCell('Riverside "Hall", block A')).toBe('"Riverside ""Hall"", block A"');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
    expect(csvCell(1350.5)).toBe("1350.5");
    expect(csvCell(null)).toBe('""');
  });

  it("stops spreadsheet formulas", () => {
    for (const s of ["=HYPERLINK(\"x\")", "+1+1", "-2+3", "@SUM(A1)", "\tTAB"]) expect(csvCell(s).startsWith(`"'`)).toBe(true);
    expect(csvCell("Reserved")).toBe('"Reserved"');
  });

  it("builds rows and file names", () => {
    expect(toCsv([["a", 1], ["b", 2]])).toBe('"a",1\r\n"b",2\r\n');
    expect(csvFileName("owner", "2026-12-02")).toBe("studentstay-owner-report-2026-12-02.csv");
    expect(reportCsv([{ section: "Beds", label: "Available", value: 4 }], ["Period: All time"])).toBe(
      '"Section","Figure","Value"\r\n"Report","Period: All time",""\r\n"Beds","Available",4\r\n',
    );
  });
});

describe("periods and median", () => {
  it("starts the year on 1 January in Lusaka", () => {
    expect(periodStart("year", new Date("2026-12-02T10:00:00Z"))).toBe("2025-12-31T22:00:00.000Z");
    expect(periodStart("all")).toBeNull();
    expect(periodStart("last30", new Date("2026-12-31T00:00:00Z"))).toBe("2026-12-01T00:00:00.000Z");
    expect(parsePeriod("year")).toBe("year");
    expect(parsePeriod("nonsense")).toBe("all");
  });

  it("takes the median", () => {
    expect(median([])).toBeNull();
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});
