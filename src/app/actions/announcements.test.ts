import { beforeEach, describe, expect, it, vi } from "vitest";
import { USER_ID, fakeSupabase, formOf, redirectTarget, type Call } from "@/test/fake-supabase";
import type { Role } from "@/lib/auth/roles";
import { announcementMessage } from "@/lib/announcements/audience";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import { publishAgainAction, sendAnnouncementAction } from "./announcements";

const ANN = "22222222-2222-4222-8222-222222222222";
const MINE = "77777777-7777-4777-8777-777777777777";
const NOT_MINE = "76767676-7676-4767-8767-767676767676";
const BIZ = "88888888-8888-4888-8888-888888888888";
const INST = "44444444-4444-4444-8444-444444444444";
const OTHER_INST = "45454545-4545-4545-8545-454545454545";

type Setup = { publishError?: unknown; recipients?: number; insertError?: unknown; existing?: { sent_at: string | null } | null };

function signIn(role: Role | null, s: Setup = {}, profile: Record<string, unknown> = {}) {
  const fake = fakeSupabase(
    role,
    (c: Call) => {
      if (c.table === "partners") return { data: [{ id: BIZ }] };
      if (c.table === "listing_distances") return { data: [] };
      if (c.table === "listings") return { data: [{ id: MINE, name: "Olympia Park Rooms" }] };
      if (c.table === "institutions") return { data: c.filters.some((f) => f.startsWith(`eq:"id"`)) ? { id: INST, code: "UNZA", name: "University of Zambia" } : [{ id: INST, code: "UNZA", name: "University of Zambia" }] };
      if (c.table === "announcements" && c.op === "insert") return s.insertError ? { error: s.insertError } : { data: { id: ANN } };
      if (c.table === "announcements") return { data: s.existing === null ? null : { id: ANN, sent_at: s.existing?.sent_at ?? null } };
      if (c.rpc === "publish_announcement") return s.publishError ? { error: s.publishError } : { data: s.recipients ?? 3 };
      return undefined;
    },
    profile,
  );
  current.client = fake.client;
  return fake;
}

const idle = { status: "idle" as const };
const GOOD = { title: "Water off on Friday", body: "The water will be off from 08:00 to 12:00 on Friday." };
const send = (fields: Record<string, string>) => sendAnnouncementAction(idle, formOf({ ...GOOD, ...fields })).catch((e: unknown) => e) as Promise<{ status: string; code?: string; message?: string; errorRef?: string; fieldErrors?: Record<string, string> }>;
const insert = (fake: ReturnType<typeof signIn>) => fake.calls.find((c) => c.table === "announcements" && c.op === "insert");
const published = (fake: ReturnType<typeof signIn>) => fake.calls.some((c) => c.rpc === "publish_announcement");

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("announcement actions refuse other roles", () => {
  it.each<Role>(["student", "technician"])("refuses a %s before any data is read", async (role) => {
    for (const run of [() => send({ audience: "listing", listing_id: MINE }), () => publishAgainAction(idle, formOf({ announcement_id: ANN }))]) {
      const fake = signIn(role);
      expect(redirectTarget(await run().catch((e: unknown) => e))).toBe("/no-access");
      expect(fake.dataCalls()).toEqual([]);
    }
  });

  it("sends a signed-out visitor to sign in before any data is read", async () => {
    const fake = signIn(null);
    expect(redirectTarget(await send({ audience: "listing", listing_id: MINE }))).toMatch(/^\/sign-in/);
    expect(fake.dataCalls()).toEqual([]);
  });
});

