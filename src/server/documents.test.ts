import { describe, expect, it, vi } from "vitest";
import { USER_ID, fakeSupabase, type Call } from "@/test/fake-supabase";

vi.mock("server-only", () => ({}));

import { DOCUMENT_COLUMNS, groupCurrent, queueOrder, reviewQueue, signedDocumentUrl, studentDocuments } from "./documents";

const DOC = "33333333-3333-4333-8333-333333333333";
const INST = "44444444-4444-4444-8444-444444444444";
const HOSTEL = "77777777-7777-4777-8777-777777777777";
const PATH = `${USER_ID}/12345678-1234-4234-8234-123456789012-id.pdf`;

const raw = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  kind: "national_id",
  application_id: "a1",
  listing_id: null,
  original_name: "id.pdf",
  mime_type: "application/pdf",
  size_bytes: 1000,
  review_decision: "pending",
  reviewer_note: null,
  reviewed_at: null,
  created_at: "2026-12-01T08:00:00Z",
  ...extra,
});

describe("columns", () => {
  it("never reads the automated check or the storage path in lists", () => {
    expect(DOCUMENT_COLUMNS).not.toMatch(/auto_|storage_path|\*/);
  });
});

describe("groupCurrent", () => {
  it("keeps the newest of each kind as current and the rest as history", () => {
    const docs = [
      { id: "old", kind: "national_id" as const, applicationId: "a1", listingId: null, createdAt: "2026-11-01" },
      { id: "new", kind: "national_id" as const, applicationId: "a1", listingId: null, createdAt: "2026-12-01" },
      { id: "enrol", kind: "proof_of_enrolment" as const, applicationId: "a1", listingId: null, createdAt: "2026-10-01" },
      { id: "other-app", kind: "national_id" as const, applicationId: "a2", listingId: null, createdAt: "2026-09-01" },
    ];
    const g = groupCurrent(docs);
    expect(g.current.map((d) => d.id)).toEqual(["new", "enrol", "other-app"]);
    expect(g.history.map((d) => d.id)).toEqual(["old"]);
  });
});

describe("queueOrder", () => {
  it("puts pending first, then newest first", () => {
    const docs = [
      { id: "v", decision: "verified" as const, createdAt: "2026-12-03" },
      { id: "p-old", decision: "pending" as const, createdAt: "2026-12-01" },
      { id: "p-new", decision: "pending" as const, createdAt: "2026-12-02" },
    ];
    expect(queueOrder(docs).map((d) => d.id)).toEqual(["p-new", "p-old", "v"]);
  });
});

describe("studentDocuments", () => {
  it("reads only the student's own uploads, with the application reference", async () => {
    const fake = fakeSupabase("student", (c) => (c.table === "documents" ? { data: [raw(DOC, { applications: { reference: "APP-2026-0412" } })] } : undefined));
    const docs = await studentDocuments(fake.client as never, USER_ID);
    expect(docs[0]).toMatchObject({ id: DOC, reference: "APP-2026-0412", decision: "pending" });
    const q = fake.calls.find((c) => c.table === "documents");
    expect(q?.filters).toContain(`eq:"uploader_id","${USER_ID}"`);
    expect(q?.columns).not.toMatch(/auto_|storage_path/);
  });
});

describe("reviewQueue", () => {
  it("reads documents of the institution's applications, with first name and last initial", async () => {
    const fake = fakeSupabase("university_admin", (c) =>
      c.table === "documents"
        ? {
            data: [
              raw(DOC, { uploader: { full_name: "Natasha Mwale" }, applications: { reference: "APP-2026-0412", institution_id: INST } }),
              raw("other", { uploader: { full_name: "Other Person" }, applications: { reference: "APP-2026-0999", institution_id: "elsewhere" } }),
            ],
          }
        : undefined,
    );
    const docs = await reviewQueue(fake.client as never, USER_ID, INST, { decision: "pending", ownership: false });
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({ uploaderName: "Natasha M.", about: "Application APP-2026-0412" });
    const q = fake.calls.find((c) => c.table === "documents");
    expect(q?.filters).toEqual([`eq:"applications.institution_id","${INST}"`, `eq:"review_decision","pending"`, `order:"created_at",{"ascending":false}`]);
    expect(q?.columns).not.toMatch(/email|phone|auto_/);
  });

  it("reads ownership proofs on hostels and partnered listings only, under the Property ownership filter", async () => {
    const fake = fakeSupabase("university_admin", (c: Call) => {
      if (c.table === "listing_distances") return { data: [] };
      if (c.table === "listings") return { data: [{ id: HOSTEL, name: "Mumuni Hostel" }] };
      if (c.table === "documents") return { data: [raw(DOC, { kind: "ownership_proof", application_id: null, listing_id: HOSTEL })] };
      return undefined;
    });
    const docs = await reviewQueue(fake.client as never, USER_ID, INST, { decision: null, ownership: true });
    expect(docs[0]).toMatchObject({ uploaderName: "Property owner", about: "Property: Mumuni Hostel" });
    expect(fake.calls.find((c) => c.table === "documents")?.filters).toEqual([
      `eq:"kind","ownership_proof"`,
      `in:"listing_id",["${HOSTEL}"]`,
      `order:"created_at",{"ascending":false}`,
    ]);
  });

  it("reads nothing for an administrator with no institution", async () => {
    const fake = fakeSupabase("university_admin");
    expect(await reviewQueue(fake.client as never, USER_ID, null, { decision: null, ownership: false })).toEqual([]);
    expect(fake.dataCalls()).toEqual([]);
  });
});

describe("signedDocumentUrl", () => {
  it("reads the row with the person's session first, then makes a 60-second link", async () => {
    const fake = fakeSupabase("student", (c) => {
      if (c.table === "documents") return { data: { id: DOC, storage_path: PATH, original_name: "id.pdf" } };
      if (c.storage === "documents" && c.op === "createSignedUrl") return { data: { signedUrl: "https://example.test/signed?token=x" } };
      return undefined;
    });
    expect(await signedDocumentUrl(fake.client as never, DOC)).toEqual({ url: "https://example.test/signed?token=x", name: "id.pdf" });
    const order = fake.dataCalls().map((c) => c.table ?? `${c.storage}:${c.op}`);
    expect(order).toEqual(["documents", "documents:createSignedUrl"]);
    expect(fake.calls.at(-1)?.payload).toEqual({ path: PATH, expiresIn: 60 });
    expect(fake.calls.some((c) => c.op === "getPublicUrl")).toBe(false);
  });

  it("makes no link when the row cannot be read", async () => {
    const fake = fakeSupabase("student", (c) => (c.table === "documents" ? { data: null } : undefined));
    expect(await signedDocumentUrl(fake.client as never, DOC)).toBeNull();
    expect(fake.calls.some((c) => c.storage)).toBe(false);
  });
});
