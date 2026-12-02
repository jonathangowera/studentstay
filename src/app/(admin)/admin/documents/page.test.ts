/**
 * /admin/documents and /student/documents: what each page reads. Role refusals are in src/app/role-pages.test.ts.
 * The pages are called directly with a fake Supabase client.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { USER_ID, fakeSupabase, type Call } from "@/test/fake-supabase";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import AdminDocuments from "./page";
import StudentDocuments from "../../../(student)/student/documents/page";

const INST = "44444444-4444-4444-8444-444444444444";
type Page = (p: { searchParams: Promise<Record<string, string>> }) => Promise<unknown>;

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe("/admin/documents", () => {
  it("reads documents of the administrator's institution's applications, never storage", async () => {
    const fake = fakeSupabase("university_admin", (c: Call) => (c.table === "documents" ? { data: [] } : undefined), { institution_id: INST });
    current.client = fake.client;
    await (AdminDocuments as unknown as Page)({ searchParams: Promise.resolve({ decision: "pending" }) });
    expect(fake.calls.find((c) => c.table === "documents")?.filters).toContain(`eq:"applications.institution_id","${INST}"`);
    expect(fake.calls.some((c) => c.storage)).toBe(false);
  });

  it("reads nothing for an administrator with no institution", async () => {
    const fake = fakeSupabase("university_admin", () => undefined, { institution_id: null });
    current.client = fake.client;
    await (AdminDocuments as unknown as Page)({ searchParams: Promise.resolve({}) });
    expect(fake.dataCalls()).toEqual([]);
  });
});

describe("/student/documents", () => {
  it("reads only the student's own applications and uploads, and makes no links", async () => {
    const fake = fakeSupabase("student", (c: Call) => (c.table === "documents" || c.table === "applications" ? { data: [] } : undefined));
    current.client = fake.client;
    await (StudentDocuments as unknown as () => Promise<unknown>)();
    expect(fake.calls.find((c) => c.table === "documents")?.filters).toContain(`eq:"uploader_id","${USER_ID}"`);
    expect(fake.calls.find((c) => c.table === "applications")?.filters).toContain(`eq:"student_id","${USER_ID}"`);
    expect(fake.calls.some((c) => c.storage)).toBe(false);
  });
});