describe("sendAnnouncementAction", () => {
  it("lets an owner send to tenants of their own property: insert, then publish", async () => {
    const fake = signIn("owner", { recipients: 4 });
    expect(await send({ audience: "listing", listing_id: MINE })).toEqual({ status: "success", message: "Sent to 4 people." });
    const row = insert(fake)?.payload as Record<string, unknown>;
    expect(row).toEqual({ author_id: USER_ID, ...GOOD, audience: "listing", audience_institution_id: null, audience_listing_id: MINE, audience_role: null });
    expect(row).not.toHaveProperty("sent_at");
    expect(row).not.toHaveProperty("recipient_count");
    expect(fake.calls.find((c) => c.rpc)?.payload).toEqual({ p_id: ANN });
  });

  it("refuses an owner's property they do not own, without inserting", async () => {
    const fake = signIn("owner");
    expect((await send({ audience: "listing", listing_id: NOT_MINE })).code).toBe("NOT_ALLOWED");
    expect(insert(fake)).toBeUndefined();
  });

  it.each(["all", "institution", "role", "users"])("refuses an owner's %s audience before reading anything", async (audience) => {
    const fake = signIn("owner");
    const out = await send({ audience, institution_id: INST, role: "student", listing_id: MINE });
    expect(out.fieldErrors?.audience).toBe("Choose who should receive it.");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("lets a university administrator send to their own institution, not another", async () => {
    let fake = signIn("university_admin", {}, { institution_id: INST });
    expect((await send({ audience: "institution", institution_id: INST })).status).toBe("success");
    expect((insert(fake)?.payload as Record<string, unknown>).audience_institution_id).toBe(INST);
    fake = signIn("university_admin", {}, { institution_id: INST });
    expect((await send({ audience: "institution", institution_id: OTHER_INST })).code).toBe("NOT_ALLOWED");
    expect(insert(fake)).toBeUndefined();
  });

  it("lets a university administrator target students, but not owners", async () => {
    const fake = signIn("university_admin", {}, { institution_id: INST });
    expect((await send({ audience: "role", role: "student" })).status).toBe("success");
    expect((await send({ audience: "role", role: "owner" })).fieldErrors?.role).toBe("Choose the role.");
    expect(fake.calls.filter((c) => c.op === "insert")).toHaveLength(1);
  });

  it("lets a system administrator send to everyone", async () => {
    const fake = signIn("system_admin");
    expect((await send({ audience: "all" })).status).toBe("success");
    expect((insert(fake)?.payload as Record<string, unknown>).audience).toBe("all");
  });

  it("keeps the row as Not sent when the publish fails", async () => {
    const fake = signIn("owner", { publishError: { message: "connection reset" } });
    const out = await send({ audience: "listing", listing_id: MINE });
    expect(out.code).toBe("SEND_FAILED");
    expect(out.message).toBe(announcementMessage("SEND_FAILED"));
    expect(out.errorRef).toMatch(/^REF-/);
    expect(insert(fake)).toBeDefined();
  });

  it("does not publish when the insert fails", async () => {
    const fake = signIn("owner", { insertError: { code: "42501", message: "new row violates row-level security policy" } });
    expect((await send({ audience: "listing", listing_id: MINE })).code).toBe("42501");
    expect(published(fake)).toBe(false);
  });
});

describe("publishAgainAction", () => {
  it("sends the person's own unsent announcement", async () => {
    const fake = signIn("owner", { recipients: 1 });
    expect(await publishAgainAction(idle, formOf({ announcement_id: ANN }))).toEqual({ status: "success", message: "Sent to 1 person." });
    expect(fake.calls.find((c) => c.table === "announcements")?.filters).toContain(`eq:"author_id","${USER_ID}"`);
  });

  it("refuses an announcement already sent, or not the person's own", async () => {
    let fake = signIn("owner", { existing: { sent_at: "2026-12-01T10:00:00Z" } });
    expect((await publishAgainAction(idle, formOf({ announcement_id: ANN }))).code).toBe("ALREADY_SENT");
    expect(published(fake)).toBe(false);
    fake = signIn("owner", { existing: null });
    expect((await publishAgainAction(idle, formOf({ announcement_id: ANN }))).code).toBe("ANNOUNCEMENT_NOT_FOUND");
    expect(published(fake)).toBe(false);
  });

  it("maps ALREADY_SENT from the database", async () => {
    signIn("owner", { publishError: { code: "P0001", message: "ALREADY_SENT" } });
    expect((await publishAgainAction(idle, formOf({ announcement_id: ANN }))).message).toBe("This announcement has already been sent.");
  });
});
